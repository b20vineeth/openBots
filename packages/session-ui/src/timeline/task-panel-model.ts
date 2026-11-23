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
  /** Lower runs first among tasks that become ready together. */
  readonly priority: number
  readonly controls: readonly Control[]
}

/** One applied revision, as the history list reads it. */
export type RevisionView = {
  readonly revision: number
  readonly actor: string
  readonly reason?: string
  readonly timeCreated: number
}

export type PlanView = {
  readonly id: string
  readonly request: string
  readonly status: "pending" | "completed" | "cancelled" | "failed"
  readonly paused: boolean
  readonly createdAt: number
  readonly tasks: readonly TaskView[]
  /** The latest applied revision; an edit names the revision it was written against. */
  readonly revision: number
  /** Applied revisions, newest first. */
  readonly revisions: readonly RevisionView[]
}

/** One attempt the server kept, as the panel shows it. */
export type AttemptView = {
  readonly taskID: string
  readonly attempt: number
  readonly agent: string
  readonly status: Status
  readonly startedAt?: number
  readonly completedAt?: number
  readonly error?: string
  readonly verification: string
}

/** One durable line of the plan timeline. */
export type TimelineView = {
  readonly id: number
  readonly kind: string
  readonly at: number
  readonly initiator: string
  readonly taskID?: string
  readonly detail?: string
}

/** One evidence pointer an attempt recorded. */
export type HistoryEvidenceView = {
  readonly taskID: string
  readonly type: string
  readonly status: string
  readonly source: string
  readonly reference: string
  readonly attempt?: number
  readonly timeCreated: number
}

/** The derived verification state of one task, never an execution status. */
export type VerificationView = {
  readonly taskID: string
  readonly status: string
  readonly detail?: string
  readonly evidence: number
}

/** One git step, as far as evidence proves it. */
export type GitStepView = { readonly name: string; readonly state: string; readonly detail?: string }

/** The evidence-based decision for a plan. */
export type CompletionView = {
  readonly decision: string
  readonly reasons: readonly string[]
  readonly tasks: {
    readonly total: number
    readonly completed: number
    readonly failed: number
    readonly blocked: number
    readonly cancelled: number
    readonly pending: number
  }
  readonly verification: { readonly passed: number; readonly failed: number; readonly not_run: number }
  readonly changes: { readonly modified: number; readonly created: number }
  readonly git: readonly GitStepView[]
}

/** One requirement the request or the accepted plan asks for. */
export type VerificationRequirementView = {
  readonly id: string
  readonly text: string
  readonly source: string
  readonly taskID?: string
  readonly mandatory: boolean
}

/** One check the verification engine answered from recorded evidence. */
export type VerificationCheckView = {
  readonly id: string
  readonly method: string
  readonly requirementID?: string
  readonly taskID?: string
  readonly expected: string
  readonly actual?: string
  readonly status: string
  readonly evidence?: string
  readonly mandatory: boolean
  readonly error?: string
}

export type VerificationFindingView = {
  readonly severity: string
  readonly requirementID?: string
  readonly taskID?: string
  readonly message: string
  readonly evidence?: string
}

export type VerificationCorrectionView = {
  readonly attempt: number
  readonly requirementID?: string
  readonly taskID?: string
  readonly action: string
  readonly status: string
  readonly detail?: string
}

/** The verification report the server derived for one plan. */
export type VerificationReportView = {
  readonly requirements: readonly VerificationRequirementView[]
  readonly checks: readonly VerificationCheckView[]
  readonly findings: readonly VerificationFindingView[]
  readonly corrections: readonly VerificationCorrectionView[]
  readonly coverage: { readonly total: number; readonly verified: number; readonly failed: number; readonly not_run: number }
  readonly decision: string
  readonly reasons: readonly string[]
  readonly reviewer?: string
  readonly reviewedAt: number
}

/** One durable checkpoint a restart can start from. */
export type ReplayCheckpointView = {
  readonly id: string
  readonly taskID?: string
  readonly attempt?: number
  readonly kind: string
  readonly status: string
  readonly at: number
  readonly external: readonly string[]
}

/** What a restart from one checkpoint would preserve, re-run and require approval for. */
export type ReplayPreviewView = {
  readonly checkpointID: string
  readonly eligibility: string
  readonly reason: string
  readonly completedTasks: number
  readonly rerunTasks: number
  readonly externalActions: number
  readonly mismatch: readonly string[]
}

export type ReplaySnapshotView = {
  readonly planID: string
  readonly checkpoints: readonly ReplayCheckpointView[]
  readonly previews: readonly ReplayPreviewView[]
  readonly current?: { readonly digest: string }
  readonly schemaVersion: number
  readonly executionID: string
  readonly lineage: readonly ReplayLineageView[]
  readonly events: readonly ReplayEventView[]
  readonly window: ReplayWindowView
  readonly integrity: ReplayIntegrityView
  readonly comparison?: ReplayComparisonView
}

/** One recorded boundary; `recorded: false` means it was reconstructed from other rows. */
export type ReplayEventView = {
  readonly id: string
  readonly executionID: string
  readonly taskID?: string
  readonly parentTaskID?: string
  readonly agentID?: string
  readonly attempt?: number
  readonly type: string
  readonly sequence: number
  readonly at: number
  readonly status: string
  readonly tool?: string
  readonly inputRef?: string
  readonly outputRef?: string
  readonly duration?: number
  readonly error?: string
  readonly checkpointID?: string
  readonly evidence: readonly string[]
  readonly correlationID: string
  readonly messageID?: string
  readonly recorded: boolean
}

export type ReplayLineageView = {
  readonly executionID: string
  readonly attempt: number
  readonly parentExecutionID?: string
  readonly checkpointID?: string
  readonly createdAt: number
  readonly status: string
}

export type ReplayWindowView = {
  readonly start: number
  readonly end: number
  readonly total: number
  readonly hasPrevious: boolean
  readonly hasNext: boolean
  readonly selected?: number
}

export type ReplayIntegrityView = {
  readonly schemaVersion: number
  readonly duplicateEvents: readonly string[]
  readonly outOfOrder: boolean
  readonly corrupt: boolean
  readonly issues: readonly string[]
}

export type ReplayComparisonView = {
  readonly planID: string
  readonly left: string
  readonly right: string
  readonly rows: readonly { readonly metric: string; readonly left: string; readonly right: string }[]
}

/** The event the window centres on, or the last event of a window with no selection. */
export function selectedReplayEvent(snapshot: ReplaySnapshotView): ReplayEventView | undefined {
  const selected = snapshot.window.selected
  return (
    snapshot.events.find((event) => event.sequence === selected) ?? snapshot.events.at(-1)
  )
}

/** The event immediately before the selected one inside the fetched window. */
export function previousReplayEvent(snapshot: ReplaySnapshotView): ReplayEventView | undefined {
  const selected = selectedReplayEvent(snapshot)
  if (selected === undefined) return undefined
  return snapshot.events.find((event) => event.sequence === selected.sequence - 1)
}

export function replayEventLabel(type: string): string {
  return type.replaceAll("_", " ")
}

/** A status glyph chosen by outcome, not by colour: the theme supplies the colour. */
export function replayEventGlyph(status: string): string {
  if (status === "completed" || status === "verified" || status === "passed") return "●"
  if (status === "failed" || status === "blocked") return "✕"
  if (status === "running") return "◐"
  return "○"
}

/** The check that answers one requirement; absent means it was never checked. */
export function requirementCheck(
  report: VerificationReportView | undefined,
  requirementID: string,
): VerificationCheckView | undefined {
  return report?.checks.find((check) => check.requirementID === requirementID)
}

/** Global checks, keyed by the method the report names. */
export function checkStatus(report: VerificationReportView | undefined, method: string): string {
  return report?.checks.find((check) => check.method === method)?.status ?? "not_run"
}

/** One hypothesis of an investigation, with the evidence the engine actually found. */
export type InvestigationHypothesisView = {
  readonly cause: string
  readonly confidence: string
  readonly supporting: readonly string[]
  readonly contradictory: readonly string[]
  readonly checks: readonly string[]
}

export type InvestigationProposalView = {
  readonly files: readonly string[]
  readonly change: string
  readonly expected: string
  readonly risks: readonly string[]
  readonly verification: readonly string[]
  readonly permissions: readonly string[]
}

/** One read-only investigation derived from a failed task or check. */
export type InvestigationView = {
  readonly id: string
  readonly taskID?: string
  readonly attempt?: number
  readonly signature: string
  readonly category: string
  readonly status: string
  readonly title: string
  readonly snapshot: {
    readonly error: string
    readonly stack?: string
    readonly command?: string
    /** The generated client preserves JSON's special numeric strings, so both are accepted. */
    readonly exitCode?: number | string
    readonly tool?: string
    readonly agent?: string
    readonly revision?: string
    readonly changedFiles: readonly string[]
  }
  readonly hypotheses: readonly InvestigationHypothesisView[]
  readonly reproduction: { readonly status: string; readonly command?: string; readonly reason?: string; readonly result?: string }
  readonly proposal?: InvestigationProposalView
  readonly corrections: readonly { readonly attempt: number; readonly action: string; readonly status: string; readonly detail?: string }[]
  readonly related: readonly string[]
  readonly createdAt: number
}

/** How many investigations are still open, for a compact header. */
export function openInvestigations(investigations: readonly InvestigationView[] | undefined): number {
  return (investigations ?? []).filter((entry) => entry.status === "open" || entry.status === "fix_proposed").length
}

/** Whether a person can approve this investigation's one proposed correction. */
export function remediationAvailable(investigation: InvestigationView): boolean {
  return (
    investigation.status === "fix_proposed" &&
    investigation.taskID !== undefined &&
    investigation.proposal !== undefined
  )
}

/** Everything the server kept about a plan's execution, as the panel reads it. */
export type PlanHistory = {
  readonly attempts: readonly AttemptView[]
  readonly timeline: readonly TimelineView[]
  readonly evidence: readonly HistoryEvidenceView[]
  readonly verification: readonly VerificationView[]
  readonly completion: CompletionView
}

export function verificationOf(history: PlanHistory | undefined, taskID: string): VerificationView | undefined {
  return history?.verification.find((entry) => entry.taskID === taskID)
}

export function attemptsOf(history: PlanHistory | undefined, taskID: string): readonly AttemptView[] {
  return (history?.attempts ?? []).filter((attempt) => attempt.taskID === taskID)
}

export function evidenceOf(history: PlanHistory | undefined, taskID: string): readonly HistoryEvidenceView[] {
  return (history?.evidence ?? []).filter((item) => item.taskID === taskID)
}

/** A wall-clock time for a timeline line; the date is the reader's own. */
export function formatTime(at: number): string {
  return new Date(at).toLocaleTimeString(undefined, { hour: "2-digit", minute: "2-digit", second: "2-digit" })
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

/**
 * The compact line under a task title: its state, who runs it, and what it waits for.
 *
 * The panel never repeats generic metadata it does not have, so a task without dependencies or
 * retries reads as just its state and agent.
 */
export function taskMeta(task: TaskView): string {
  const parts = [statusLabel(task.status), `agent ${task.agent}`]
  if (task.dependencies.length > 0) parts.push(`after ${task.dependencies.join(", ")}`)
  if (task.attempts > 1) parts.push(`attempt ${task.attempts}`)
  return parts.join(" · ")
}

export type PlanTone = "neutral" | "progress" | "success" | "warning" | "danger"

/** A plan's presentation state, derived from task state rather than from its creation. */
export function planStatus(
  plan: PlanView,
  verification?: VerificationReportView,
): { readonly label: string; readonly tone: PlanTone } {
  if (plan.status === "cancelled") return { label: "Cancelled", tone: "neutral" }
  if (plan.status === "failed") return { label: "Failed", tone: "danger" }
  if (plan.paused) return { label: "Paused", tone: "warning" }
  if (plan.tasks.some((task) => task.status === "running")) return { label: "Running", tone: "progress" }
  if (plan.tasks.some((task) => task.status === "waiting_for_approval"))
    return { label: "Awaiting approval", tone: "warning" }
  if (plan.tasks.some((task) => task.status === "failed")) return { label: "Failed", tone: "danger" }
  if (plan.tasks.some((task) => task.status === "interrupted")) return { label: "Interrupted", tone: "danger" }
  if (plan.tasks.some((task) => task.status === "paused")) return { label: "Paused", tone: "warning" }
  // Creation alone is not success, and neither is every task finishing: the durable verification
  // report decides whether the work was actually verified.
  const settled =
    plan.status === "completed" ||
    (plan.tasks.length > 0 && plan.tasks.every((task) => task.status === "completed" || task.status === "skipped"))
  if (!settled) return { label: "Pending", tone: "neutral" }
  // A report is only available once the server derived it; without one this stays as it was, so the
  // header never flickers to a warning while the report is still loading.
  if (verification === undefined || verification.decision === "verified")
    return { label: "Completed", tone: "success" }
  if (verification.decision === "failed") return { label: "Verification failed", tone: "danger" }
  return { label: "Needs verification", tone: "warning" }
}

/**
 * Whether a plan finished the work it tracks: every task reached a terminal state that needed no
 * further action. A plan with a failure, an interruption or a task still in flight is not settled.
 */
export function planSettled(plan: PlanView): boolean {
  return (
    plan.tasks.length > 0 &&
    plan.tasks.every(
      (task) => task.status === "completed" || task.status === "skipped" || task.status === "cancelled",
    )
  )
}

/**
 * Whether a settled plan folds its checklist away. Finished work collapses unless the reader chose
 * that plan's expansion themselves: an explicit choice outranks the automatic collapse, and a plan
 * that arrives already settled is folded too, so reopening a conversation never resurrects a stack
 * of finished lists. Waiting for a reload to observe `unfinished` first would leave exactly that
 * stack behind, because a reopened plan was never watched finishing.
 */
export function collapsesWhenSettled(plan: PlanView, chosen: readonly string[]): boolean {
  return planSettled(plan) && !chosen.includes(plan.id)
}

/**
 * The plans one turn owns. A plan belongs to the turn that announced it, so a later reply never
 * repeats an earlier checklist; an unfinished plan stays visible wherever the panel is mounted,
 * because live work must not disappear from the conversation.
 */
export function plansForTurn(plans: readonly PlanView[], planIDs: readonly string[]): readonly PlanView[] {
  const owned = new Set(planIDs)

  return plans.filter((plan) => owned.has(plan.id) || !planSettled(plan))
}

/** Controls that must not appear twice in a row's menu, e.g. deny replaces cancel. */
export function visibleControls(task: TaskView): readonly Control[] {
  return task.controls
}

/** A task as the editor builds it; the server fills in what a person does not set. */
export type TaskDraft = {
  readonly id: string
  readonly description: string
  readonly objective: string
  readonly agent: string
  readonly acceptance?: string
  readonly priority: number
  readonly dependencies: readonly string[]
}

/** One plan edit, structurally mirroring the server's revision operations. */
export type Operation =
  | { readonly type: "add"; readonly task: TaskDraft }
  | {
      readonly type: "update"
      readonly taskID: string
      readonly description?: string
      readonly objective?: string
      readonly acceptance?: string
      readonly agent?: string
    }
  | { readonly type: "remove"; readonly taskID: string }
  | { readonly type: "skip"; readonly taskID: string }
  | { readonly type: "priority"; readonly taskID: string; readonly priority: number }
  | { readonly type: "dependencies"; readonly taskID: string; readonly dependencies: readonly string[] }
  | { readonly type: "reorder"; readonly order: readonly string[] }

export type ChangeView = { readonly kind: string; readonly taskID?: string; readonly detail: string }

/** A server-computed proposal: what an edit would do before it is applied. */
export type ProposalView = {
  readonly changes: readonly ChangeView[]
  readonly issues: readonly { readonly message: string }[]
  readonly valid: boolean
  readonly requiresConfirmation: boolean
  readonly affectedRunning: readonly string[]
  readonly unaffected: readonly string[]
  readonly summary: string
  readonly applied: boolean
}

/** Tasks that would break if this one disappeared. */
export function dependentsOf(plan: PlanView, taskID: string): readonly string[] {
  return plan.tasks.filter((task) => task.dependencies.includes(taskID)).map((task) => task.id)
}

/** The unstarted tasks in their current plan order. */
export function pendingOrder(plan: PlanView): readonly string[] {
  return plan.tasks.filter((task) => task.status === "pending" || task.status === "ready").map((task) => task.id)
}

/** A task whose instructions may be edited without stopping work. */
export function editable(status: Status): boolean {
  return status === "pending" || status === "ready" || status === "paused" || status === "failed"
}

/**
 * The edit that would put a plan back the way it was.
 *
 * It is computed from the plan as it was read before the revision, so undo never depends on
 * the client guessing what the server did. Only instructions and graph shape are restored: a
 * status a revision settled, such as a skip, is deliberately left alone.
 */
export function inverse(tasks: readonly TaskView[], operations: readonly Operation[]): readonly Operation[] {
  const byID = new Map(tasks.map((task) => [task.id, task]))
  return operations.flatMap((operation): Operation[] => {
    if (operation.type === "add") return [{ type: "remove", taskID: operation.task.id }]
    const before = byID.get(operation.type === "reorder" ? "" : operation.taskID)
    switch (operation.type) {
      case "remove":
        return before === undefined
          ? []
          : [
              {
                type: "add",
                task: {
                  id: before.id,
                  description: before.description,
                  objective: before.objective,
                  agent: before.agent,
                  ...(before.acceptance === undefined ? {} : { acceptance: before.acceptance }),
                  priority: before.priority,
                  dependencies: before.dependencies,
                },
              },
            ]
      case "update":
        return before === undefined
          ? []
          : [
              {
                type: "update",
                taskID: operation.taskID,
                description: before.description,
                objective: before.objective,
                agent: before.agent,
                ...(before.acceptance === undefined ? {} : { acceptance: before.acceptance }),
              },
            ]
      case "priority":
        return before === undefined ? [] : [{ type: "priority", taskID: operation.taskID, priority: before.priority }]
      case "dependencies":
        return before === undefined
          ? []
          : [{ type: "dependencies", taskID: operation.taskID, dependencies: before.dependencies }]
      case "reorder":
        return [{ type: "reorder", order: pendingOrder({ id: "", request: "", status: "pending", paused: false, revision: 0, createdAt: 0, revisions: [], tasks }) }]
      case "skip":
        return []
    }
  })
}
