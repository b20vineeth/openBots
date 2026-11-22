export * as Shell from "./shell.js"

import path from "path"
import { tmpdir } from "node:os"
import { rm } from "node:fs/promises"
import { Context, Deferred, Duration, Effect, Fiber, Latch, Layer, Schema, Schedule, Stream } from "effect"
import { ChildProcess } from "effect/process"
import { produce } from "immer"
import { Shell } from "@openbots/schema/shell"
import { AppProcess } from "@openbots/util/process"
import { CrossSpawnSpawner } from "@openbots/util/cross-spawn-spawner"
import { makeGlobalNode, makeLocationNode } from "@openbots/util/effect/app-node"
import { FSUtil } from "@openbots/util/fs-util"
import { Bus } from "./bus.js"
import { Environment } from "./environment/index.js"
import { FileRetention } from "./file-retention.js"
import { Location } from "./location.js"
import { Global } from "@openbots/util/global"
import { ShellSelect } from "./shell/select.js"
import { decodeConsoleOutput } from "./shell/output-encoding.js"
import type { ShellCreateBefore } from "@openbots/plugin/effect/shell"
import { PluginHooks } from "./plugin/hooks.js"
import { SessionEnvironment } from "./session/environment.js"
import { SessionSchema } from "./session/schema.js"
import { Config } from "./config.js"
import { ToolOutput } from "./tool-output.js"
import { ShellResult } from "./shell/result.js"
import { FilesystemIsolation } from "./filesystem/isolation.js"
import { SandboxGateway } from "./sandbox/gateway.js"
import { WindowsSandboxDriver } from "./filesystem/windows-driver.js"
import { ProcessBudget } from "./process/budget.js"
import { Runtime } from "./process/runtime.js"
import { SandboxRequest } from "./process/sandbox-request.js"
import { Sandbox } from "./sandbox.js"
import { SandboxExecution } from "./sandbox/execution.js"
import { SandboxLaunch } from "./sandbox/launch.js"
import { SandboxShell } from "./shell/sandbox.js"

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("Shell.NotFoundError", {
  id: Shell.ID,
}) {}

// Keep recent exited processes observable in memory, including their file-backed output.
// The process-local cap complements the time-based sweep, which also cleans files left by restarts.
const EXITED_LIMIT = 25

/** Whether a resolved path sits inside a root, without accepting a sibling with the same prefix. */
const within = (root: string, target: string) => {
  const relative = path.relative(root, target)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

export const RETENTION = Duration.days(7)
export const DIRECTORY = "shell"

type Info = Shell.Info
type CreateInput = Shell.CreateInput & {
  shell?: string
  /**
   * Runs `executable` with an argument array instead of handing `command` to a shell. The command
   * string stays the human- and planner-readable form of the same invocation; it is never executed.
   */
  argv?: { readonly executable: string; readonly args: ReadonlyArray<string> }
  /**
   * `false` starts from an empty environment instead of the session's or host's. A caller that runs
   * untrusted script logic sets this so only the variables it names explicitly reach the process.
   */
  inheritEnv?: boolean
  /**
   * App-owned directories this command needs to read, granted read-only. Only paths inside the
   * managed data directory are accepted, so this cannot widen a confinement to the host.
   */
  readOnlyRoots?: ReadonlyArray<string>
  /** Run with a read-only project root even when the policy would otherwise allow writes. */
  readOnly?: boolean
}

type Active = {
  // Immutable snapshot; lifecycle updates replace it via immer `produce`.
  info: Info
  file: string
  size: number
  newlines: number
  // Resolves with the terminal Info once the command exits, times out, or is killed. A wait
  // started after termination resolves immediately from the already-completed deferred.
  done: Deferred.Deferred<Info, NotFoundError>
  timeoutFiber?: Fiber.Fiber<void>
  timeout?: (duration: number) => Effect.Effect<void>
  /** A host-side deadline fired, so the terminal status is `timeout` even though the launcher
   * reports the kill as a cancellation. */
  timedOut?: boolean
  // A sandboxed run owns a launcher process. `cancel` asks it to terminate the whole job, and
  // `stop` also waits for it to exit so the output file is closed before it is removed.
  sandbox?: { cancel: () => void; stop: () => Promise<void> }
}

type Ended = {
  status: "exited" | "timeout"
  exit?: number
  signal?: string
  completed: number
}

/**
 * Location-owned non-interactive shell command process service.
 *
 * Each `create` spawns one shell command, captures combined stdout/stderr to a
 * file, and returns an ID. Clients poll `get` for status and `output` for
 * file-backed output by cursor. No session, message, or permission state lives
 * here; callers (e.g. `ShellTool`) own that association and store the shell ID.
 */
export interface Interface {
  readonly create: <E = never, R = never>(
    input: CreateInput,
    before?: (input: ShellCreateBefore) => Effect.Effect<void, E, R>,
  ) => Effect.Effect<Shell.Info, E | AppProcess.AppProcessError | SandboxLaunch.RefusedError, R>
  // Currently running commands only; exited shells are retained for get/output but excluded here.
  readonly list: () => Effect.Effect<Shell.Info[]>
  readonly get: (id: Shell.ID) => Effect.Effect<Shell.Info, NotFoundError>
  // Resolves once the command reaches a terminal status, returning its final Info. Fails with
  // NotFoundError if the command is unknown or is removed before it terminates.
  readonly wait: (id: Shell.ID) => Effect.Effect<Shell.Info, NotFoundError>
  // A known shell's terminal state and bounded tail. Missing capture remains distinct from its exit status.
  readonly result: (started: Shell.Info) => Effect.Effect<ShellResult.Result>
  // Replaces the running command's timeout from now; zero clears it. Ignored once the command has
  // ended or timed out, even while its process is still being killed or its output captured.
  readonly timeout: (id: Shell.ID, duration: number) => Effect.Effect<Shell.Info, NotFoundError>
  readonly output: (id: Shell.ID, input?: Shell.OutputInput) => Effect.Effect<Shell.Output, NotFoundError>
  readonly remove: (id: Shell.ID) => Effect.Effect<void, NotFoundError>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/Shell") {}

export const cleanup = Effect.fn("Shell.cleanup")(function* () {
  const fs = yield* FSUtil.Service
  const global = yield* Global.Service
  const directory = path.join(global.data, DIRECTORY)
  const projects = yield* fs.readDirectoryEntries(directory).pipe(
    Effect.map((entries) => entries.filter((entry) => entry.type === "directory")),
    Effect.orElseSucceed(() => []),
  )
  const files = yield* Effect.forEach(
    projects,
    (project) =>
      fs.readDirectoryEntries(path.join(directory, project.name)).pipe(
        Effect.map((entries) =>
          entries.flatMap((entry) =>
            entry.type === "file" && /^sh_[0-9a-f]{12}.*\.out$/.test(entry.name)
              ? [path.join(directory, project.name, entry.name)]
              : [],
          ),
        ),
        Effect.orElseSucceed(() => []),
      ),
    { concurrency: 8 },
  )
  yield* FileRetention.cleanup(fs, files.flat(), RETENTION)
})

const cleanupLayer = Layer.effectDiscard(
  cleanup().pipe(Effect.repeat(Schedule.spaced(Duration.hours(1))), Effect.forkScoped),
)

const cleanupNode = makeGlobalNode({
  name: "shell-output-cleanup",
  layer: cleanupLayer,
  deps: [FSUtil.node, Global.node],
})

const layer = () =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const location = yield* Location.Service
      const global = yield* Global.Service
      const shell = yield* ShellSelect.Service
      const sandbox = yield* Sandbox.Service
      const environment = yield* Environment.Service
      const hooks = yield* PluginHooks.Service
      const environments = yield* SessionEnvironment.Service
      const config = yield* Config.Service
      const context = yield* Effect.context()
      const runFork = Effect.runForkWith(context)
      const commands = new Map<Shell.ID, Active>()
      const exitOrder: Shell.ID[] = []

      const outputDir = path.join(global.data, DIRECTORY, location.project.id)
      const { appendFile, mkdir, unlink } = yield* Effect.promise(() => import("fs/promises"))
      const { createWriteStream, createReadStream } = yield* Effect.promise(() => import("fs"))
      yield* Effect.promise(() => mkdir(outputDir, { recursive: true }))

      yield* Effect.addFinalizer(() =>
        Effect.gen(function* () {
          for (const command of commands.values()) {
            if (command.timeoutFiber) yield* Fiber.interrupt(command.timeoutFiber)
            if (command.sandbox) yield* Effect.promise(() => command.sandbox!.stop())
            // Teardown interrupts pending commands; it is not a terminal command failure.
            yield* Deferred.interrupt(command.done)
          }
          commands.clear()
          exitOrder.length = 0
        }),
      )

      const require = Effect.fnUntraced(function* (id: Shell.ID) {
        const command = commands.get(id)
        if (!command) return yield* new NotFoundError({ id })
        return command
      })

      const removeCommand = Effect.fnUntraced(function* (id: Shell.ID) {
        const command = commands.get(id)
        const index = exitOrder.indexOf(id)
        if (index !== -1) exitOrder.splice(index, 1)
        if (!command) return
        commands.delete(id)
        if (command.timeoutFiber) yield* Fiber.interrupt(command.timeoutFiber)
        // Terminate a sandboxed job through its owner before its output file is removed; closing the
        // launcher kills the job object, so nothing survives the removal.
        if (command.sandbox) yield* Effect.promise(() => command.sandbox!.stop())
        // Unblock any wait still pending when the command is removed before it terminated.
        yield* Deferred.fail(command.done, new NotFoundError({ id }))
        yield* Effect.promise(() => unlink(command.file).catch(() => {}))
        // Every shell reports exactly one exit; removing a running one ends it as killed.
        if (command.info.status === "running") yield* bus.publish(Shell.Event.Exited, { id, status: "killed" })
        yield* bus.publish(Shell.Event.Deleted, { id })
      })

      const remove = Effect.fn("Shell.remove")(function* (id: Shell.ID) {
        yield* require(id)
        yield* removeCommand(id)
      })

      const list = Effect.fn("Shell.list")(function* () {
        return Array.from(commands.values())
          .filter((command) => command.info.status === "running")
          .map((command) => command.info)
      })

      const get = Effect.fn("Shell.get")(function* (id: Shell.ID) {
        return (yield* require(id)).info
      })

      const wait = Effect.fn("Shell.wait")(function* (id: Shell.ID) {
        return yield* Deferred.await((yield* require(id)).done)
      })

      const timeout = Effect.fn("Shell.timeout")(function* (id: Shell.ID, duration: number) {
        const command = yield* require(id)
        if (command.info.status !== "running" || !command.timeout) return command.info
        yield* command.timeout(duration)
        return command.info
      })

      const output = Effect.fnUntraced(function* (id: Shell.ID, input?: Shell.OutputInput) {
        const command = yield* require(id)
        const cursor = input?.cursor ?? 0
        const limit = input?.limit ?? 65536
        if (cursor >= command.size) return { output: "", cursor: command.size, size: command.size, truncated: false }
        const start = Math.max(0, cursor)
        const length = Math.min(limit, command.size - start)
        const buffer = Buffer.alloc(length)
        const bytesRead = yield* Effect.promise(
          () =>
            new Promise<number>((resolve) => {
              const stream = createReadStream(command.file, { start, end: start + length - 1 })
              let offset = 0
              stream.on("data", (chunk: string | Buffer) => {
                const bytes = Buffer.from(chunk)
                bytes.copy(buffer, offset)
                offset += bytes.length
              })
              stream.on("end", () => resolve(offset))
              stream.on("error", () => resolve(0))
            }),
        )
        return {
          output: decodeConsoleOutput(buffer.subarray(0, bytesRead)),
          cursor: start + bytesRead,
          size: command.size,
          truncated: false,
        }
      })

      const result = Effect.fn("Shell.result")(function* (started: Shell.Info) {
        const info = yield* wait(started.id).pipe(
          Effect.catchTag("Shell.NotFoundError", () =>
            Effect.succeed({ ...started, status: "killed" as const, time: { ...started.time, completed: Date.now() } }),
          ),
        )
        const capture = yield* Effect.gen(function* () {
          const limits = Config.latest(yield* config.entries(), "tool_output")
          const maxLines = limits?.max_lines ?? ToolOutput.MAX_LINES
          const maxBytes = limits?.max_bytes ?? ToolOutput.MAX_BYTES
          const latest = yield* output(info.id, { cursor: Number.MAX_SAFE_INTEGER })
          const page = yield* output(info.id, { cursor: Math.max(0, latest.size - maxBytes), limit: maxBytes })
          const lines = page.output.split("\n")
          if (page.output.endsWith("\n")) lines.pop()
          const truncated = latest.size > maxBytes || lines.length > maxLines
          const text = lines.length > maxLines ? lines.slice(-maxLines).join("\n") : page.output
          const total = (yield* require(info.id)).newlines + (page.output.endsWith("\n") ? 0 : 1)
          const shown = Math.min(lines.length, maxLines)
          const notice = truncated
            ? `\n\n[showing lines ${total - shown + 1}-${total} of ${total}; full output saved to ${info.file}]`
            : ""
          return { output: `${text || "(no output)"}${notice}`, truncated }
        }).pipe(Effect.catchTag("Shell.NotFoundError", () => Effect.succeed(undefined)))
        return { info, capture }
      })

      /**
       * Whether this invocation runs confined. It is decided from the stored project policy and the
       * project's own directory; the command contributes no root, and a policy denial stops the run
       * instead of degrading into an unrestricted spawn.
       */
      const planFor = Effect.fnUntraced(function* (
        invocation: ShellCreateBefore,
        sessionID: unknown,
        options: { readonly readOnly?: boolean } = {},
      ) {
        if (!Schema.is(SessionSchema.ID)(sessionID)) return { effect: "ordinary" as const }
        const projectID = location.project.id
        const policy = yield* sandbox.get(projectID)
        // A project that asks the sandbox to own shell execution needs a driver that proves it can
        // confine one. Verification runs here, on the first such command, and is cached against the
        // artifact; when it fails the command is refused rather than run unrestricted.
        // A verification that throws is a refusal, not a reason to continue: the command is never
        // admitted on the strength of a check that did not finish. The reason stays a driver code, so
        // no path from the failing probe reaches the agent.
        const verification = yield* Effect.tryPromise(() => FilesystemIsolation.verify()).pipe(
          Effect.map(() => ({ ok: true as const })),
          Effect.catchCause(() => Effect.succeed({ ok: false as const })),
        )
        if (!verification.ok) {
          const status = FilesystemIsolation.probe()
          return {
            effect: "deny" as const,
            reason: "isolation_verification_failed",
            message: `The confinement check did not complete (${status.enforced ? "verification error" : status.reason}), so the command is refused rather than run unrestricted.`,
          }
        }
        const planned = SandboxGateway.shell({
          policy,
          granted: yield* sandbox.elevations({ projectID, sessionID }),
          status: FilesystemIsolation.probe(),
          projectDirectory: location.project.directory,
          workingDirectory: invocation.cwd,
          // Directories the caller already obtained approval for, such as an allowed external
          // working directory, are granted as they were before confinement: exactly those paths.
          authorizedRoots: invocation.roots,
          readOnlyRoots: invocation.readRoots,
          // A dry run is a read-only shell, not a promise the command will keep. The confinement
          // enforces it before the process starts.
          readOnly: options.readOnly === true,
          // Every shell a Session asks for is agent-controlled, so it is confined or refused; the
          // project policy decides what it may do inside that confinement.
          agentControlled: true,
        })
        if (planned.effect !== "sandbox") return planned
        // The policy floor is re-read at launch, so a revocation between approval and spawn stops
        // the command rather than letting an earlier answer stand for retired permissions.
        const decision = yield* sandbox.evaluate({
          projectID,
          sessionID,
          action: "shell",
          resources: [invocation.command],
          metadata: { command: invocation.command, workdir: invocation.cwd },
        })
        if (decision.effect === "deny")
          return { effect: "deny" as const, reason: decision.reason, message: decision.message }
        return planned
      })

      const startSandboxed = Effect.fnUntraced(function* (input: {
        id: Shell.ID
        info: Info
        invocation: ShellCreateBefore
        file: string
        args: ReadonlyArray<string>
        sessionID: SessionSchema.ID
        plan: Extract<SandboxLaunch.Plan, { effect: "sandbox" }>
      }) {
        const budget = ProcessBudget.validate({
          category: "shell",
          isolation: "required",
          requires: {
            memoryLimit: true,
            activeProcessLimit: true,
            timeout: true,
            cancellation: true,
            treeTermination: true,
          },
        })
        if (budget.effect === "deny")
          return yield* new SandboxLaunch.RefusedError({ reason: budget.reason, message: budget.message })
        const verified = WindowsSandboxDriver.current()
        if (!verified)
          return yield* new SandboxLaunch.RefusedError({
            reason: "isolation_unsupported",
            message: `An agent-controlled command runs only inside verified confinement. ${SandboxLaunch.isolationMessage(WindowsSandboxDriver.reason())} The command was refused rather than run unrestricted.`,
          })
        // The execution's own scratch directory, deliberately short and outside the data tree. npm
        // keeps its cache below it, and a deep path pushes cache entries past the platform's path
        // limit inside the container, where the command then stops making progress without an error.
        const temp = path.join(tmpdir(), "ob-sbx-" + input.id.toLowerCase())
        yield* Effect.promise(() => mkdir(temp, { recursive: true }))
        // The launcher points the sandboxed child's profile at this scratch tree. Create those
        // directories here, as the owning user, before the launcher applies the sandbox grants:
        // a host temp root such as C:\Windows\Temp can deny a second creation after its DACL has
        // been rewritten, which used to surface as LAUNCHER_INTERNAL/UnauthorizedAccessException.
        yield* Effect.promise(() =>
          Promise.all([
            mkdir(path.join(temp, "profile", "AppData", "Local"), { recursive: true }),
            mkdir(path.join(temp, "profile", "AppData", "Roaming"), { recursive: true }),
          ]),
        )
        // Which runtimes this command may use decides the directories the container can read and
        // execute, the PATH it resolves them through, and where their caches may be written.
        const runtime = Runtime.plan({
          command: input.invocation.command,
          projectDirectory: location.project.directory,
          // A nested project (or a monorepo package) keeps its manifests below the project root, so
          // the working directory decides which toolchain this command may use.
          workingDirectory: input.invocation.cwd,
          tempDirectory: temp,
        })
        if (runtime.effect === "refuse")
          return yield* new SandboxLaunch.RefusedError({ reason: runtime.reason, message: runtime.message })
        // The launcher enforces this deadline for the command, so the host allows that window plus a
        // grace margin before deciding the launcher itself is wedged and stopping it. The request's
        // own bound stays inside what the launcher accepts: the margin belongs to the watchdog.
        const commandTimeoutMs = input.invocation.timeout > 0 ? input.invocation.timeout : 24 * 60 * 60 * 1000
        const cancelFile = path.join(temp, "cancel.flag")
        // PowerShell cannot adopt a working directory whose ancestors the container cannot read, so a
        // mapped root stands in for the authorized directory while the grants themselves stay as they
        // are. It is needed even inside the project: the directory above the project (a temporary
        // parent, or the drive root) is not granted, and PowerShell aborts silently rather than
        // running the command there. cmd.exe follows the process working directory and keeps the
        // authorized path.
        const mapping = ShellSelect.ps(input.invocation.shell)
          ? SandboxShell.mapWorkingDirectory(input.invocation.cwd, {
              executionId: input.id,
              workspaceId: location.project.id,
              sessionId: input.sessionID,
            })
          : undefined
        // Every letter being taken is a host condition, not the project's failure: refuse with the
        // remedy instead of running the command at a path the container cannot adopt.
        if (mapping?.state === "unavailable")
          return yield* new SandboxLaunch.RefusedError({ reason: "drive_pool_exhausted", message: mapping.reason })
        const mapped = mapping?.state === "mapped" ? mapping : undefined
        // The completion fiber owns the mapping while the command runs. Until that handoff happens,
        // every exit from this body - a refused request build, a start defect, a failed publish - must
        // release it; otherwise the early return leaks a letter that no execution is using.
        let handedOff = false
        const run = Effect.gen(function* () {
        const request = SandboxRequest.build({
          decision: { effect: "allow", capability: "shell.execute", enforcement: "os" },
          capabilities: input.plan.capabilities,
          projectID: location.project.id,
          executionId: input.id,
          execution: "shell.execute",
          executable: input.invocation.shell,
          arguments: input.args,
          workingDirectory: mapped?.directory ?? input.invocation.cwd,
          tempDirectory: temp,
          roots: [
            ...input.plan.roots,
            ...runtime.grants,
            ...(input.invocation.readRoots ?? []).map((root) => ({ path: root, mode: "read-only" as const })),
          ],
          // Zero means no timeout in the shell API; the launcher requires a positive bound, so the
          // longest window it accepts stands in for "none".
          timeoutMs: commandTimeoutMs,
          budget: {
            ...(budget.budget.maxMemoryBytes !== undefined ? { maxMemoryBytes: budget.budget.maxMemoryBytes } : {}),
            ...(budget.budget.maxProcesses !== undefined ? { maxProcesses: budget.budget.maxProcesses } : {}),
          },
          environment: { ...SandboxRequest.environment(input.invocation.env), ...runtime.environment },
          credentials: input.invocation.credentialEnv,
          pathDirectories: runtime.pathDirectories,
          cancelFile,
          outputRoot: outputDir,
          outputFile: input.file,
          correlationId: input.id,
        })
        if (!request.ok) return yield* new SandboxLaunch.RefusedError({ reason: request.reason, message: request.message })

        const started = yield* Effect.sync(() => {
          const run = SandboxShell.start({
            launcherPath: verified.launcherPath,
            request: request.request,
            cancelFile,
            executionId: input.id,
            watchdogMs: commandTimeoutMs + SandboxShell.WATCHDOG_GRACE_MS,
          })
          const command: Active = {
            info: produce(input.info, (draft) => {
              if (run.pid !== undefined) draft.pid = run.pid
              // The record says which mechanism confined the command, so a consumer never has to
              // infer kernel isolation from a policy answer.
              draft.metadata = {
                ...draft.metadata,
                sandbox: { driver: "windows-appcontainer", protocolVersion: verified.protocolVersion },
              }
            }),
            file: input.file,
            size: 0,
            newlines: 0,
            done: Deferred.makeUnsafe<Info, NotFoundError>(),
            sandbox: { cancel: run.cancel, stop: run.stop },
          }
          // The launcher's deadline is fixed into the request, so a retimed or cleared timeout is
          // enforced on the host: firing terminates the whole job through the launcher's cancel
          // path, which keeps the request's own maximum intact instead of loosening it.
          command.timeout = (duration) =>
            Effect.gen(function* () {
              if (Deferred.isDoneUnsafe(command.done)) return
              if (command.timeoutFiber) yield* Fiber.interrupt(command.timeoutFiber)
              command.timeoutFiber = undefined
              if (duration === 0) return
              command.timeoutFiber = runFork(
                Effect.sleep(Duration.millis(duration)).pipe(
                  Effect.andThen(
                    Effect.sync(() => {
                      command.timedOut = true
                      run.cancel()
                    }),
                  ),
                ),
              )
            })
          runFork(command.timeout(input.invocation.timeout))
          // Spawn, register, and publish happen in one uninterruptible step: a cancelled tool call
          // must never leave a launcher running that no registry entry can terminate.
          const unregister = SandboxExecution.register({
            projectID: location.project.id,
            sessionID: input.sessionID,
            capabilities: input.plan.capabilities,
            terminate: run.cancel,
          })
          commands.set(input.id, command)
          const drained = SandboxShell.follow({ file: input.file, active: command, finished: run.exited })
          return { run, command, unregister, drained }
        })
        yield* bus.publish(Shell.Event.Created, { info: started.command.info })
        runFork(
          Effect.gen(function* () {
            const outcome = yield* Effect.promise(() => started.run.exited)
            started.unregister()
            // A launcher failure is reported as the command's own failure, with the reason in its
            // captured output; it never turns into a direct spawn. The follower is stopped and joined
            // first: a capture is bounded by the tracked byte count, so appending while it could still
            // read would either double-count the reason or hide it behind an already-finished drain.
            if (outcome.status === "failed") {
              started.drained.stop()
              yield* Effect.promise(() => started.drained.done)
              const notice = `\n[sandbox] ${outcome.reason}\n`
              yield* Effect.promise(() => appendFile(input.file, notice).catch(() => {}))
              started.command.size += Buffer.byteLength(notice)
            }
            yield* Effect.promise(() => started.drained.done)
            // A removed command already failed its waiters and published its exit and deletion.
            if (commands.get(input.id) !== started.command) return
            const status =
              outcome.status === "timeout" || started.command.timedOut
                ? "timeout"
                : outcome.status === "killed"
                  ? "killed"
                  : "exited"
            // A deadline this host fired is what ended the run, so it reports the launcher's
            // timeout exit code rather than the cancellation code a cancel-file kill returns.
            const exit =
              outcome.status === "failed"
                ? 1
                : started.command.timedOut
                  ? SandboxShell.TIMEOUT_EXIT
                  : outcome.exit
            started.command.info = produce(started.command.info, (draft) => {
              draft.status = status
              draft.exit = exit
              draft.time.completed = Date.now()
              // The launcher reports why it never produced a child here, so the session can admit
              // an error notification for a start failure instead of a completion notice.
              if (outcome.status === "failed") {
                const sandbox = draft.metadata.sandbox
                draft.metadata = {
                  ...draft.metadata,
                  sandbox: { ...(typeof sandbox === "object" && sandbox !== null ? sandbox : {}), failure: outcome.reason },
                }
              }
            })
            yield* Deferred.succeed(started.command.done, started.command.info)
            yield* bus.publish(Shell.Event.Exited, {
              id: input.id,
              ...(outcome.status !== "failed" && outcome.exit !== undefined ? { exit: outcome.exit } : {}),
              status,
            })
            exitOrder.push(input.id)
            while (exitOrder.length > EXITED_LIMIT) {
              const oldest = exitOrder[0]
              if (!oldest) break
              yield* removeCommand(oldest)
            }
          }).pipe(
            Effect.ensuring(Effect.sync(() => mapped?.release())),
            // The scratch tree belongs to this execution alone, so it is removed when the execution
            // settles - after a successful run, a failure, a timeout or a cancellation alike.
            Effect.ensuring(Effect.promise(() => rm(temp, { recursive: true, force: true }).catch(() => {}))),
          ),
        )
        // The completion fiber now owns the mapping and releases it when the execution settles. This
        // handoff is synchronous with the fork, so no interruption can fall between them.
        handedOff = true
        return started.command.info
        })
        return yield* run.pipe(
          Effect.ensuring(
            Effect.sync(() => {
              if (!handedOff) mapped?.release()
            }),
          ),
        )
      })

      const create = Effect.fn("Shell.create")(function* <E = never, R = never>(
        input: CreateInput,
        before?: (input: ShellCreateBefore) => Effect.Effect<void, E, R>,
      ) {
        const sessionID = input.metadata?.sessionID
        const baseEnv =
          input.inheritEnv === false
            ? undefined
            : location.workspaceID !== undefined
              ? undefined
              : ((Schema.is(SessionSchema.ID)(sessionID) ? yield* environments.get(sessionID) : undefined) ??
                process.env)
        const invocation: ShellCreateBefore = {
          command: input.command,
          cwd: input.cwd ?? location.directory,
          timeout: input.timeout ?? 0,
          shell: input.argv?.executable ?? input.shell ?? (yield* shell.resolve({ priority: "config" })),
          env: {
            ...baseEnv,
            TERM: "xterm-256color",
            openbots_TERMINAL: "1",
          },
          structured: input.argv !== undefined,
          readRoots: [...(input.readOnlyRoots ?? [])],
        }
        yield* hooks.trigger("shell", "create.before", invocation)
        if (before) yield* before(invocation)
        // Read grants are app-owned data, not an authorization surface: a plugin or hook cannot use
        // them to reach the host, another project or the user's files.
        const outside = (invocation.readRoots ?? []).find(
          (root) => !path.isAbsolute(root) || !within(path.resolve(global.data), path.resolve(root)),
        )
        if (outside !== undefined)
          return yield* new SandboxLaunch.RefusedError({
            reason: "invalid_read_grant",
            message: "A read-only grant must be an absolute path inside the managed data directory.",
          })

        const id = Shell.ID.ascending()
        // A structured invocation bypasses the shell entirely, so model text never reaches a parser.
        const args = input.argv === undefined ? ShellSelect.args(invocation.shell, invocation.command) : input.argv.args
        const file = path.join(outputDir, `${id}.out`)

        const info: Info = {
          id,
          status: "running",
          command: invocation.command,
          cwd: invocation.cwd,
          shell: invocation.shell,
          file,
          metadata: input.metadata ?? {},
          time: { started: Date.now() },
        }

        const planned = yield* planFor(invocation, sessionID, { readOnly: input.readOnly === true })
        if (planned.effect === "deny")
          return yield* new SandboxLaunch.RefusedError({ reason: planned.reason, message: planned.message })
        if (planned.effect === "sandbox") {
          if (!Schema.is(SessionSchema.ID)(sessionID))
            return yield* new SandboxLaunch.RefusedError({
              reason: "missing_session",
              message: "A sandboxed command needs the session it runs for.",
            })
          return yield* startSandboxed({ id, info, invocation, file, args, sessionID, plan: planned })
        }

        // Spawn through the Environment and stream combined output to the file. The handle is scope-bound, so
        // the managing fiber keeps its scope open until the command terminates (it awaits `done` at the
        // end). `create` returns once `ready` resolves with the registered command.
        const ready = Deferred.makeUnsafe<Active, AppProcess.AppProcessError>()
        runFork(
          Effect.scoped(
            Effect.gen(function* () {
              const handle = yield* environment.spawner
                .spawn(
                  ChildProcess.make(invocation.shell, args, {
                    cwd: invocation.cwd,
                    env: invocation.env,
                    stdin: "ignore",
                    detached: process.platform !== "win32",
                    forceKillAfter: Duration.seconds(3),
                  }),
                )
                .pipe(
                  Effect.mapError((cause) => new AppProcess.AppProcessError({ command: invocation.command, cause })),
                )
              const command: Active = {
                info: produce(info, (draft) => {
                  draft.pid = handle.pid
                }),
                file,
                size: 0,
                newlines: 0,
                done: Deferred.makeUnsafe<Info, NotFoundError>(),
              }
              commands.set(id, command)

              const stream = createWriteStream(file)
              const outputDone = Latch.makeUnsafe()
              const pump = handle.all.pipe(
                Stream.runForEach((chunk: Uint8Array) =>
                  Effect.sync(() => {
                    stream.write(chunk)
                    command.size += chunk.length
                    // Count while streaming so truncation notices never rescan the output file.
                    for (let index = chunk.indexOf(10); index !== -1; index = chunk.indexOf(10, index + 1))
                      command.newlines++
                  }),
                ),
              )
              runFork(
                Effect.gen(function* () {
                  yield* pump.pipe(Effect.catch(() => Effect.void))
                  yield* Effect.promise(
                    () =>
                      new Promise<void>((resolve) => {
                        stream.end(() => resolve())
                      }),
                  )
                  yield* outputDone.open
                }),
              )
              yield* Effect.promise(
                () =>
                  new Promise<void>((resolve) => {
                    stream.once("open", () => resolve())
                    stream.once("error", () => resolve())
                  }),
              )

              // The process exit and the timeout race to record how the command ended; the first wins.
              const ended = Deferred.makeUnsafe<Ended>()
              const end = (outcome: Omit<Ended, "completed">) =>
                Effect.suspend(() => Deferred.succeed(ended, { ...outcome, completed: Date.now() }))

              command.timeout = (duration) =>
                Effect.gen(function* () {
                  if (Deferred.isDoneUnsafe(ended)) return
                  if (command.timeoutFiber) yield* Fiber.interrupt(command.timeoutFiber)
                  command.timeoutFiber = undefined
                  if (duration === 0) return
                  command.timeoutFiber = runFork(
                    Effect.sleep(Duration.millis(duration)).pipe(
                      // A recorded timeout must always kill. The kill runs detached, so interrupting this
                      // timer (retime, remove, teardown) neither cancels it nor waits for the process to die.
                      Effect.andThen(
                        Effect.gen(function* () {
                          if (!(yield* end({ status: "timeout" }))) return
                          runFork(
                            handle.kill({ forceKillAfter: Duration.seconds(3) }).pipe(Effect.catch(() => Effect.void)),
                          )
                        }).pipe(Effect.uninterruptible),
                      ),
                    ),
                  )
                })

              yield* command.timeout(invocation.timeout)

              // The process exits even after a timeout kill, so this fiber always publishes the outcome.
              runFork(
                Effect.gen(function* () {
                  yield* handle.exitCode.pipe(
                    Effect.flatMap((code) => end({ status: "exited", exit: code })),
                    Effect.catch((error) =>
                      end({
                        status: "exited",
                        signal:
                          error.cause instanceof CrossSpawnSpawner.KilledBySignal ? error.cause.signal : undefined,
                      }),
                    ),
                  )
                  const outcome = yield* Deferred.await(ended)
                  // Report the terminal status only once captured output is complete, so a reader that
                  // sees it never reads a partial file.
                  yield* outputDone.await
                  // A removed command already failed its waiters and published its exit and deletion.
                  if (commands.get(id) !== command) return
                  command.info = produce(command.info, (draft) => {
                    draft.status = outcome.status
                    if (outcome.exit !== undefined) draft.exit = outcome.exit
                    if (outcome.signal !== undefined) draft.signal = outcome.signal
                    draft.time.completed = outcome.completed
                  })
                  // Resolve waiters before retention eviction, so an evicted command still reports its
                  // terminal Info rather than the removal NotFoundError.
                  yield* Deferred.succeed(command.done, command.info)
                  yield* bus.publish(Shell.Event.Exited, {
                    id,
                    ...(outcome.exit !== undefined ? { exit: outcome.exit } : {}),
                    status: outcome.status,
                  })
                  exitOrder.push(id)
                  while (exitOrder.length > EXITED_LIMIT) {
                    const oldest = exitOrder[0]
                    if (!oldest) break
                    yield* removeCommand(oldest)
                  }
                  // Keep exited history data-only.
                  const timeoutFiber = command.timeoutFiber
                  command.timeout = undefined
                  command.timeoutFiber = undefined
                  if (timeoutFiber) yield* Fiber.interrupt(timeoutFiber)
                }),
              )

              yield* bus.publish(Shell.Event.Created, { info })
              yield* Deferred.succeed(ready, command)
              // Hold the handle's scope open until the command terminates; closing it earlier would
              // release (kill) the process before its exit is observed.
              yield* Deferred.await(command.done).pipe(Effect.catch(() => Effect.void))
            }),
          ).pipe(Effect.catchTag("AppProcessError", (error) => Deferred.fail(ready, error))),
        )

        const command = yield* Deferred.await(ready)
        return command.info
      })

      return Service.of({ create, list, get, wait, result, timeout, output, remove })
    }),
  )

export const node = makeLocationNode({
  service: Service,
  layer: layer(),
  deps: [
    Bus.node,
    Location.node,
    Global.node,
    ShellSelect.node,
    Environment.node,
    PluginHooks.node,
    SessionEnvironment.node,
    Config.node,
    Sandbox.node,
    cleanupNode,
  ],
})
