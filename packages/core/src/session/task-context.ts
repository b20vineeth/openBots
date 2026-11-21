export * as TaskContext from "./task-context.js"

import { Result } from "effect"
import { Patch } from "@openbots/util/patch"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskResult } from "@openbots/schema/task-result"
import { Permission } from "../permission.js"
import { touchesCode } from "../tool/plugin/build.js"
import { SessionMessage } from "./message.js"

/**
 * What a scheduled task is told before it runs, and what it reports afterwards.
 *
 * A task gets its own objective, the user request the plan answers, its workspace, and the
 * results of the tasks it declared as dependencies — not the parent conversation. Results
 * cross as bounded summaries and references, filtered by the receiving agent's read
 * permissions, so an agent learns what it needs without inheriting someone else's context.
 */

/** Caps for the parts of a prompt that repeat something another agent produced. */
const REQUEST = 4_000
const SHARED = 6_000

export interface Workspace {
  readonly projectID: string
  readonly directory: string
}

export interface Input {
  readonly plan: TaskPlan.Plan
  readonly task: TaskPlan.Task
  readonly workspace: Workspace
  /** Results available to this task; only those for its declared dependencies are shared. */
  readonly dependencies?: readonly TaskResult.Result[]
  /** The receiving agent's rules. File references it may not read stay out of its prompt. */
  readonly permissions?: Permission.Ruleset
  /** An approved investigation correction for this retry, bounded and redacted. */
  readonly correction?: string
}

export function render(input: Input): string {
  return [
    "You are a subagent spawned by another session.",
    `Plan task ${input.task.id} of plan ${input.plan.id}: ${input.task.description}`,
    "",
    input.task.objective,
    "",
    ...(input.correction === undefined
      ? []
      : [
          "Approved correction from an error investigation:",
          TaskResult.truncate(TaskResult.redact(input.correction), 2_000),
          "",
          "This retry is limited to that correction. Do not make unrelated changes.",
          "",
        ]),
    "User request this task belongs to:",
    TaskResult.truncate(input.plan.request, REQUEST),
    "",
    `Workspace: ${input.workspace.directory} (project ${input.workspace.projectID}). Work only inside it.`,
    "",
    ...(input.task.dependencies.length === 0
      ? ["This task depends on no other task, so no earlier result was shared with it."]
      : ["Results from the tasks this task depends on:", "", ...shared(input)]),
    "",
    `Expected output: ${input.task.expectedOutput}`,
    "Report back with a short summary of what you did or found, the files you changed, and how to verify the result.",
  ].join("\n")
}

/**
 * Renders dependency results in the order the task declares them. A result that is missing,
 * from another plan, or from another project is never rendered — the task is told it was
 * not shared instead, so it can ask rather than assume.
 */
function shared(input: Input): readonly string[] {
  const blocks: string[] = []
  const withheld: string[] = []
  let budget = SHARED

  for (const dependency of input.task.dependencies) {
    const result = input.dependencies?.find((candidate) => candidate.taskID === dependency)
    if (result === undefined) {
      withheld.push(`${dependency} (no result was recorded)`)
      continue
    }
    const safe = TaskResult.normalize(result)
    if (safe.planID !== input.plan.id) {
      withheld.push(`${dependency} (belongs to another plan)`)
      continue
    }
    if (safe.projectID !== undefined && safe.projectID !== input.workspace.projectID) {
      withheld.push(`${dependency} (belongs to another project)`)
      continue
    }
    const block = describe(safe, input.permissions)
    if (block.length > budget) {
      withheld.push(
        `${dependency} (result omitted for length${result.sessionID === undefined ? "" : `; read session ${result.sessionID}`})`,
      )
      budget = 0
      continue
    }
    blocks.push(block)
    budget -= block.length
  }

  return [
    ...(blocks.length === 0 ? [] : [blocks.join("\n\n"), ""]),
    ...(withheld.length === 0 ? [] : [`Not shared: ${withheld.join("; ")}.`]),
  ]
}

function describe(result: TaskResult.Result, permissions?: Permission.Ruleset): string {
  const files = result.changedFiles.filter((file) => !denied(file, permissions))
  const evidence = result.evidence.filter((item) => item.kind !== "file" || !denied(item.reference, permissions))
  const hidden = result.changedFiles.length - files.length + result.evidence.length - evidence.length
  const session = result.sessionID === undefined ? "" : `, session ${result.sessionID}`
  return [
    `### ${result.taskID} — ${result.status} (agent ${result.agent}${session})`,
    result.summary.trim() || "The task did not write a summary.",
    `Changed files: ${files.length === 0 ? "none reported" : files.join(", ")}`,
    ...(evidence.length === 0 ? [] : [`Evidence: ${evidence.map(quote).join("; ")}`]),
    ...(result.warnings.length === 0 ? [] : [`Warnings: ${result.warnings.join(" | ")}`]),
    ...(result.error === undefined ? [] : [`Error: ${result.error}`]),
    ...(hidden === 0 ? [] : [`${hidden} reference${hidden === 1 ? "" : "s"} withheld by your permissions.`]),
  ].join("\n")
}

function quote(item: TaskResult.Evidence) {
  const note = item.note === undefined ? "" : ` (${item.note})`
  return `${item.kind} ${item.reference}${note}`
}

/** A read the agent may not perform is also a reference it may not receive. */
function denied(path: string, permissions?: Permission.Ruleset): boolean {
  if (permissions === undefined) return false
  return Permission.evaluate("read", path, permissions).effect === "deny"
}

/** Workspace-relative files a task changed, from its own completed tool calls. */
export function changes(messages: readonly SessionMessage.Info[]): readonly string[] {
  const paths = messages.flatMap((message) => (message.type === "assistant" ? message.content.flatMap(changedBy) : []))
  return [...new Set(paths)]
}

/**
 * Durable execution evidence a task produced, from its own completed tool calls.
 *
 * A Playwright run counts as evidence only once its result file was written, so the pointer is the
 * persisted `execution.json` rather than the browser session that produced it. A build verification
 * contributes the command it ran and the command it refused to run, so a task that only created
 * files can never look verified.
 *
 * Verification is evidence about a tree, not about a session. A build that finished before a later
 * source edit proved a tree that no longer exists, so it is left out: otherwise a passing build
 * would keep verifying source that was changed afterwards. It stays in the transcript; it simply
 * does not aggregate into this task's report.
 */
export function executions(messages: readonly SessionMessage.Info[]): readonly TaskResult.Evidence[] {
  const parts = messages.flatMap((message) => (message.type === "assistant" ? message.content : []))
  const lastChange = parts.findLastIndex((part) => part.type === "tool" && part.state.status === "completed" && touchesCode(part.name, part.state.input))
  const evidence = parts.flatMap((part, index) => [
    ...executedBy(part),
    ...(index > lastChange ? verifiedBy(part) : []),
  ])
  return [...new Map(evidence.map((item) => [`${item.kind}:${item.reference}`, item])).values()]
}

function executedBy(part: SessionMessage.AssistantContent): readonly TaskResult.Evidence[] {
  if (part.type !== "tool" || part.state.status !== "completed") return []
  const metadata = part.state.metadata
  if (metadata === undefined || part.name !== "playwright_run_tests") return []
  if (typeof metadata.runFile !== "string") return []
  const note = describeRun(metadata)
  const failed =
    (typeof metadata.failed === "number" && metadata.failed > 0) ||
    (typeof metadata.timedOut === "number" && metadata.timedOut > 0)
  return [
    {
      kind: "e2e_test",
      reference: metadata.runFile,
      ...(note === undefined ? {} : { note }),
      status: failed ? "failed" : "recorded",
    },
  ]
}

/**
 * Build and test evidence a task produced, from `build_verify` metadata.
 *
 * The tool records each command it ran, plus each command it refused to run, with the status the
 * runtime observed. The status is preserved: a blocked command stays `not_run` and therefore cannot
 * aggregate into a passing verification, while a command that really ran and failed stays `failed`.
 */
function verifiedBy(part: SessionMessage.AssistantContent): readonly TaskResult.Evidence[] {
  if (part.type !== "tool" || part.state.status !== "completed" || part.name !== "build_verify") return []
  const metadata = part.state.metadata
  if (metadata === undefined || !Array.isArray(metadata.evidence)) return []
  return metadata.evidence.flatMap((item): TaskResult.Evidence[] => {
    if (typeof item !== "object" || item === null) return []
    const entry = item as Record<string, unknown>
    if (entry.kind !== "command" && entry.kind !== "unit_test") return []
    if (typeof entry.reference !== "string" || entry.reference.length === 0) return []
    return [
      {
        kind: entry.kind,
        reference: entry.reference,
        ...(typeof entry.note === "string" ? { note: entry.note } : {}),
        ...(entry.status === "failed" || entry.status === "not_run" ? { status: entry.status } : {}),
      },
    ]
  })
}

/** One line of run totals, so a reviewer can judge a result without opening the file. */
function describeRun(metadata: Record<string, unknown>): string | undefined {
  const facts = [
    typeof metadata.status === "string" ? metadata.status : undefined,
    typeof metadata.passed === "number" && typeof metadata.total === "number"
      ? `${metadata.passed}/${metadata.total} passed`
      : undefined,
    typeof metadata.failed === "number" ? `${metadata.failed} failed` : undefined,
    typeof metadata.skipped === "number" ? `${metadata.skipped} skipped` : undefined,
    typeof metadata.artifacts === "number"
      ? `${metadata.artifacts} artifact${metadata.artifacts === 1 ? "" : "s"}`
      : undefined,
  ].filter((fact) => fact !== undefined)
  return facts.length === 0 ? undefined : facts.join(", ")
}

function changedBy(part: SessionMessage.AssistantContent): readonly string[] {
  if (part.type !== "tool" || part.state.status !== "completed") return []
  const input = part.state.input
  if (part.name === "write" || part.name === "edit") return typeof input.path === "string" ? [input.path] : []
  // A patch names every file it touches, so the same summary works for one call or many.
  if (part.name !== "patch" || typeof input.patchText !== "string") return []
  const parsed = Patch.parse(input.patchText)
  return Result.isSuccess(parsed) ? parsed.success.map((hunk) => hunk.path) : []
}
