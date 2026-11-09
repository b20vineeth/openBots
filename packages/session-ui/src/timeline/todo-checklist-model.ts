/**
 * The To-Do Checklist as the conversation reads it: one compact row per persisted task.
 *
 * Everything here is derived from the plan the server stored and the events it recorded. No row is
 * invented from model prose, no timestamp is shown for work that never started, and the overall
 * badge stays verification-aware because finishing every task is not the same as being verified.
 */
import { dependentsOf, planStatus, progress, statusLabel, verificationOf } from "./task-panel-model"
import type { PlanHistory, PlanView, Status, TaskView, VerificationReportView } from "./task-panel-model"

export type ChecklistTone = "neutral" | "progress" | "success" | "warning" | "danger"

/**
 * A display group for one task. It groups the backend statuses by what a reader needs to know and
 * never collapses a failure into a warning or an interruption into a failure.
 */
export type ChecklistState =
  | "pending"
  | "ready"
  | "waiting"
  | "paused"
  | "running"
  | "completed"
  | "failed"
  | "interrupted"
  | "cancelled"

const states: Readonly<Record<Status, ChecklistState>> = {
  pending: "pending",
  ready: "ready",
  waiting: "waiting",
  waiting_for_approval: "waiting",
  paused: "paused",
  running: "running",
  completed: "completed",
  failed: "failed",
  interrupted: "interrupted",
  cancelled: "cancelled",
  skipped: "cancelled",
}

export function checklistState(status: Status): ChecklistState {
  return states[status]
}

const tones: Readonly<Record<ChecklistState, ChecklistTone>> = {
  pending: "neutral",
  ready: "neutral",
  waiting: "warning",
  paused: "warning",
  running: "progress",
  completed: "success",
  failed: "danger",
  interrupted: "danger",
  cancelled: "neutral",
}

export function checklistTone(status: Status): ChecklistTone {
  return tones[checklistState(status)]
}

/** A shape that stays readable without colour; the label beside it carries the meaning. */
export function checklistGlyph(status: Status): string {
  switch (status) {
    case "completed":
      return "✓"
    case "running":
      return "▶"
    case "failed":
      return "✕"
    case "interrupted":
      return "!"
    case "paused":
      return "‖"
    case "waiting_for_approval":
      return "!"
    case "cancelled":
    case "skipped":
      return "–"
    default:
      return "○"
  }
}

/**
 * The word shown next to a task. `running` reads as progress a person recognises, and the two
 * holds keep the model's own meaning instead of being flattened into "blocked".
 */
export function checklistLabel(status: Status): string {
  if (status === "running") return "In Progress"
  if (status === "waiting_for_approval") return "Waiting for approval"
  return statusLabel(status)
}

export type ChecklistSummary = {
  readonly completed: number
  readonly total: number
  readonly percent: number
  readonly countLabel: string
  readonly overall: { readonly label: string; readonly tone: ChecklistTone }
  readonly active?: string
}

/** Completion counts, the percentage a reader sees, and the verification-aware headline. */
export function checklistSummary(plan: PlanView, verification?: VerificationReportView): ChecklistSummary {
  const counts = progress(plan)
  return {
    completed: counts.completed,
    total: counts.total,
    // Only completed tasks count; running, failed and cancelled work is never rounded up.
    percent: counts.total === 0 ? 0 : Math.round(counts.ratio * 100),
    countLabel: counts.total === 0 ? "No tasks" : `${counts.completed} of ${counts.total} completed`,
    overall: planStatus(plan, verification),
    ...(plan.tasks.find((task) => task.status === "running") === undefined
      ? {}
      : { active: plan.tasks.find((task) => task.status === "running")!.id }),
  }
}

/** A wall-clock time in the reader's own locale. */
export function formatClock(at: number): string {
  return new Date(at).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })
}

/**
 * The time a row shows, as far as the plan recorded it: a completion time for settled work, the
 * start time of running work, and nothing at all for tasks that have not run.
 */
export function taskTiming(task: TaskView): string | undefined {
  if (task.status === "running")
    return task.startedAt === undefined ? undefined : `Since ${formatClock(task.startedAt)}`
  if (task.completedAt !== undefined) return formatClock(task.completedAt)
  return undefined
}

export type ChecklistActivity = {
  readonly id: number
  readonly at: string
  readonly text: string
}

const speak = (kind: string) => kind.replaceAll("_", " ")

/**
 * What the plan durably recorded for one task, newest last. This is execution history, not a
 * narration of it: a task with no recorded lines shows none.
 */
export function taskActivity(
  history: PlanHistory | undefined,
  taskID: string,
  limit = 4,
): readonly ChecklistActivity[] {
  return (history?.timeline ?? [])
    .filter((line) => line.taskID === taskID)
    .slice(-limit)
    .map((line) => ({
      id: line.id,
      at: formatClock(line.at),
      text: line.detail === undefined ? speak(line.kind) : `${speak(line.kind)} · ${line.detail}`,
    }))
}

/** The single line a running row shows under its title, when the plan recorded one. */
export function currentActivity(history: PlanHistory | undefined, taskID: string): string | undefined {
  return taskActivity(history, taskID, 1).at(-1)?.text
}

export type ChecklistFact = { readonly label: string; readonly value: string }

/** A task as a reader recognises it; the plan's own description, falling back to its identifier. */
function named(plan: PlanView, taskID: string): string {
  return plan.tasks.find((task) => task.id === taskID)?.description ?? taskID
}

/**
 * The detail fields a task actually carries. A field the plan does not have is omitted rather than
 * shown as "unknown", so an expanded row never claims information the server never recorded.
 */
export function taskFacts(task: TaskView, plan: PlanView, history?: PlanHistory): readonly ChecklistFact[] {
  const facts: ChecklistFact[] = []
  if (task.startedAt !== undefined) facts.push({ label: "Started", value: formatClock(task.startedAt) })
  if (task.completedAt !== undefined) facts.push({ label: "Completed", value: formatClock(task.completedAt) })
  if (task.dependencies.length > 0)
    facts.push({ label: "Depends on", value: task.dependencies.map((id) => named(plan, id)).join(", ") })
  const dependents = dependentsOf(plan, task.id)
  if (dependents.length > 0)
    facts.push({ label: "Required by", value: dependents.map((id) => named(plan, id)).join(", ") })
  if (task.attempts > 1) facts.push({ label: "Attempts", value: String(task.attempts) })
  if (task.acceptance !== undefined) facts.push({ label: "Acceptance", value: task.acceptance })
  if (task.summary !== undefined) facts.push({ label: "Result", value: task.summary })
  const verification = verificationOf(history, task.id)
  if (verification !== undefined)
    facts.push({
      label: "Verification",
      value:
        verification.detail === undefined ? verification.status : `${verification.status}: ${verification.detail}`,
    })
  if (task.error !== undefined) facts.push({ label: "Error", value: task.error })
  if (task.reason !== undefined) facts.push({ label: "Reason", value: task.reason })
  return facts
}
