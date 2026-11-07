export * as TaskHistoryReport from "./task-history.js"

import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskHistory } from "@openbots/schema/task-history"
import { TaskResult } from "@openbots/schema/task-result"
import type { TaskScheduler } from "./task-scheduler.js"

/**
 * Turns persisted task records into verification states and a completion decision.
 *
 * Everything here is derived from what the plan actually recorded. A completion claim the
 * evidence does not support is never made: a finished task with no proof stays unverified, and a
 * failed or missing mandatory check decides the outcome before any task count does.
 */

export interface Input {
  readonly plan: TaskPlan.Plan
  readonly state: Pick<TaskScheduler.PlanState, "tasks">
  readonly evidence: readonly TaskHistory.Evidence[]
}

/**
 * Whether one task's own criterion is backed by something a reader can follow.
 *
 * A read-only task's summary counts, because producing a finding is the work. A task that was
 * meant to change something needs a pointer at what it changed; otherwise it is blocked, no
 * matter how confident its answer sounded.
 */
export function verificationOf(
  planID: TaskPlan.ID,
  task: TaskPlan.Task,
  state: TaskScheduler.TaskState | undefined,
  evidence: readonly TaskHistory.Evidence[],
): TaskHistory.Verification {
  // Only the current attempt decides the criterion: a retry that passed must not be failed by the
  // run it replaced, while every earlier attempt stays in the history.
  const own = evidence.filter(
    (item) =>
      item.taskID === task.id &&
      (item.attempt === undefined || state?.attempts === undefined || item.attempt === state.attempts),
  )
  const base = { planID, taskID: task.id, evidence: own.length }
  if (task.acceptance === undefined) return { ...base, status: "not_required" }
  if (state === undefined)
    return { ...base, status: "pending", detail: "The task had not started, so nothing was checked." }
  if (!TaskPlan.Terminal.has(state.status))
    return { ...base, status: state.status === "running" ? "running" : "pending" }
  if (state.status !== "completed")
    return { ...base, status: "not_run", detail: `The task ended ${state.status}, so its criterion was never checked.` }
  if (own.some((item) => item.status === "failed"))
    return { ...base, status: "failed", detail: `A recorded check failed: ${task.acceptance}` }
  if (own.length > 0) return { ...base, status: "passed", detail: task.acceptance }
  if (TaskPlan.mutation(task) === "read" && (state.result?.summary.length ?? 0) > 0)
    return { ...base, status: "passed", detail: task.acceptance }
  return { ...base, status: "blocked", detail: `No evidence recorded for: ${task.acceptance}` }
}

/**
 * The steps of a code change, each only claimed when an evidence record proves it.
 *
 * A local commit is never reported as merged, and an absent CI result is `not_run`, not a pass.
 */
export function gitSteps(input: Input): readonly TaskHistory.GitStep[] {
  const ofType = (types: readonly TaskHistory.EvidenceType[]) =>
    input.evidence.filter((item) => types.includes(item.type))
  const step = (name: TaskHistory.GitStepName, types: readonly TaskHistory.EvidenceType[]): TaskHistory.GitStep => {
    const found = ofType(types)
    if (found.length === 0) return { name, state: "not_run" }
    const failed = found.find((item) => item.status === "failed")
    if (failed !== undefined) return { name, state: "fail", detail: failed.reference }
    const pending = found.find((item) => item.status === "not_run")
    if (pending !== undefined) return { name, state: "blocked", detail: pending.reference }
    return { name, state: "pass", detail: found[0]?.reference }
  }
  const tests = ofType(["unit_test", "integration_test", "e2e_test"])
  const changed = ofType(["file_changed", "file_created", "command"])
  return [
    changed.length > 0 ? { name: "implementation", state: "pass" } : { name: "implementation", state: "not_run" },
    tests.length === 0
      ? { name: "tests", state: "not_run" }
      : tests.some((item) => item.status === "failed")
        ? { name: "tests", state: "fail" }
        : { name: "tests", state: "pass" },
    step("commit", ["git_commit"]),
    step("push", ["git_push"]),
    step("pull_request", ["pull_request"]),
    step("ci", ["ci"]),
    step("approvals", ["security"]),
    step("merge", ["git_merge"]),
    step("remote_main", ["git_push"]),
    step("post_merge", ["integration_test"]),
  ]
}

/**
 * The decision, in the order evidence is checked.
 *
 * Mandatory failures decide before counts: one failed verification is a NO-GO even if every other
 * task passed, and a finished task without proof is BLOCKED rather than an optimistic PARTIAL.
 */
export function completion(input: Input): TaskHistory.Completion {
  const stateOf = (task: TaskPlan.Task) => input.state.tasks.find((entry) => entry.task.id === task.id)
  const statuses = input.plan.tasks.map((task) => stateOf(task)?.status ?? "pending")
  const verification = input.plan.tasks.map((task) => verificationOf(input.plan.id, task, stateOf(task), input.evidence))
  const git = gitSteps(input)
  const completed = statuses.filter((status) => status === "completed").length
  const failed = statuses.filter((status) => status === "failed").length
  const cancelled = statuses.filter((status) => status === "cancelled" || status === "interrupted").length
  const blocked = statuses.filter((status) => status === "skipped").length
  const pending = statuses.filter((status) => !TaskPlan.Terminal.has(status)).length
  const passed = verification.filter((entry) => entry.status === "passed" || entry.status === "not_required").length
  const unverified = verification.filter((entry) => entry.status === "failed" || entry.status === "blocked").length
  const notRun = verification.filter((entry) => entry.status === "not_run" || entry.status === "pending").length
  const modified = new Set(input.evidence.flatMap((item) => (item.type === "file_changed" ? [item.reference] : [])))
  const created = new Set(input.evidence.flatMap((item) => (item.type === "file_created" ? [item.reference] : [])))
  const failedGit = git.filter((step) => step.state === "fail").map((step) => step.name)
  const reasons: string[] = []

  if (failed > 0) reasons.push(`${failed} task${failed === 1 ? "" : "s"} failed.`)
  if (unverified > 0) reasons.push(`${unverified} task${unverified === 1 ? "" : "s"} have no passing verification.`)
  if (blocked > 0) reasons.push(`${blocked} task${blocked === 1 ? "" : "s"} were skipped because a dependency did not complete.`)
  if (notRun > 0) reasons.push(`${notRun} task${notRun === 1 ? "" : "s"} have no verification result.`)
  if (failedGit.length > 0) reasons.push(`Git step failed: ${failedGit.join(", ")}.`)
  if (pending > 0) reasons.push(`${pending} task${pending === 1 ? "" : "s"} had not finished.`)

  const decision: TaskHistory.Decision =
    failed > 0 || unverified > 0 || failedGit.length > 0
      ? "NO-GO"
      : completed === input.plan.tasks.length && input.plan.tasks.length > 0
        ? "GO"
        : completed === 0 && cancelled > 0 && failed === 0
          ? "CANCELLED"
          : blocked > 0 || pending > 0
            ? "BLOCKED"
            : "PARTIAL"

  if (decision === "GO") reasons.push("Every task completed and its stated criterion is backed by evidence.")
  if (decision === "CANCELLED") reasons.push("The plan was cancelled before any task completed.")
  if (decision === "BLOCKED") reasons.push("Work is unfinished or unproven, so the request was not completed.")
  if (decision === "PARTIAL") reasons.push("Some work completed, but the plan did not finish.")

  return {
    planID: input.plan.id,
    decision,
    reasons,
    tasks: { total: input.plan.tasks.length, completed, failed, blocked, cancelled, pending },
    verification: { passed, failed: unverified, not_run: notRun },
    changes: { modified: modified.size, created: created.size },
    git,
  }
}

/** Markdown export: the same facts a reader sees in the panel, in a portable file. */
export function render(
  input: Input,
  attempts: readonly TaskHistory.Attempt[],
  completion: TaskHistory.Completion,
): string {
  const lines = [
    `# Execution report — ${TaskResult.redact(input.plan.request)}`,
    "",
    `Decision: **${completion.decision}**`,
    "",
    ...(completion.reasons.length === 0 ? [] : ["## Why", ...completion.reasons.map((reason) => `- ${reason}`), ""]),
    "## Tasks",
    "",
    ...input.plan.tasks.map((task) => {
      const state = input.state.tasks.find((entry) => entry.task.id === task.id)
      const check = verificationOf(input.plan.id, task, state, input.evidence)
      const criterion = task.acceptance === undefined ? "" : ` (${task.acceptance})`
      return `- ${task.id} — ${state?.status ?? "pending"} · verification: ${check.status}${criterion}`
    }),
    "",
    "## Attempts",
    "",
    ...(attempts.length === 0
      ? ["No attempts recorded.", ""]
      : attempts.map(
          (attempt) =>
            `- ${attempt.taskID} attempt ${attempt.attempt} — ${attempt.status}${attempt.error === undefined ? "" : `: ${TaskResult.redact(attempt.error)}`}`,
        )),
    "",
    "## Evidence",
    "",
    ...(input.evidence.length === 0
      ? ["No evidence recorded."]
      : input.evidence.map(
          (item) => `- ${item.type} (${item.status}): ${TaskResult.redact(item.reference)}`,
        )),
    "",
    "## Git",
    "",
    ...completion.git.map((step) => `- ${step.name}: ${step.state}`),
    "",
  ]
  return lines.join("\n")
}

/** JSON export: the history as data, not as prose. */
export function json(history: TaskHistory.History) {
  return JSON.stringify(history, null, 2)
}
