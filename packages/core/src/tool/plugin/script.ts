export * as ScriptTool from "./script.js"

import path from "node:path"
import { ToolFailure } from "@openbots/ai"
import type { Context } from "@openbots/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import { ChangeSet } from "../../change-set.js"
import { Config } from "../../config.js"
import { Environment } from "../../environment/index.js"
import { FileAccess } from "../../file-access.js"
import { Job } from "../../job.js"
import { Location } from "../../location.js"
import { Permission } from "../../permission.js"
import { NonNegativeInt } from "../../schema.js"
import { Shell } from "../../shell.js"
import { ShellAuthorize } from "../../shell/authorize.js"
import { ScriptPython } from "../../script/python.js"
import { ScriptStore } from "../../script/store.js"
import { Global } from "@openbots/util/global"

/**
 * Authorized, sandboxed script execution as a shared built-in tool.
 *
 * A script is validated, staged in the project's managed data directory, approved by digest and
 * content, re-read to prove it did not change, and executed through `Shell.Service` with an argument
 * array - never a shell command string. The shell service owns confinement, timeouts and
 * cancellation; this tool owns the artifact, the approval contract and the result record.
 *
 * Python is the only adapter in this phase. `ScriptPython` is the seam further languages plug into.
 */

export const name = "script_execute"

/** The only host variables a script process may receive: what Windows and Python need to start. */
const inside = (root: string, target: string) => {
  const normalize = (value: string) => value.replace(/[\\/]+$/, "").toLowerCase()
  const boundary = normalize(root)
  const value = normalize(target)
  return value === boundary || value.startsWith(boundary + path.sep)
}

const SCRIPT_ENV = [
  "PATH",
  "PATHEXT",
  "SystemRoot",
  "SystemDrive",
  "windir",
  "ComSpec",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "NUMBER_OF_PROCESSORS",
  "OS",
  "PROCESSOR_ARCHITECTURE",
] as const

const DESCRIPTION = [
  "Execute a Python script through the authorized, sandboxed runtime and return its exit code, duration, output and produced files.",
  "Use it when an operation is repetitive, complex or too large for one tool call: codebase analysis, bulk file processing, log analysis, JSON/XML/CSV transformation, test-result aggregation, repository analysis or report generation.",
  "Use the existing dedicated tools for simple reads, writes, edits and searches; do not start a script for a single file or a trivial command.",
  "The script is staged in the project's managed data directory, never in the source tree, and is deleted after the run unless `retention` asks to keep it.",
  "Approval shows the full source and is bound to its content hash, language, arguments, working directory, runtime and timeout; changing any byte requires a new approval.",
  "`dryRun` passes `--dry-run` and is advisory: the script must honour it. It is not a security boundary, so destructive changes still require approval.",
]
  .join(" ")

const Input = Schema.Struct({
  language: Schema.Literal("python").annotate({
    description: "Script language. Python is the only adapter in this phase.",
  }),
  source: Schema.String.annotate({
    description: "Complete script source. It is executed as a file, never interpolated into a shell command.",
  }),
  purpose: Schema.String.annotate({
    description: "One line describing what the script does. Shown in the approval, the activity record and the evidence.",
  }),
  args: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description: "Arguments passed to the script as a real argument array. No shell quoting or expansion applies.",
  }),
  timeoutMs: Schema.optionalKey(NonNegativeInt).annotate({
    description: `Execution timeout in milliseconds. Defaults to ${ScriptPython.DEFAULT_TIMEOUT_MS} and cannot exceed ${ScriptPython.MAX_TIMEOUT_MS}.`,
  }),
  dryRun: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Pass `--dry-run` and label the run advisory. It is not a security boundary.",
  }),
  retention: Schema.optionalKey(Schema.Literals(["none", "on-failure", "always"])).annotate({
    description: "Keep the staged script for debugging: never, only when the run fails, or always. Retained scripts expire.",
  }),
  workdir: Schema.optionalKey(Schema.String).annotate({
    description: "Project-relative working directory. Defaults to the workspace root.",
  }),
})

const Output = Schema.Struct({
  executionId: Schema.String,
  language: Schema.Literal("python"),
  status: Schema.Literals(["completed", "failed", "cancelled", "timed_out"]),
  exit: Schema.optionalKey(Schema.Number),
  durationMs: Schema.Number,
  outputPreview: Schema.String,
  outputTruncated: Schema.Boolean,
  outputFile: Schema.String,
  artifacts: Schema.Array(Schema.String),
  verification: Schema.Struct({
    status: Schema.Literals(["not_run", "failed"]),
    detail: Schema.optionalKey(Schema.String),
  }),
  error: Schema.optionalKey(Schema.String),
  scriptHash: Schema.String,
  retained: Schema.Boolean,
  dryRun: Schema.Literals(["none", "advisory"]),
})

type Output = typeof Output.Type

const render = (output: Output) =>
  [
    `Script ${output.status} (exit ${output.exit ?? "n/a"}, ${output.durationMs} ms)`,
    `Purpose: ${output.status === "timed_out" ? "timed out" : output.status}`,
    ...(output.error === undefined ? [] : [`Error: ${output.error}`]),
    ...(output.artifacts.length > 0 ? [`Files changed: ${output.artifacts.join(", ")}`] : []),
    ...(output.retained ? ["The staged script was retained; it requires fresh approval before it can be replayed."] : []),
    ...(output.dryRun === "advisory" ? ["Dry run: advisory only; the script must honour --dry-run."] : []),
    "",
    output.outputPreview,
  ].join("\n")

export const Plugin = {
  id: "tool.script",
  effect: Effect.fn("ScriptTool.Plugin")(function* (ctx: Context) {
    // Hooks and tool bodies run in a narrower context than this plugin, so the services the run
    // needs are captured here and supplied explicitly.
    const runtime = yield* Effect.context<
      | ChangeSet.Service
      | Config.Service
      | Environment.Service
      | FileAccess.Service
      | Global.Service
      | Job.Service
      | Location.Service
      | Permission.Service
      | Shell.Service
    >()
    const global = yield* Global.Service
    const location = yield* Location.Service

    // A restart can leave a staging run behind: an expired retained script, or an execution
    // directory whose creation or cleanup was interrupted. Only this project's store is swept, and
    // only expired or abandoned executions are removed.
    yield* Effect.promise(() => ScriptStore.sweep(global.data, location.project.id)).pipe(Effect.ignore)

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          // Direct tools are the ones agents call by name; the registry keeps Code Mode tools in its
          // `execute` catalog instead. A script needs a real approval card and a named call, so it is
          // a direct tool in this phase. Code Mode reaches the same sandbox through `shell` today.
          options: { codemode: false },
          description: DESCRIPTION,
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              const validation = ScriptPython.validate({
                language: input.language,
                source: input.source,
                purpose: input.purpose,
                args: input.args ?? [],
                timeoutMs: input.timeoutMs ?? ScriptPython.DEFAULT_TIMEOUT_MS,
              })
              if (!validation.ok) return yield* Effect.fail(new ToolFailure({ message: validation.message }))

              const interpreter = ScriptPython.resolve()
              if (interpreter === undefined)
                return yield* Effect.fail(
                  new ToolFailure({
                    message:
                      "No approved Python runtime is installed for this account. Install Python for the current user and retry; the tool never provisions a runtime.",
                  }),
                )

              const access = yield* FileAccess.Service
              const shell = yield* Shell.Service
              const environment = yield* Environment.Service
              const permission = yield* Permission.Service
              const config = yield* Config.Service
              const changeSet = yield* ChangeSet.Service
              const jobs = yield* Job.Service
              const location = yield* Location.Service
              const projectID = location.project.id

              const id = ScriptStore.executionID()
              const args = input.args ?? []
              const timeout = input.timeoutMs ?? ScriptPython.DEFAULT_TIMEOUT_MS
              const dryRun = input.dryRun === true
              const retention = input.retention ?? "none"
              const staged = yield* Effect.tryPromise({
                try: () =>
                  ScriptStore.write({
                    data: global.data,
                    projectID,
                    executionID: id,
                    language: ScriptPython.language,
                    purpose: input.purpose,
                    args,
                    source: input.source,
                    ...(retention === "none" ? {} : { retainUntil: new Date(Date.now() + ScriptStore.RETENTION_MS).toISOString() }),
                  }),
                catch: (cause) => new ToolFailure({ message: "The script could not be staged", error: cause }),
              })

              const cleanup = (retain: boolean) => {
                if (retain) return Effect.void
                return Effect.promise(() =>
                  ScriptStore.remove(global.data, projectID, staged.directory).catch(() => {}),
                )
              }
              let retain = retention === "always"

              return yield* Effect.gen(function* () {
                // Resolution refuses a directory outside the workspace, so a script can never be
                // aimed at another project; its failure is mapped to a tool failure below.
                const target = yield* access.resolve({ path: input.workdir ?? ".", kind: "directory" })
                // Resolution alone allows an approved external directory; a script is project work,
                // so its working directory must stay inside this project's boundary.
                if (!inside(location.project.canonical, target.absolute))
                  return yield* Effect.fail(
                    new ToolFailure({ message: "The script working directory must be inside this project." }),
                  )
                const scriptArgs = ScriptPython.scriptArgs(staged.file, args, dryRun)
                // The planner-readable command names only the interpreter and the staged file. User
                // arguments travel in the argv array and the approval metadata; putting them in this
                // display string would let their text influence runtime planning.
                const display = ScriptPython.command(interpreter.executable, [staged.file])
                const plan = {
                  language: ScriptPython.language,
                  scriptHash: staged.hash,
                  purpose: input.purpose,
                  args,
                  workdir: target.absolute,
                  runtime: interpreter.executable,
                  timeoutMs: timeout,
                  dryRun,
                  retention,
                  filesystem: "project-root",
                  network: "denied-by-confinement",
                  credentials: "OB-ENV grants only",
                }

                const created = yield* shell.create(
                  {
                    command: display,
                    cwd: target.absolute,
                    timeout,
                    // A script may read only the variables this tool grants, never the host's.
                    inheritEnv: false,
                    // Structured argv: the executable and every argument cross the process boundary
                    // as separate values, so no model text is parsed by a shell.
                    argv: { executable: interpreter.executable, args: scriptArgs },
                    metadata: { sessionID: context.sessionID, script: { id, hash: staged.hash, purpose: input.purpose } },
                  },
                  (invocation) =>
                    Effect.gen(function* () {
                      invocation.env.AGENT = "1"
                      invocation.env.openbots = "1"
                      invocation.env.AI_AGENT ||= "openbots"
                      invocation.env.openbots_SESSION_ID = context.sessionID
                      // Python otherwise encodes stdio with the Windows OEM code page, which turns
                      // non-ASCII output into different characters before the capture reads it.
                      invocation.env.PYTHONIOENCODING = "utf-8"
                      invocation.env.PYTHONUTF8 = "1"
                      for (const name of SCRIPT_ENV)
                        if (process.env[name] !== undefined) invocation.env[name] = process.env[name]
                      // One approval path with the shell tool: directory resolution, external
                      // authorization, the permission assertion and the post-approval directory
                      // check. The command is already a structured argv, so there is no shell
                      // command to scan; the metadata carries the exact approved plan and source.
                      yield* ShellAuthorize.prepare(
                        { access, permission, environment, config },
                        invocation,
                        context,
                        {
                          skipScan: true,
                          action: "shell",
                          resources: [`script:${staged.hash}`],
                          // The staged script lives in the managed data directory, outside the project
                          // root, so the confinement needs this exact directory granted to read it.
                          roots: [staged.directory],
                          metadata: {
                            kind: "script_execute",
                            command: input.source,
                            workdir: target.absolute,
                            script: plan,
                          },
                        },
                      )
                      // Approval cannot describe different bytes than the ones about to run.
                      const actual = yield* Effect.promise(() => ScriptStore.read(staged.file))
                      if (ScriptStore.hash(actual) !== staged.hash)
                        return yield* Effect.fail(new Error("The staged script changed after approval; execution was refused."))
                    }),
                )
                const started = Date.now()

                // Compile before running: a syntax error is reported without executing a statement.
                const check = yield* shell.create(
                  {
                    command: ScriptPython.command(interpreter.executable, [...ScriptPython.compileArgs(staged.file)]),
                    cwd: target.absolute,
                    timeout: Math.min(timeout, 30_000),
                    inheritEnv: false,
                    argv: { executable: interpreter.executable, args: [...ScriptPython.compileArgs(staged.file)] },
                    metadata: { sessionID: context.sessionID, script: { id, phase: "validate" } },
                  },
                  (invocation) =>
                    Effect.sync(() => {
                      invocation.roots = [staged.directory]
                      invocation.env.AGENT = "1"
                      invocation.env.openbots = "1"
                      invocation.env.openbots_SESSION_ID = context.sessionID
                      invocation.env.PYTHONIOENCODING = "utf-8"
                      invocation.env.PYTHONUTF8 = "1"
                      for (const name of SCRIPT_ENV)
                        if (process.env[name] !== undefined) invocation.env[name] = process.env[name]
                    }),
                )
                const checked = yield* shell.result(check)
                yield* shell.remove(check.id).pipe(Effect.ignore)
                if (checked.capture && (checked.info.exit ?? 1) !== 0) {
                  return yield* Effect.fail(
                    new ToolFailure({
                      message: `Python rejected the script before execution:\n${checked.capture.output}`,
                    }),
                  )
                }

                const result = yield* Effect.gen(function* () {
                  const job = yield* jobs.start({
                    id: created.id,
                    type: name,
                    title: input.purpose,
                    metadata: {
                      sessionID: context.sessionID,
                      scriptID: id,
                      hash: staged.hash,
                      purpose: input.purpose,
                      language: ScriptPython.language,
                      runtime: interpreter.executable,
                    },
                    // A job cancelled by the session (or the Stop control) closes its scope. Removing
                    // the shell there is what actually ends the sandboxed process; without it the job
                    // would report cancelled while the script kept running to its deadline.
                    run: shell
                      .result(created)
                      .pipe(
                        Effect.map((result) => result.capture?.output ?? ""),
                        Effect.onInterrupt(() => shell.remove(created.id).pipe(Effect.ignore)),
                      ),
                  })
                  const blocked = yield* jobs
                    .block({ id: job.id, sessionID: context.sessionID })
                    .pipe(Effect.onInterrupt(() => jobs.cancel(job.id).pipe(Effect.ignore)))
                  const cancelled = blocked?.info.status === "cancelled"
                  // The job's done deferred can resolve just before its scope closes, so the cancelled
                  // run is torn down here too. Removing an already removed shell is a no-op.
                  if (cancelled) yield* shell.remove(created.id).pipe(Effect.ignore)
                  return {
                    result: yield* shell.result(created),
                    cancelled,
                  }
                }).pipe(Effect.onInterrupt(() => shell.remove(created.id).pipe(Effect.ignore)))

                const durationMs = Date.now() - started
                const settled = result.result
                const timedOut = settled.info.status === "timeout"
                const cancelled = result.cancelled && !timedOut
                const exit = settled.info.exit
                const status: Output["status"] = cancelled
                  ? "cancelled"
                  : timedOut
                    ? "timed_out"
                    : exit === 0
                      ? "completed"
                      : "failed"
                const failed = status !== "completed"
                retain = retention === "always" || (retention === "on-failure" && failed && status !== "cancelled")
                yield* cleanup(retain)
                // One execution record per run: a reader can follow the exact command, its exit and
                // its capture without a second entry duplicating the same run.
                yield* changeSet
                  .recordCommand({ sessionID: context.sessionID, command: display, failed })
                  .pipe(Effect.ignore)

                const reconciled = failed
                  ? undefined
                  : yield* changeSet.reconcile(context.sessionID).pipe(Effect.orElseSucceed(() => undefined))
                const output: Output = {
                  executionId: id,
                  language: ScriptPython.language,
                  status,
                  ...(exit === undefined ? {} : { exit }),
                  durationMs,
                  outputPreview: settled.capture?.output ?? "",
                  outputTruncated: settled.capture?.truncated ?? false,
                  outputFile: settled.info.file,
                  artifacts: [...(reconciled?.paths ?? [])],
                  verification: failed
                    ? { status: "failed", detail: timedOut ? "The script exceeded its timeout." : `Exit code ${exit ?? "unknown"}.` }
                    : { status: "not_run", detail: "A completed script is not a verified task; run the project's checks." },
                  ...(timedOut ? { error: `The script exceeded its ${timeout} ms timeout.` } : {}),
                  ...(cancelled ? { error: "The script was cancelled." } : {}),
                  scriptHash: staged.hash,
                  retained: retain,
                  dryRun: dryRun ? "advisory" : "none",
                  ...(settled.capture === undefined && !cancelled ? { error: "The script's output was not captured." } : {}),
                }
                return {
                  output,
                  content: render(output),
                  metadata: {
                    scriptID: id,
                    purpose: input.purpose,
                    hash: staged.hash,
                    status: output.status,
                    retained: output.retained,
                    changedFiles: output.artifacts,
                    evidence: [
                      {
                        kind: "command",
                        reference: display,
                        note: [
                          `script ${id}`,
                          ScriptPython.language,
                          output.status,
                          ...(output.exit === undefined ? [] : [`exit ${output.exit}`]),
                          `${output.durationMs}ms`,
                        ].join(", "),
                        status: failed ? "failed" : "recorded",
                      },
                    ],
                  },
                }
              }).pipe(
                Effect.ensuring(cleanup(retain)),
                Effect.mapError(
                  (error) =>
                    new ToolFailure({
                      message:
                        error instanceof ToolFailure
                          ? error.message
                          : `Script execution failed: ${input.purpose}`,
                      error,
                    }),
                ),
              )
            }).pipe(Effect.provideContext(runtime)),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
