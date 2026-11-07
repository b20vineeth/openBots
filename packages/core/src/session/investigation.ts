export * as InvestigationReport from "./investigation.js"

import { Investigation } from "@openbots/schema/investigation"
import { TaskHistory } from "@openbots/schema/task-history"
import { TaskResult } from "@openbots/schema/task-result"
import { TaskVerification } from "@openbots/schema/task-verification"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskScheduler } from "./task-scheduler.js"

/**
 * Turns a real execution failure into an investigation a reader can check.
 *
 * The investigation never runs anything. It reads the failed task, the command it recorded, its
 * evidence and the verification report, classifies the failure from that text, and states its
 * hypotheses as hypotheses. A signature keeps the same failure from being reopened repeatedly.
 */

export interface Input {
  readonly sessionID: string
  readonly projectID?: string
  readonly plan: TaskPlan.Plan
  readonly tasks: readonly TaskScheduler.TaskState[]
  readonly evidence: readonly TaskHistory.Evidence[]
  readonly verification?: TaskVerification.Report
}

/** A stable identity for one failure: same plan, task and error text means the same issue. */
export function signature(planID: TaskPlan.ID, taskID: TaskPlan.TaskID | undefined, error: string) {
  return `${planID}:${taskID ?? "plan"}:${hash(normalize(error))}`
}

export function detect(input: Input): Investigation.Report {
  const seen = new Map<string, Investigation.Entry>()
  let duplicates = 0

  for (const state of input.tasks) {
    if (!actionable(state)) continue
    const taskID = state.task.id
    const failure = failureOf(state)
    if (failure === undefined) continue
    const id = signature(input.plan.id, taskID, failure.error)
    if (seen.has(id)) {
      duplicates += 1
      continue
    }
    seen.set(id, investigate(input, state, id, failure.error, failure.command))
  }

  for (const check of input.verification?.checks ?? []) {
    if (check.status !== "failed" || check.taskID === undefined) continue
    const state = input.tasks.find((entry) => entry.task.id === check.taskID)
    if (state !== undefined && dismissed(state)) continue
    const error = check.error ?? `${check.method} failed: ${check.expected}${check.actual === undefined ? "" : ` — ${check.actual}`}`
    const id = signature(input.plan.id, check.taskID, error)
    if (seen.has(id)) {
      duplicates += 1
      continue
    }
    const found = state ?? input.plan.tasks.find((entry) => entry.id === check.taskID)
    if (found === undefined) continue
    const task = "task" in found ? found.task : found
    seen.set(id, investigate(input, { task, status: state?.status ?? "completed" }, id, error, undefined))
  }

  const investigations = [...seen.values()]
  const withRelated = investigations.map((entry) => ({
    ...entry,
    related: investigations
      .filter((other) => other.id !== entry.id && other.category === entry.category)
      .map((other) => other.id)
      .slice(0, 5),
  }))

  return {
    planID: input.plan.id,
    investigations: withRelated,
    detected: investigations.length,
    duplicates,
  }
}

/** The one investigation whose proposed correction may be retried. */
export type Remediation = Investigation.Entry & {
  readonly taskID: TaskPlan.TaskID
  readonly proposal: Investigation.Proposal
}

/**
 * Selects an investigation that has an actionable proposal. A blocked, unknown or already-open
 * failure has no approved correction, so it can never be retried through this path.
 */
export function remediationTarget(report: Investigation.Report, investigationID: string): Remediation | undefined {
  const investigation = report.investigations.find((entry) => entry.id === investigationID)
  if (investigation === undefined || investigation.status !== "fix_proposed") return undefined
  if (investigation.taskID === undefined || investigation.proposal === undefined) return undefined
  return { ...investigation, taskID: investigation.taskID, proposal: investigation.proposal }
}

/** The bounded instruction a retried task receives after a person approved its correction. */
export function remediationInstruction(investigation: Remediation) {
  const proposal = investigation.proposal
  return [
    "An error investigation approved this bounded correction.",
    `Failure category: ${investigation.category}`,
    `Change: ${TaskResult.truncate(TaskResult.redact(proposal.change), 1_000)}`,
    `Expected: ${TaskResult.truncate(TaskResult.redact(proposal.expected), 1_000)}`,
    ...(proposal.files.length === 0
      ? []
      : [`Files: ${proposal.files.slice(0, 10).map(TaskResult.redact).join(", ")}`]),
    "Apply only this correction. Do not make unrelated changes, push, merge, deploy, delete files, or change external systems.",
    "Run the affected checks and report the commands, results, and files changed as evidence.",
  ].join("\n")
}

export function render(investigation: Investigation.Entry): string {
  const lines = [
    `## Autonomous Error Investigation — ${investigation.title}`,
    "",
    `Category: ${investigation.category}`,
    `Status: ${investigation.status}`,
    "",
    `Observed: ${TaskResult.redact(investigation.snapshot.error)}`,
    ...(investigation.snapshot.command === undefined ? [] : ["", `Command: ${investigation.snapshot.command}`]),
    "",
    "Hypotheses:",
    ...investigation.hypotheses.map(
      (hypothesis) => `- [${hypothesis.confidence}] ${hypothesis.cause}${hypothesis.supporting.length === 0 ? "" : ` (evidence: ${hypothesis.supporting.join("; ")})`}`,
    ),
    "",
    `Reproduction: ${investigation.reproduction.status}${investigation.reproduction.reason === undefined ? "" : ` — ${investigation.reproduction.reason}`}`,
  ]
  if (investigation.proposal !== undefined) {
    lines.push(
      "",
      "Proposed fix:",
      `- ${investigation.proposal.change}`,
      ...(investigation.proposal.files.length === 0 ? [] : [`- Files: ${investigation.proposal.files.join(", ")}`]),
      `- Verify: ${investigation.proposal.verification.join("; ")}`,
    )
  }
  if (investigation.corrections.length > 0)
    lines.push("", ...investigation.corrections.map((correction) => `Correction (${correction.status}): ${correction.action}`))
  return lines.join("\n")
}

function investigate(
  input: Input,
  state: Pick<TaskScheduler.TaskState, "task" | "status"> & Partial<Pick<TaskScheduler.TaskState, "attempts" | "error" | "result">>,
  id: string,
  error: string,
  command: string | undefined,
): Investigation.Entry {
  const task = state.task
  const own = input.evidence.filter((item) => item.taskID === task.id)
  const files = [
    ...new Set(
      [...own.flatMap((item) => (item.type === "file_changed" || item.type === "file_created" ? [item.reference] : [])), ...(state.result?.changedFiles ?? [])].slice(0, 20),
    ),
  ]
  const recordedCommand = command ?? own.find((item) => item.type === "command")?.reference
  const category = classify(error, recordedCommand)
  const denied = permissionDenied.test(error) || category === "auth"
  const checks = (input.verification?.checks ?? []).flatMap((check) =>
    check.taskID === task.id
      ? [{ method: check.method, status: check.status, expected: check.expected, ...(check.actual === undefined ? {} : { actual: check.actual }) }]
      : [],
  )
  const hypotheses = hypothesesOf(category, error, files, own, recordedCommand)
  const proposal = proposalOf(category, files, recordedCommand, denied)
  const at = Date.now()

  return {
    id,
    planID: input.plan.id,
    taskID: task.id,
    ...(state.attempts === undefined ? {} : { attempt: state.attempts }),
    signature: id,
    category,
    status: denied ? "blocked" : proposal === undefined ? "open" : "fix_proposed",
    title: task.description,
    snapshot: {
      sessionID: input.sessionID,
      ...(input.projectID === undefined ? {} : { projectID: input.projectID }),
      taskID: task.id,
      ...(state.attempts === undefined ? {} : { attempt: state.attempts }),
      category,
      error: TaskResult.truncate(TaskResult.redact(error), 2_000),
      ...(stackOf(error) === undefined ? {} : { stack: TaskResult.truncate(TaskResult.redact(stackOf(error)!), 4_000) }),
      ...(recordedCommand === undefined ? {} : { command: TaskResult.truncate(TaskResult.redact(recordedCommand), 500) }),
      ...(state.result?.agent === undefined ? {} : { agent: state.result.agent }),
      changedFiles: files,
      checks,
    },
    hypotheses,
    reproduction: denied
      ? { status: "blocked", reason: "The failure was a permission denial; reproduction is not authorized." }
      : recordedCommand === undefined
        ? { status: "blocked", reason: "No safe command was recorded for this failure." }
        : {
            status: "not_run",
            command: TaskResult.truncate(TaskResult.redact(recordedCommand), 500),
            reason: "Reproduction runs only through the existing sandbox and needs authorization.",
          },
    ...(proposal === undefined ? {} : { proposal }),
    corrections:
      denied || proposal === undefined
        ? []
        : [
            {
              attempt: 1,
              action: proposal.change,
              status: "requested",
              detail: "Awaiting approval; one correction cycle is allowed per failure.",
            },
          ],
    related: [],
    createdAt: at,
  }
}

const permissionDenied = /\b(permission denied|EACCES|EPERM|unauthorized|forbidden|401|403)\b/i

function actionable(state: TaskScheduler.TaskState) {
  // A person cancelling, or a process stopping, is not a defect to investigate.
  return state.status === "failed"
}

function dismissed(state: TaskScheduler.TaskState) {
  return state.status === "cancelled" || state.status === "interrupted" || state.status === "skipped"
}

function failureOf(state: TaskScheduler.TaskState) {
  if (state.status !== "failed") return undefined
  const error = state.error ?? state.result?.error ?? "The task failed without recording an error message."
  return { error, command: state.result?.evidence.find((item) => item.kind === "command")?.reference }
}

function classify(error: string, command: string | undefined): Investigation.Category {
  const text = `${error}\n${command ?? ""}`
  for (const [category, pattern] of rules) if (pattern.test(text)) return category
  return "unknown"
}

const rules: readonly (readonly [Investigation.Category, RegExp])[] = [
  ["auth", /\b(permission denied|EACCES|EPERM|unauthorized|forbidden|401|403)\b/i],
  ["compilation", /error TS\d+|tsc\b|compile error|cannot find name|syntax error|type error/i],
  ["test_assertion", /\b(assert|expected .* (?:to be|received)|toEqual|toBe|jest|vitest|junit|bun test|test failed)\b/i],
  ["dependency", /cannot find module|module not found|ERESOLVE|peer dep|npm ERR!|lockfile/i],
  ["configuration", /\b(config|configuration|environment variable|missing env|\.env)\b/i],
  ["network", /ECONN|ENOTFOUND|EAI_AGAIN|socket hang up|fetch failed|network error/i],
  ["database", /\b(sqlite|postgres|mysql|database|SQLSTATE|deadlock|constraint)\b/i],
  ["resource", /ENOMEM|out of memory|heap limit|disk full|ENOSPC|too many open files/i],
  ["timeout", /timed out|timeout|ETIMEDOUT|deadline exceeded/i],
  ["filesystem", /ENOENT|EISDIR|no such file|not a directory/i],
  ["git", /merge conflict|fatal: |git push|git commit|detached HEAD/i],
  ["tool", /\btool\b.*\bfailed\b|MCP|plugin host/i],
  ["environment", /\bcommand not found\b|unknown command|not installed/i],
  ["runtime", /TypeError|ReferenceError|RangeError|Exception|panic|segmentation fault|stack trace/i],
]

function hypothesesOf(
  category: Investigation.Category,
  error: string,
  files: readonly string[],
  evidence: readonly TaskHistory.Evidence[],
  command: string | undefined,
): readonly Investigation.Hypothesis[] {
  const confidence: Investigation.Confidence =
    category === "unknown" ? "low" : files.length > 0 && stackOf(error) !== undefined ? "high" : files.length > 0 || command !== undefined ? "medium" : "low"
  const supporting = [
    `The failure text names a ${category.replace("_", " ")} failure.`,
    ...(command === undefined ? [] : [`The recorded command was ${command}.`]),
    ...files.slice(0, 3).map((file) => `The task recorded a change to ${file}.`),
    ...evidence
      .filter((item) => item.status === "failed")
      .slice(0, 3)
      .map((item) => `A recorded check failed: ${item.reference}.`),
  ]
  const primary: Investigation.Hypothesis = {
    id: "hypothesis-1",
    cause: causes[category],
    confidence,
    supporting,
    contradictory: ["No reproduction has run, so this is a hypothesis, not a confirmed cause."],
    checks: [
      ...(command === undefined ? [] : [`Re-run ${command} in the task's workspace.`]),
      ...(files.length === 0 ? [] : [`Inspect ${files[0]} and the change that touched it.`]),
      "Compare the failure with earlier failures that share its signature.",
    ],
  }
  if (files.length === 0) return [primary]
  return [
    primary,
    {
      id: "hypothesis-2",
      cause: `A recent change to ${files[0]} introduced the regression.`,
      confidence: "medium",
      supporting: files.slice(0, 5).map((file) => `The task changed ${file}.`),
      contradictory: ["The changed file may be unrelated to the failing check."],
      checks: ["Run the affected tests against the change before and after reverting it."],
    },
  ]
}

const causes: Readonly<Record<Investigation.Category, string>> = {
  compilation: "The change does not compile against the current types.",
  test_assertion: "The behavior the failing test asserts changed, or was never implemented.",
  dependency: "A dependency is missing or incompatible with the installed tree.",
  configuration: "The configuration the command needs is missing or wrong.",
  runtime: "The application raised an exception while running.",
  network: "A network dependency was unreachable during the run.",
  auth: "The operation was denied by authentication, authorization or filesystem permissions.",
  database: "A database operation failed, for example on a constraint or connection.",
  resource: "The run exhausted an available resource such as memory or disk.",
  timeout: "The task exceeded its time budget before it finished.",
  filesystem: "A required path was missing or inaccessible.",
  git: "The git step failed, for example on a conflict or missing upstream.",
  tool: "A tool integration failed while running its command.",
  environment: "The environment does not provide what the command expects.",
  unknown: "The failure cannot be classified from the recorded evidence alone.",
}

function proposalOf(
  category: Investigation.Category,
  files: readonly string[],
  command: string | undefined,
  denied: boolean,
): Investigation.Proposal | undefined {
  if (denied || category === "unknown") return undefined
  if (files.length === 0 && command === undefined) return undefined
  return {
    files: files.slice(0, 10),
    change: `Correct the ${category.replace("_", " ")} failure in ${files[0] ?? "the failing path"} with the smallest change that makes the recorded check pass.`,
    expected: "The failed check and the targeted regression tests pass.",
    risks: [
      "The cause is a hypothesis until the reproduction confirms it.",
      "The correction may affect behavior outside the failing check.",
    ],
    verification: [
      ...(command === undefined ? [] : [`Re-run ${command}.`]),
      "Run the tests that cover the changed files.",
      "Re-run the verification report for the plan.",
    ],
    permissions: ["read", "edit"],
  }
}

function stackOf(error: string) {
  const lines = error.split("\n").filter((line) => /^\s+at\s/.test(line))
  return lines.length === 0 ? undefined : lines.slice(0, 20).join("\n")
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/\b[0-9a-f]{7,40}\b/g, "")
    .replace(/\s+/g, " ")
    .trim()

/** FNV-1a, so a signature is stable across processes and does not depend on object hashing. */
function hash(text: string) {
  let value = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 0x01000193) >>> 0
  }
  return value.toString(16).padStart(8, "0")
}
