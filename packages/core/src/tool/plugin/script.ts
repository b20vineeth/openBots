export * as ScriptTool from "./script.js"

import path from "node:path"
import { rm } from "node:fs/promises"
import { ToolFailure } from "@openbots/ai"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import type { Context } from "@openbots/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import { ChangeSet } from "../../change-set.js"
import { Config } from "../../config.js"
import { Environment } from "../../environment/index.js"
import { EnvironmentVariables } from "../../environment-variables.js"
import { FileAccess } from "../../file-access.js"
import { Job } from "../../job.js"
import { Location } from "../../location.js"
import { Permission } from "../../permission.js"
import { NonNegativeInt } from "../../schema.js"
import { Shell } from "../../shell.js"
import { ShellAuthorize } from "../../shell/authorize.js"
import { ScriptLanguages } from "../../script/language.js"
import { ScriptStore } from "../../script/store.js"
import { ScriptValidate } from "../../script/validate.js"
import { Global } from "@openbots/util/global"

/**
 * Authorized, sandboxed script execution as a shared built-in tool.
 *
 * A script is validated, staged in the project's managed data directory, approved by digest and
 * content, re-read to prove it did not change, and executed through `Shell.Service` with an argument
 * array - never a shell command string. The shell service owns confinement, timeouts and
 * cancellation; this tool owns the artifact, the approval contract and the result record.
 *
 * One adapter per language provides the interpreter and the digest-checking runner; everything else
 * here is shared, so a new language cannot arrive with a weaker approval or confinement path.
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

/** Removes granted values from model-visible text and the capture file. */
const redact = (text: string, secrets: ReadonlyMap<string, string>) => {
  let value = text
  for (const secret of secrets.values()) {
    if (secret.length === 0) continue
    value = value.split(secret).join("[redacted]")
  }
  return value
}

const DESCRIPTION = [
  "Execute a script in Python, JavaScript, TypeScript, PowerShell or Bash through the authorized, sandboxed runtime and return its exit code, duration, output and produced files.",
  "Use it when an operation is repetitive, complex or too large for one tool call: codebase analysis, bulk file processing, log analysis, JSON/XML/CSV transformation, test-result aggregation, repository analysis or report generation.",
  "Use the existing dedicated tools for simple reads, writes, edits and searches; do not start a script for a single file or a trivial command.",
  "The script is staged in the project's managed data directory, never in the source tree, and is deleted after the run unless `retention` asks to keep it.",
  "Approval shows the full source and is bound to its content hash, language, arguments, working directory, runtime, timeout and credential names; changing any byte requires a new approval.",
  "`dryRun` passes `--dry-run` and runs with a read-only project grant, so writes are denied by the sandbox instead of being left to the script.",
  "`credentials` lists OB-ENV variable names. Their values are resolved after approval, injected only into the script process, redacted from captured output and never shown in the approval, the result or the evidence.",
]
  .join(" ")

const Input = Schema.Struct({
  language: Schema.Literals(ScriptLanguages.SUPPORTED).annotate({
    description: `Script language: ${ScriptLanguages.SUPPORTED.join(", ")}. A language whose runtime this host cannot confine is refused rather than run unconfined.`,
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
    description: `Execution timeout in milliseconds. Defaults to ${ScriptValidate.DEFAULT_TIMEOUT_MS} and cannot exceed ${ScriptValidate.MAX_TIMEOUT_MS}.`,
  }),
  dryRun: Schema.optionalKey(Schema.Boolean).annotate({
    description: "Pass `--dry-run` and run with a read-only project grant, so the sandbox denies writes.",
  }),
  credentials: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description:
      "OB-ENV variable names the script may read. Values are resolved after approval and redacted from output; they never appear in the source, arguments, approval, evidence or result.",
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
  language: Schema.Literals(ScriptLanguages.SUPPORTED),
  status: Schema.Literals(["completed", "failed", "cancelled", "timed_out"]),
  exit: Schema.optionalKey(Schema.Number),
  durationMs: Schema.Number,
  outputPreview: Schema.String,
  outputTruncated: Schema.Boolean,
  /** Present only while the capture file exists; a cancelled run's capture is removed with its shell. */
  outputFile: Schema.optionalKey(Schema.String),
  artifacts: Schema.Array(Schema.String),
  verification: Schema.Struct({
    status: Schema.Literals(["not_run", "failed"]),
    detail: Schema.optionalKey(Schema.String),
  }),
  error: Schema.optionalKey(Schema.String),
  scriptHash: Schema.String,
  retained: Schema.Boolean,
  dryRun: Schema.Literals(["none", "enforced"]),
  credentials: Schema.Array(Schema.String),
})

type Output = typeof Output.Type

const render = (output: Output) =>
  [
    `Script ${output.status} (exit ${output.exit ?? "n/a"}, ${output.durationMs} ms)`,
    `Purpose: ${output.status === "timed_out" ? "timed out" : output.status}`,
    ...(output.error === undefined ? [] : [`Error: ${output.error}`]),
    ...(output.artifacts.length > 0 ? [`Files changed: ${output.artifacts.join(", ")}`] : []),
    ...(output.outputFile === undefined ? ["The output was not retained."] : []),
    ...(output.retained ? ["The staged script was retained; it requires fresh approval before it can be replayed."] : []),
    ...(output.dryRun === "enforced" ? ["Dry run: read-only; the sandbox denied write access."] : []),
    ...(output.credentials.length > 0 ? [`OB-ENV credentials: ${output.credentials.join(", ")} (values redacted).`] : []),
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
      | EnvironmentVariables.Service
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
          // The same registration is a named direct tool for approvals and evidence, and a Code
          // Mode entry that calls this exact execute body. Both surfaces share one approval path.
          options: { codemode: true, direct: true },
          description: DESCRIPTION,
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              const credentialNames = input.credentials ?? []
              const validation = ScriptLanguages.validate({
                language: input.language,
                source: input.source,
                purpose: input.purpose,
                args: input.args ?? [],
                timeoutMs: input.timeoutMs ?? ScriptValidate.DEFAULT_TIMEOUT_MS,
                credentials: credentialNames,
              })
              if (!validation.ok) return yield* Effect.fail(new ToolFailure({ message: validation.message }))

              const adapter = ScriptLanguages.adapter(input.language)
              if (adapter === undefined)
                return yield* Effect.fail(
                  new ToolFailure({ message: `This build has no ${input.language} adapter.` }),
                )
              // The interpreter is the one the confinement model already approved for this host. A
              // language whose runtime is missing, or cannot be granted, is refused here instead of
              // being handed to a weaker path.
              const interpreter = adapter.resolve()
              if (interpreter === undefined)
                return yield* Effect.fail(
                  new ToolFailure({
                    message: `No ${input.language} runtime is available for this account, or the one installed cannot be confined. Install it for the current user and retry; the tool never provisions a runtime.`,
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
              const environmentVariables = yield* EnvironmentVariables.Service
              const projectID = location.project.id
              // OB-ENV project scopes are keyed by the cloud project identity, while a local project
              // id is a directory hash. Resolve against the project scope only when this project has
              // one; otherwise only global-scope entries are reachable, never another project's.
              const credentialProjectID = projectID.startsWith("prj") ? ProjectV2ID.ascending(projectID) : undefined

              const id = ScriptStore.executionID()
              const args = input.args ?? []
              const timeout = input.timeoutMs ?? adapter.defaultTimeoutMs
              const dryRun = input.dryRun === true
              const retention = input.retention ?? "none"
              const staged = yield* Effect.tryPromise({
                try: () =>
                  ScriptStore.write({
                    data: global.data,
                    projectID,
                    executionID: id,
                    language: input.language,
                    purpose: input.purpose,
                    args,
                    source: input.source,
                    ...(adapter.files === undefined ? {} : { extras: adapter.files() }),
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
                const scriptArgs = adapter.runArgs(staged.file, staged.hash, args, dryRun)
                // Resolved after approval, so a grant revoked before the run refuses instead of
                // starting the script without it. Values stay in this closure only.
                const granted = new Map<string, string>()
                // The planner-readable command names only the interpreter and the staged file. User
                // arguments travel in the argv array and the approval metadata; putting them in this
                // display string would let their text influence runtime planning.
                const display = adapter.command(adapter.display?.(interpreter.executable) ?? interpreter.executable, [
                  staged.file,
                ])
                const plan = {
                  language: adapter.language,
                  scriptHash: staged.hash,
                  purpose: input.purpose,
                  args,
                  workdir: target.absolute,
                  runtime: interpreter.executable,
                  timeoutMs: timeout,
                  dryRun,
                  retention,
                  filesystem: dryRun ? "read-only-project" : "project-root",
                  network: "denied-by-confinement",
                  credentials: credentialNames,
                  credentialScope: credentialProjectID === undefined ? "global" : "project",
                }

                const created = yield* shell.create(
                  {
                    command: display,
                    cwd: target.absolute,
                    timeout,
                    // A dry run is enforced by the confinement: the project root is read-only.
                    readOnly: dryRun,
                    // The staged script lives in app-owned data, outside the project, so it is a
                    // read-only grant and never a writable or externally authorized root.
                    readOnlyRoots: [staged.directory],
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
                          // The resource is the content, not a command line: one approval covers the
                          // exact script this run will execute. `save` stays empty because a script is
                          // arbitrary code and is never approved as a standing rule.
                          resources: [`script:${staged.hash}`],
                          save: [],
                          readOnlyRoots: [staged.directory],
                          metadata: {
                            kind: "script_execute",
                            command: input.source,
                            workdir: target.absolute,
                            summary: [
                              `The script is executed by ${path.basename(interpreter.executable)} in ${target.absolute}.`,
                              dryRun ? "Dry run: the project is read-only." : "The script may change files in this project.",
                              credentialNames.length === 0
                                ? "No OB-ENV credentials are granted."
                                : `OB-ENV credentials: ${credentialNames.join(", ")} (values are never shown).`,
                            ],
                            script: plan,
                          },
                        },
                      )
                      // Approval cannot describe different bytes than the ones about to run. The
                      // in-process digest check is the second, race-free half of this guarantee.
                      const actual = yield* Effect.promise(() => ScriptStore.read(staged.file))
                      if (ScriptStore.hash(actual) !== staged.hash)
                        return yield* Effect.fail(new Error("The staged script changed after approval; execution was refused."))
                      if (credentialNames.length === 0) return
                      const resolved = yield* environmentVariables
                        .resolve({
                          ...(credentialProjectID === undefined ? {} : { projectID: credentialProjectID }),
                          keys: credentialNames,
                        })
                        .pipe(
                          Effect.catchTag("Environment.Failure", (failure) =>
                            Effect.fail(new Error(`The OB-ENV grant could not be resolved: ${failure.message}`)),
                          ),
                        )
                      if (resolved.missing.length > 0)
                        return yield* Effect.fail(
                          new Error(`The approved OB-ENV variables are unavailable: ${resolved.missing.join(", ")}`),
                        )
                      // A separate channel from inherited environment: only this explicit grant may
                      // carry a secret-shaped name into the confined process.
                      invocation.credentialEnv = invocation.credentialEnv ?? {}
                      for (const [name, value] of Object.entries(resolved.values)) {
                        invocation.credentialEnv[name] = value
                        granted.set(name, value)
                      }
                    }),
                )
                const started = Date.now()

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
                      language: adapter.language,
                      runtime: interpreter.executable,
                      credentials: credentialNames,
                      dryRun,
                    },
                    // A cancelled job closes its scope; removing the shell there is what ends the
                    // sandboxed process instead of leaving it to run out its deadline.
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
                  // The job's done deferred can resolve just before its scope closes, so tear the
                  // cancelled run down here too; removing an already removed shell is a no-op.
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
                // The runner verifies the digest on the exact bytes it executes, and compiles them
                // before the first statement. Both are refusals, not script failures.
                if (!cancelled && !timedOut && exit === adapter.digestExit)
                  return yield* Effect.fail(new Error("The staged script changed after approval; execution was refused."))
                if (!cancelled && !timedOut && exit === adapter.syntaxExit)
                  return yield* Effect.fail(
                    new ToolFailure({
                      message: `${adapter.language} rejected the script before execution:\n${settled.capture?.output ?? ""}`,
                    }),
                  )
                // A granted value must not persist in the capture, since the file outlives the run.
                if (granted.size > 0 && !cancelled) {
                  const scrubbed = yield* Effect.tryPromise({
                    try: async () => {
                      const file = Bun.file(settled.info.file)
                      if (!(await file.exists())) return true
                      await Bun.write(settled.info.file, redact(await file.text(), granted))
                      return true
                    },
                    catch: () => false,
                  })
                  if (!scrubbed) {
                    yield* Effect.promise(() => rm(settled.info.file, { force: true }).catch(() => {}))
                    return yield* Effect.fail(
                      new Error("The script output could not be redacted, so it was removed instead of persisting a credential."),
                    )
                  }
                }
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

                // A dry run holds a read-only grant, so it cannot have changed a project file: the
                // session's earlier changes must not be reported as this run's activity.
                const reconciled =
                  failed || dryRun
                    ? undefined
                    : yield* changeSet.reconcile(context.sessionID).pipe(Effect.orElseSucceed(() => undefined))
                // A cancelled run's shell is removed to stop its process, which removes the capture
                // with it. A path that no longer exists is not an output reference, so the field is
                // omitted instead of naming a deleted file.
                const outputFile = settled.info.file
                const captured = yield* Effect.promise(() => Bun.file(outputFile).exists())
                const output: Output = {
                  executionId: id,
                  language: adapter.language,
                  status,
                  ...(exit === undefined ? {} : { exit }),
                  durationMs,
                  outputPreview: redact(settled.capture?.output ?? "", granted),
                  outputTruncated: settled.capture?.truncated ?? false,
                  ...(captured ? { outputFile } : {}),
                  artifacts: [...(reconciled?.paths ?? [])],
                  verification: failed
                    ? {
                        status: "failed",
                        detail: cancelled
                          ? "The script was cancelled before it finished."
                          : timedOut
                            ? "The script exceeded its timeout."
                            : `Exit code ${exit ?? "unknown"}.`,
                      }
                    : { status: "not_run", detail: "A completed script is not a verified task; run the project's checks." },
                  ...(timedOut ? { error: `The script exceeded its ${timeout} ms timeout.` } : {}),
                  ...(cancelled ? { error: "The script was cancelled." } : {}),
                  scriptHash: staged.hash,
                  retained: retain,
                  dryRun: dryRun ? "enforced" : "none",
                  credentials: credentialNames,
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
                    dryRun: output.dryRun,
                    credentials: credentialNames,
                    changedFiles: output.artifacts,
                    // File Activity reads a tool's recorded files from its metadata, so the files this
                    // execution changed are visible there without a second activity service.
                    files: output.artifacts.map((file) => ({ file })),
                    evidence: [
                      {
                        kind: "command",
                        reference: display,
                        note: [
                          `script ${id}`,
                          adapter.language,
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
