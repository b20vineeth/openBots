export * as BuildTool from "./build.js"

import { SystemPart, ToolFailure } from "@openbots/ai"
import type { Context } from "@openbots/plugin/effect/plugin"
import type { SessionHooks } from "@openbots/plugin/effect/session"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskResult } from "@openbots/schema/task-result"
import { TaskVerification } from "@openbots/schema/task-verification"
import { FSUtil } from "@openbots/util/fs-util"
import { Effect, Schema } from "effect"
import { BuildRun } from "../../build/run.js"
import type { BuildExecute } from "../../build/execute.js"
import type { Platform } from "../../build.js"
import { ChangeSet } from "../../change-set.js"
import { Config } from "../../config.js"
import { Environment } from "../../environment/index.js"
import { FileAccess } from "../../file-access.js"
import { Permission } from "../../permission.js"
import { NonNegativeInt } from "../../schema.js"
import { Shell } from "../../shell.js"
import { ShellSelect } from "../../shell/select.js"

/**
 * Authorized build and test verification as a tool.
 *
 * The tool is a thin adapter over `BuildRun`, which drives the existing shell service: detection,
 * planning, permission approval, sandbox confinement, timeouts and cancellation are the same code
 * the shell tool uses, and there is no second executor. Every result is derived from a real exit
 * code; a blocked plan, a missing toolchain or an interrupted run is never reported as a pass.
 */

export const name = "build_verify"

/** Builds are slower than a single command, so the default allows a cold dependency resolve. */
export const DEFAULT_TIMEOUT_MS = 10 * 60 * 1_000

const DESCRIPTION = [
  "Detect this project's build system and run its real build and test commands through the authorized, sandboxed shell.",
  "Returns one verification check per command with the actual exit code, duration and durable evidence path, plus evidence records the task report reads.",
  "Use it after generating or modifying source code, updating dependencies or adding tests, and before reporting the work as complete.",
  "Commands need the same approval as the shell tool. A missing toolchain, a wrapper this platform cannot run or a test command that discovered no tests is reported as blocked, never replaced by an unsandboxed fallback.",
  "Set `directory` to verify a project below the workspace root; it defaults to the workspace root.",
].join(" ")

const Input = Schema.Struct({
  directory: Schema.optionalKey(Schema.String).annotate({
    description: "Project-relative directory to verify. Defaults to the workspace root.",
  }),
  plan: Schema.optionalKey(Schema.String).annotate({
    description: "Plan ID these checks support, when the work is tracked by a task plan.",
  }),
  timeout: Schema.optionalKey(NonNegativeInt).annotate({
    description: `Per-command timeout in milliseconds. Defaults to ${DEFAULT_TIMEOUT_MS}.`,
  }),
  modules: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description:
      "Maven module paths or Gradle subprojects to verify. Omitted verifies the whole project; an unsupported name is reported, not run.",
  }),
  tests: Schema.optionalKey(Schema.Array(Schema.String)).annotate({
    description:
      "Maven -Dtest selectors or Gradle --tests filters to run. Omitted runs the project's own test lifecycle.",
  }),
})

const Executed = Schema.Struct({
  executionId: Schema.String,
  kind: Schema.Literals(["build", "test"]),
  stack: Schema.String,
  command: Schema.String,
  cwd: Schema.String,
  status: TaskVerification.Status,
  classification: Schema.String,
  exit: Schema.optionalKey(Schema.Number),
  durationMs: Schema.Number,
  evidence: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
})

const Output = Schema.Struct({
  workspace: Schema.String,
  planID: Schema.String,
  status: Schema.Literals(["passed", "failed", "blocked", "partial", "not_executed"]),
  checks: Schema.Array(TaskVerification.Check),
  executions: Schema.Array(Executed),
  evidence: Schema.Array(TaskResult.Evidence),
})

type Output = typeof Output.Type

/** The platform vocabulary detection uses, derived from the host the runtime is already on. */
const platform = (): Platform =>
  process.platform === "win32" ? "win32" : process.platform === "darwin" ? "darwin" : "linux"

const statusOf = (checks: readonly TaskVerification.Check[]): Output["status"] => {
  // A project that declares nothing to build answers `not_applicable`; that is the absence of a
  // verification, so the run as a whole is not executed rather than passed.
  const applicable = checks.filter((check) => check.status !== "not_applicable")
  if (applicable.length === 0) return "not_executed"
  if (applicable.some((check) => check.status === "failed")) return "failed"
  const passed = applicable.filter((check) => check.status === "passed").length
  const blocked = applicable.filter((check) => check.status === "blocked" || check.status === "not_run").length
  if (blocked === 0) return "passed"
  return passed > 0 ? "partial" : "blocked"
}

/**
 * Evidence a task result can follow.
 *
 * An executed command points at itself so a reader can re-run it, and at the shell's capture file
 * through the check that carries it. A command the planner refused never started, so it has no
 * execution record and no output to point at; it is recorded once, as `not_run`, with its reason. A
 * command that started and was blocked - cancelled, timed out, unstartable - already has an execution
 * record, and must not be repeated here: two records for one run double-count File Activity and make
 * the same refusal look like two attempts.
 */
export const evidenceOf = (input: {
  readonly executions: readonly BuildExecute.Execution[]
  readonly checks: readonly TaskVerification.Check[]
}): readonly TaskResult.Evidence[] => {
  const executed = input.executions.map(
    (execution): TaskResult.Evidence => ({
      kind: execution.kind === "test" ? "unit_test" : "command",
      reference: execution.command,
      note: [
        execution.stack,
        execution.kind,
        execution.status,
        execution.classification,
        `run ${execution.id.slice(0, 8)}`,
        ...(execution.exit === undefined ? [] : [`exit ${execution.exit}`]),
        `${execution.duration}ms`,
      ].join(", "),
      status: execution.status === "failed" ? "failed" : execution.status === "blocked" ? "not_run" : "recorded",
    }),
  )
  const started = new Set(input.executions.map((execution) => `build-${execution.kind}-${execution.index}`))
  const blocked = input.checks
    .filter((check) => check.status === "blocked" && check.id.startsWith("build-") && !started.has(check.id))
    .map(
      (check): TaskResult.Evidence => ({
        kind: check.method === "test" ? "unit_test" : "command",
        reference: check.actual ?? check.expected,
        ...(check.error === undefined ? {} : { note: check.error }),
        status: "not_run",
      }),
    )
  return [...executed, ...blocked]
}

const render = (output: Output) => {
  const lines = [
    `Build verification (${output.status.toUpperCase()}) in ${output.workspace}`,
    ...output.executions.map((execution) =>
      [
        `- ${execution.kind}: ${execution.stack}, ${execution.status} (${execution.classification})`,
        ...(execution.exit === undefined ? [] : [`exit ${execution.exit}`]),
        `${execution.durationMs} ms`,
        `\`${execution.command}\``,
        ...(execution.evidence === undefined ? [] : [`evidence: ${execution.evidence}`]),
        ...(execution.error === undefined ? [] : [`error: ${execution.error}`]),
      ].join(" — "),
    ),
    ...output.checks
      .filter((check) => check.status === "blocked" || check.status === "not_run")
      .map((check) => `- ${check.method} not executed: ${check.actual ?? check.expected}`),
  ]
  if (output.executions.length === 0 && output.checks.every((check) => check.status === "not_applicable"))
    lines.push("No supported build or test command was found for this project.")
  return lines.join("\n")
}

/**
 * A change that obliges the agent to verify before claiming completion.
 *
 * Only source edits count. Documentation, images and prose never schedule a build, so a question or
 * a docs-only change keeps the behaviour it had before this tool existed.
 */
const mutating = new Set(["write", "edit", "patch", "apply_patch", "multiedit"])
const documentation = /\.(?:md|mdx|markdown|txt|rst|adoc|org|png|jpe?g|gif|svg|webp|pdf)$/i

export function touchesCode(tool: string, input: unknown): boolean {
  if (!mutating.has(tool)) return false
  const value = input as { path?: unknown; patchText?: unknown } | undefined
  const paths: string[] = []
  if (typeof value?.path === "string") paths.push(value.path)
  if (typeof value?.patchText === "string")
    for (const match of value.patchText.matchAll(/^(?:\*\*\* (?:Update|Add|Delete) File:|\+\+\+|=== modified file) (.+)$/gm))
      paths.push(match[1]!.trim())
  // A mutation whose target cannot be read is treated as source: a missed verification is worse
  // than one build too many, and the agent can still report that the project declares no build.
  return paths.length === 0 || paths.some((path) => !documentation.test(path))
}

const REMINDER = [
  "<build-verification-required>",
  "Source files changed since the last build verification in this session.",
  "Before reporting this work as complete, call `build_verify` for the project you changed and report the actual exit codes and checks it returns.",
  "If the change is documentation-only, or the project declares no build or test command, skip the tool and say why in your answer.",
  "Generated files, suggestions and confidence are not verification evidence.",
  "</build-verification-required>",
].join("\n")

interface Tracked {
  changed: boolean
  reminded: boolean
}

export const Plugin = {
  id: "tool.build",
  effect: Effect.fn("BuildTool.Plugin")(function* (ctx: Context) {
    const access = yield* FileAccess.Service
    const selection = yield* ShellSelect.Service
    const fs = yield* FSUtil.Service
    // Hooks and tool bodies run in a narrower context than this plugin, so the services the build
    // path needs are captured here and supplied explicitly, as the scheduling plugin does.
    const runtime = yield* Effect.context<
      | ChangeSet.Service
      | Config.Service
      | Environment.Service
      | FileAccess.Service
      | Permission.Service
      | Shell.Service
    >()
    const tracked = new Map<string, Tracked>()

    const hook = (event: SessionHooks["context"]) =>
      Effect.sync(() => {
        const current = tracked.get(event.sessionID)
        if (current === undefined || !current.changed || current.reminded) return
        // Only a session that can actually run the tool is reminded; otherwise the guidance would
        // ask for work the agent has no way to do.
        if (event.tools[name] === undefined) return
        current.reminded = true
        event.system.push(SystemPart.make(REMINDER))
      })
    yield* ctx.session.hook("context", hook)

    yield* ctx.tool.hook("execute.after", (event) =>
      Effect.sync(() => {
        if (event.tool === name) {
          // A verification pass that ran clears the obligation even when it failed: the failure is
          // now evidence, and repeating the same build would only duplicate it.
          if (event.status === "completed") tracked.set(event.sessionID, { changed: false, reminded: false })
          return
        }
        if (event.status !== "completed" || !touchesCode(event.tool, event.input)) return
        tracked.set(event.sessionID, { changed: true, reminded: false })
      }),
    )

    yield* ctx.tool
      .transform((editor) => {
        editor.add({
          name,
          options: { codemode: false },
          description: DESCRIPTION,
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              // The caller names a directory inside the workspace; resolution refuses anything else,
              // so a build can never be aimed at another project or an unauthorized path.
              const target = yield* access.resolve({ path: input.directory ?? ".", kind: "directory" })
              const shell = yield* selection.resolve({ priority: "compat" })
              const planID = TaskPlan.ID.make(input.plan ?? `build-verify:${context.sessionID}`)
              const result = yield* BuildRun.run({
                planID,
                context,
                fs,
                root: target.absolute,
                platform: platform(),
                shell,
                timeout: input.timeout ?? DEFAULT_TIMEOUT_MS,
                ...(input.modules === undefined && input.tests === undefined
                  ? {}
                  : {
                      targets: {
                        ...(input.modules === undefined ? {} : { modules: input.modules }),
                        ...(input.tests === undefined ? {} : { tests: input.tests }),
                      },
                    }),
              })
              const checks = result.checks
              const output: Output = {
                workspace: target.absolute,
                planID,
                status: statusOf(checks),
                checks: [...checks],
                executions: result.executions.map((execution) => ({
                  executionId: execution.id,
                  kind: execution.kind,
                  stack: execution.stack,
                  command: execution.command,
                  cwd: execution.cwd,
                  status: execution.status,
                  classification: execution.classification,
                  ...(execution.exit === undefined ? {} : { exit: execution.exit }),
                  durationMs: execution.duration,
                  ...(execution.evidence === undefined ? {} : { evidence: execution.evidence }),
                  ...(execution.error === undefined ? {} : { error: execution.error }),
                })),
                evidence: [...evidenceOf({ executions: result.executions, checks })],
              }
              return {
                output,
                content: render(output),
                // The task report reads this: checks for the reader, evidence pointers for the
                // durable record. Nothing here is inferred beyond what the commands reported.
                metadata: { planID, workspace: output.workspace, status: output.status, evidence: output.evidence },
              }
            }).pipe(
              Effect.provideContext(runtime),
              Effect.mapError((error) =>
                error instanceof ToolFailure
                  ? error
                  : new ToolFailure({ message: "Build verification could not run", error }),
              ),
            ),
        })
      })
      .pipe(Effect.orDie)
  }),
}
