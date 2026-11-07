export * as PlanSummary from "./plan-summary.js"

import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskReport } from "@openbots/schema/task-report"
import { Permission } from "../permission.js"
import type { TaskScheduler } from "./task-scheduler.js"

/**
 * Turns a finished plan into one answer a main agent can repeat to a user.
 *
 * Everything here is derived from what the plan actually settled: no model writes the
 * summary, so a task that failed, never ran, or left its work unconfirmed cannot appear as
 * done. Findings are deduplicated but keep every source, opposite findings stay side by
 * side, and verification is reported as what ran rather than what would have been nice.
 */

export interface AgentRule {
  readonly id: Agent.ID
  readonly permissions: Permission.Ruleset
}

export interface Input {
  readonly plan: TaskPlan.Plan
  readonly state: TaskScheduler.PlanState
  /** Registered agents, so a write task's assignment can be checked against its rules. */
  readonly agents?: readonly AgentRule[]
}

/** Words that decide whether two findings about one subject agree or disagree. */
const negative =
  /\b(fail|fails|failed|failing|failure|broken|error|errors|cannot|unable|missing|absent|none|never|not|unsupported|regressed|rejected|denied)\b/i

const stopwords = new Set([
  "the",
  "and",
  "for",
  "with",
  "that",
  "this",
  "from",
  "are",
  "was",
  "were",
  "has",
  "have",
  "had",
  "into",
  "when",
  "then",
  "than",
  "but",
  "its",
  "their",
  "there",
  "which",
  "would",
  "could",
  "should",
  "all",
  "any",
  "some",
  "only",
  "also",
  "been",
  "being",
])

export function aggregate(input: Input): TaskReport.Report {
  const entries = input.plan.tasks.map((task) =>
    entryOf(
      task,
      input.state.tasks.find((state) => state.task.id === task.id),
    ),
  )
  const findings = consolidate(entries)
  const contradictions = contradict(findings)
  const changedFiles = unique(entries.flatMap((entry) => entry.changedFiles)).slice(0, TaskReport.Bounds.changedFiles)
  const verification = verify(entries, input)
  const unresolved = [
    ...entries.flatMap((entry) => unresolvedOf(entry)),
    ...input.state.conflicts.map(
      (conflict) => `${conflict.file}: changed while both ${conflict.task} and ${conflict.other} were running`,
    ),
    ...verification.flatMap((check) =>
      check.state === "failed"
        ? [`Verification ${check.name} failed${check.detail === undefined ? "" : `: ${check.detail}`}`]
        : [],
    ),
    ...contradictions.map(
      (contradiction) => `Conflicting findings from ${contradiction.left.task} and ${contradiction.right.task}`,
    ),
  ]
  const completedAt = input.state.completedAt
  return {
    planID: input.plan.id,
    outcome: outcomeOf(entries, input.state.conflicts),
    entries,
    findings: findings.slice(0, TaskReport.Bounds.findings),
    contradictions,
    changedFiles,
    verification,
    unresolved: unique(unresolved)
      .map((line) => clip(line, TaskReport.Bounds.unresolvedLine))
      .slice(0, TaskReport.Bounds.unresolved),
    startedAt: input.state.startedAt,
    ...(completedAt === undefined ? {} : { completedAt }),
    ...(completedAt === undefined ? {} : { durationMs: Math.max(0, completedAt - input.state.startedAt) }),
  }
}

export function render(report: TaskReport.Report): string {
  const tasks = report.entries
  const completed = tasks.filter((entry) => entry.status === "completed")
  const unfinished = tasks.filter((entry) => entry.status !== "completed")
  const lines = [
    `## ${headline(report)}`,
    "",
    `${count(completed.length, "task")} of ${tasks.length} completed${report.durationMs === undefined ? "" : ` in ${duration(report.durationMs)}`}.`,
    "",
  ]

  if (completed.length > 0) {
    lines.push(
      "### Completed",
      ...completed.map(
        (entry) =>
          `- ${entry.taskID} (${entry.agent})${entry.durationMs === undefined ? "" : ` · ${duration(entry.durationMs)}`}${entry.verified ? "" : " · unverified"}`,
      ),
      "",
    )
  }
  if (unfinished.length > 0) {
    lines.push(
      "### Not completed",
      ...unfinished.map(
        (entry) => `- ${entry.taskID}: ${entry.status}${entry.error === undefined ? "" : ` — ${entry.error}`}`,
      ),
      "",
    )
  }

  const sources = new Map(tasks.map((entry) => [entry.taskID, entry.verified]))
  if (report.findings.length > 0) {
    lines.push(
      "### Findings",
      ...report.findings.map((finding) => {
        const from = finding.sources.join(", ")
        const unconfirmed = finding.sources.some((source) => sources.get(source) === false)
        return `- ${finding.text} — ${from}${unconfirmed ? " (unverified)" : ""}`
      }),
      "",
    )
  }

  if (report.contradictions.length > 0) {
    lines.push(
      "### Contradictions",
      ...report.contradictions.map(
        (contradiction) =>
          `- ${contradiction.left.task}: "${contradiction.left.finding}" vs ${contradiction.right.task}: "${contradiction.right.finding}"`,
      ),
      "",
    )
  }

  if (report.changedFiles.length > 0) {
    const owners = new Map<string, TaskPlan.TaskID[]>()
    for (const entry of tasks) {
      for (const file of entry.changedFiles) owners.set(file, [...(owners.get(file) ?? []), entry.taskID])
    }
    lines.push(
      "### Changes",
      ...report.changedFiles.map((file) => `- ${file} (${(owners.get(file) ?? []).join(", ")})`),
      "",
    )
  }

  lines.push(
    "### Verification",
    ...report.verification.map(
      (check) =>
        `- ${check.name}: ${check.state}${check.task === undefined ? "" : ` (${check.task})`}${check.detail === undefined ? "" : ` — ${check.detail}`}`,
    ),
    "",
  )

  if (report.unresolved.length > 0) {
    lines.push("### Unresolved", ...report.unresolved.map((issue) => `- ${issue}`), "")
  }

  return clip(lines.join("\n").trimEnd(), TaskReport.Bounds.text)
}

function headline(report: TaskReport.Report): string {
  switch (report.outcome) {
    case "completed":
      return "Result: completed"
    case "partial":
      return `Result: partially completed (${report.entries.filter((entry) => entry.status === "completed").length} of ${report.entries.length} tasks)`
    case "failed":
      return "Result: failed"
    case "cancelled":
      return "Result: cancelled"
  }
}

function entryOf(task: TaskPlan.Task, state: TaskScheduler.TaskState | undefined): TaskReport.Entry {
  const result = state?.result
  const findings = result === undefined ? [] : sentences(result.summary).slice(0, TaskReport.Bounds.findingsPerTask)
  const changedFiles = result?.changedFiles ?? []
  const unverified = reasonUnverified(state, changedFiles)
  return {
    taskID: task.id,
    agent: task.agent,
    status: state?.status ?? "pending",
    mutation: TaskPlan.mutation(task),
    ...(state?.startedAt === undefined || state?.completedAt === undefined
      ? {}
      : { durationMs: Math.max(0, state.completedAt - state.startedAt) }),
    findings: findings.map((finding) => clip(finding, TaskReport.Bounds.finding)),
    evidence: (result?.evidence ?? []).slice(0, TaskReport.Bounds.evidencePerTask),
    changedFiles,
    warnings: result?.warnings ?? [],
    ...(state?.error === undefined ? {} : { error: clip(state.error, TaskReport.Bounds.finding) }),
    verified: unverified === undefined,
    ...(unverified === undefined ? {} : { unverified }),
  }
}

/** What a completed task claimed but the report cannot confirm. */
function reasonUnverified(state: TaskScheduler.TaskState | undefined, changedFiles: readonly string[]) {
  if (state === undefined) return "The task never ran."
  if (state.status !== "completed") return undefined
  if ((state.conflicts ?? []).length > 0) return "Another task changed the same files while it ran."
  if (TaskPlan.mutation(state.task) === "write" && changedFiles.length === 0)
    return "It was an implementation task but reported no changed files."
  return undefined
}

function outcomeOf(
  entries: readonly TaskReport.Entry[],
  conflicts: TaskScheduler.PlanState["conflicts"],
): TaskReport.Outcome {
  const completed = entries.filter((entry) => entry.status === "completed").length
  if (completed === entries.length && conflicts.length === 0) return "completed"
  // A run that was stopped is not a run that failed; a shutdown and a cancel read the same.
  if (completed === 0)
    return entries.length > 0 &&
      entries.every((entry) => entry.status === "cancelled" || entry.status === "interrupted")
      ? "cancelled"
      : "failed"
  return "partial"
}

/** One entry per distinct finding, keeping every task that reported it. */
function consolidate(entries: readonly TaskReport.Entry[]): TaskReport.Finding[] {
  const seen = new Map<string, TaskReport.Finding>()
  for (const entry of entries) {
    for (const finding of entry.findings) {
      const key = normalize(finding)
      if (key.length === 0) continue
      const existing = seen.get(key)
      if (existing === undefined) {
        seen.set(key, { text: finding, sources: [entry.taskID] })
        continue
      }
      if (existing.sources.includes(entry.taskID)) continue
      seen.set(key, { ...existing, sources: [...existing.sources, entry.taskID] })
    }
  }
  return [...seen.values()]
}

/** Two tasks that describe the same subject with opposite polarity. */
function contradict(findings: readonly TaskReport.Finding[]): TaskReport.Contradiction[] {
  const found: TaskReport.Contradiction[] = []
  for (const [index, left] of findings.entries()) {
    for (const right of findings.slice(index + 1)) {
      // The same task disagreeing with itself is noise, not a contradiction across agents.
      if (left.sources.some((source) => right.sources.includes(source))) continue
      if (polarity(left.text) === polarity(right.text)) continue
      if (similarity(subject(left.text), subject(right.text)) < 0.5) continue
      found.push({
        left: { task: left.sources[0]!, finding: left.text },
        right: { task: right.sources[0]!, finding: right.text },
      })
      if (found.length >= TaskReport.Bounds.contradictions) return found
    }
  }
  return found
}

function verify(entries: readonly TaskReport.Entry[], input: Input): TaskReport.Check[] {
  // A build-class task is the only task that runs the project's checks, so it is the only
  // evidence that tests were executed at all.
  const ran = entries.flatMap((entry): TaskReport.Check[] => {
    if (entry.mutation !== "build") return []
    return [
      {
        name: "tests",
        state:
          entry.status === "completed"
            ? "verified"
            : entry.status === "skipped" || entry.status === "pending"
              ? "not-run"
              : "failed",
        task: entry.taskID,
        ...(entry.error === undefined ? {} : { detail: entry.error }),
      },
    ]
  })

  const writes = entries.filter((entry) => entry.mutation === "write")
  const integration: TaskReport.Check =
    input.state.conflicts.length > 0
      ? {
          name: "integration",
          state: "failed",
          detail: `${count(input.state.conflicts.length, "overlapping change")} need review`,
        }
      : writes.length === 0
        ? { name: "integration", state: "not-run", detail: "No task changed files." }
        : writes.every((entry) => entry.status === "completed" && entry.changedFiles.length > 0)
          ? {
              name: "integration",
              state: "verified",
              detail: `${count(writes.length, "implementation task")} reported its files`,
            }
          : {
              name: "integration",
              state: "failed",
              detail: "An implementation task did not report the files it changed.",
            }

  // A completed task only counts as verified when its own stated criterion is backed by
  // evidence. A read-only task's summary is its evidence; a task that was supposed to change
  // something and pointed at nothing did not prove it.
  const acceptance = entries.flatMap((entry): TaskReport.Check[] => {
    if (entry.status !== "completed") return []
    const task = input.plan.tasks.find((candidate) => candidate.id === entry.taskID)
    if (task?.acceptance === undefined) return []
    const confirmed = entry.evidence.length > 0 || entry.mutation === "read"
    return [
      {
        name: "acceptance",
        state: confirmed ? "verified" : "failed",
        task: entry.taskID,
        detail: confirmed ? task.acceptance : `No evidence recorded for: ${task.acceptance}`,
      },
    ]
  })

  return [
    // Always stated: an answer that stays silent about tests reads as if they passed.
    ...(ran.length === 0 ? [{ name: "tests", state: "not-run" as const, detail: "No verification task ran." }] : ran),
    integration,
    ...acceptance,
    {
      name: "permissions",
      state: permissionState(writes, input),
      ...(writes.length === 0
        ? { detail: "No task claimed to write files." }
        : input.agents === undefined
          ? { detail: "No agent rules were supplied." }
          : {}),
    },
  ].slice(0, TaskReport.Bounds.checks)
}

/** A write task assigned to an agent that may not edit at all is a permission failure. */
function permissionState(writes: readonly TaskReport.Entry[], input: Input): TaskReport.CheckState {
  if (writes.length === 0) return "not-run"
  if (input.agents === undefined) return "not-run"
  return writes.every((entry) => {
    const agent = input.agents?.find((candidate) => candidate.id === entry.agent)
    if (agent === undefined) return false
    return Permission.evaluate("write", "*", agent.permissions).effect !== "deny"
  })
    ? "verified"
    : "failed"
}

function unresolvedOf(entry: TaskReport.Entry): readonly string[] {
  const lines: string[] = []
  if (entry.status !== "completed") {
    lines.push(`${entry.taskID}: ${entry.status}${entry.error === undefined ? "" : ` — ${entry.error}`}`)
  }
  if (entry.unverified !== undefined && entry.status === "completed") lines.push(`${entry.taskID}: ${entry.unverified}`)
  if (entry.status === "completed" && entry.evidence.length === 0)
    lines.push(`${entry.taskID}: completed without evidence a reader can follow`)
  return lines
}

function sentences(text: string): readonly string[] {
  return text
    .split(/\r?\n+/)
    .flatMap((line) => line.split(/(?<=[.!?;])\s+/))
    .map((line) => line.replace(/^[\s>*\-+•\d.)#]+/, "").trim())
    .filter((line) => line.length > 0)
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()

const tokens = (text: string) =>
  normalize(text)
    .split(" ")
    .filter((token) => token.length > 2 && !stopwords.has(token))

function polarity(text: string): "positive" | "negative" {
  return text.match(negative) === null ? "positive" : "negative"
}

/** The subject of a finding: its words without the ones that decide agreement. */
const subject = (text: string) => new Set(tokens(text).filter((token) => token.match(negative) === null))

function similarity(left: ReadonlySet<string>, right: ReadonlySet<string>) {
  if (left.size === 0 || right.size === 0) return 0
  const shared = [...left].filter((token) => right.has(token)).length
  return shared / new Set([...left, ...right]).size
}

function unique<T>(values: readonly T[]): T[] {
  return [...new Set(values)]
}

const count = (value: number, noun: string) => `${value} ${noun}${value === 1 ? "" : "s"}`

function duration(ms: number) {
  if (ms < 1_000) return `${ms} ms`
  return `${(ms / 1_000).toFixed(1)} s`
}

function clip(text: string, max: number) {
  return text.length <= max ? text : `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…`
}
