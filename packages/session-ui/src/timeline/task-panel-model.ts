/**
 * Task status and controls as the panel reads them.
 *
 * These mirror the schema's unions rather than importing them, so this package keeps its
 * existing dependency set; the server and scheduler remain the authority on what each value
 * means and which controls a status accepts.
 */
export type Status =
  | "pending"
  | "ready"
  | "waiting"
  | "waiting_for_approval"
  | "running"
  | "paused"
  | "completed"
  | "failed"
  | "cancelled"
  | "skipped"
  | "interrupted"

export type Control = "pause" | "resume" | "retry" | "cancel" | "skip" | "approve" | "deny"

/** One pointer a completed task recorded as proof of its work. */
export type EvidenceView = {
  readonly kind: string
  readonly reference: string
  readonly note?: string
}

export type TaskView = {
  readonly id: string
  readonly description: string
  readonly objective: string
  readonly agent: string
  readonly access: string
  readonly status: Status
  readonly dependencies: readonly string[]
  readonly attempts: number
  readonly reason?: string
  readonly error?: string
  readonly startedAt?: number
  readonly completedAt?: number
  readonly summary?: string
  /** What the plan said would make this task verifiably done. */
  readonly acceptance?: string
  readonly evidence?: readonly EvidenceView[]
  readonly controls: readonly Control[]
}

export type PlanView = {
  readonly id: string
  readonly request: string
  readonly status: "pending" | "completed" | "cancelled" | "failed"
  readonly paused: boolean
  readonly createdAt: number
  readonly tasks: readonly TaskView[]
}

/** How far a plan has come, for the header counter and the progress bar. */
export function progress(plan: PlanView) {
  const completed = plan.tasks.filter((task) => task.status === "completed").length
  const total = plan.tasks.length
  return {
    completed,
    total,
    ratio: total === 0 ? 0 : completed / total,
    label: `${completed}/${total}`,
  }
}

/** A glyph that reads at a glance; the words beside it carry the meaning for screen readers. */
export function statusGlyph(status: Status): string {
  switch (status) {
    case "completed":
      return "✓"
    case "running":
      return "●"
    case "failed":
      return "✕"
    case "interrupted":
      return "!"
    case "paused":
      return "‖"
    case "waiting_for_approval":
      return "?"
    case "cancelled":
    case "skipped":
      return "–"
    default:
      return "○"
  }
}

const labels: Readonly<Record<Status, string>> = {
  pending: "Pending",
  ready: "Ready",
  waiting: "Waiting",
  waiting_for_approval: "Waiting for approval",
  running: "Running",
  paused: "Paused",
  completed: "Completed",
  failed: "Failed",
  cancelled: "Cancelled",
  skipped: "Skipped",
  interrupted: "Interrupted",
}

export function statusLabel(status: Status): string {
  return labels[status]
}

const actions: Readonly<Record<Control, string>> = {
  pause: "Pause",
  resume: "Resume",
  retry: "Retry",
  cancel: "Cancel",
  skip: "Skip",
  approve: "Approve",
  deny: "Deny",
}

export function actionLabel(action: Control): string {
  return actions[action]
}

/** Whether this state needs a person: a failure, an interruption, or an approval request. */
export function needsAttention(status: Status): boolean {
  return status === "failed" || status === "interrupted" || status === "waiting_for_approval"
}

/** A short, monotonic duration; a running task is measured against `now`. */
export function duration(startedAt: number | undefined, completedAt: number | undefined, now: number): string | undefined {
  if (startedAt === undefined) return undefined
  const end = completedAt ?? now
  const seconds = Math.max(0, Math.round((end - startedAt) / 1000))
  if (seconds < 60) return `${seconds}s`
  const minutes = Math.floor(seconds / 60)
  const rest = seconds % 60
  return rest === 0 ? `${minutes}m` : `${minutes}m ${rest}s`
}

/** The dependency and assignment line under a task, without inventing missing information. */
export function meta(task: TaskView): string {
  const parts = [`agent ${task.agent}`, task.access]
  if (task.dependencies.length > 0) parts.push(`after ${task.dependencies.join(", ")}`)
  if (task.attempts > 1) parts.push(`attempt ${task.attempts}`)
  return parts.join(" · ")
}

/** Controls that must not appear twice in a row's menu, e.g. deny replaces cancel. */
export function visibleControls(task: TaskView): readonly Control[] {
  return task.controls
}
