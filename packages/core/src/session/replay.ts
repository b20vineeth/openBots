export * as ReplayHistory from "./replay.js"

import { createHash } from "node:crypto"
import type { Replay } from "@openbots/schema/replay"

/**
 * Derives execution checkpoints from records the scheduler already persisted, and decides whether a
 * new attempt may start from one.
 *
 * Nothing here writes, runs a tool or touches the workspace: a checkpoint is evidence of a boundary,
 * a preview is a decision, and a restart is metadata for a new attempt that the caller records.
 */
export interface Evidence {
  readonly planID: string
  readonly taskID: string
  readonly attempt?: number
  readonly type: string
  readonly reference: string
  readonly status: string
  readonly timeCreated: number
}

export interface TimelineEntry {
  readonly id: string
  readonly taskID?: string
  readonly attempt?: number
  readonly kind: string
  readonly at: number
  readonly initiator: string
  readonly detail?: string
}

export interface TaskState {
  readonly taskID: string
  readonly status: string
  readonly attempt?: number
  readonly agent?: string
  readonly startedAt?: number
  readonly completedAt?: number
  readonly error?: string
}

/** Only the plan shape replay needs: identity, order and lineage. Task bodies stay in the store. */
export interface Plan {
  readonly id: string
  readonly tasks: readonly string[]
  readonly entries?: readonly { readonly id: string; readonly parent?: string }[]
}

export interface CheckpointInput {
  readonly sessionID: string
  readonly projectID: string
  readonly plan: Plan
  readonly tasks: readonly TaskState[]
  readonly evidence: readonly Evidence[]
  readonly timeline?: readonly TimelineEntry[]
  readonly fingerprint?: Replay.Fingerprint
  readonly approvals?: readonly { taskID?: string; at: number; effect: string }[]
}

/** Evidence that records a mutation outside the conversation or workspace. */
export const EXTERNAL_TYPES: ReadonlySet<string> = new Set([
  "git_push",
  "git_merge",
  "pull_request",
  "api",
  "migration",
  "ci",
])

/** Timeline boundaries that the current task rows cannot derive on their own. */
const TIMELINE_KIND: Readonly<Record<string, Replay.CheckpointKind>> = {
  plan_created: "plan_created",
  task_retried: "task_retried",
  task_resumed: "approval",
  approval_requested: "approval",
  approval_granted: "approval",
  approval_denied: "approval",
  control: "approval",
}

const KIND: Record<string, Replay.CheckpointKind> = {
  running: "task_started",
  completed: "task_completed",
  failed: "task_failed",
  cancelled: "task_stopped",
  skipped: "task_stopped",
  interrupted: "task_stopped",
}

/**
 * Bounded fingerprint: a revision, a branch, dirty paths and a digest of those facts. File contents are
 * never read, and the digest is what a later comparison uses.
 */
export function fingerprint(input: {
  head: string
  branch: string
  dirty: boolean
  paths: readonly string[]
  attempt?: number
  config?: string
  toolVersion?: string
}): Replay.Fingerprint {
  const paths = [...input.paths].sort()
  const digest = createHash("sha256")
    .update(JSON.stringify([input.head, input.branch, input.dirty, paths, input.config ?? "", input.toolVersion ?? ""]))
    .digest("hex")
    .slice(0, 32)
  return {
    head: input.head,
    branch: input.branch,
    dirty: input.dirty,
    paths,
    ...(input.attempt === undefined ? {} : { attempt: input.attempt }),
    ...(input.config === undefined ? {} : { config: input.config }),
    ...(input.toolVersion === undefined ? {} : { toolVersion: input.toolVersion }),
    digest,
  }
}

/**
 * Chronological checkpoints from the plan, task states, evidence and timeline.
 *
 * The same records always produce the same checkpoint IDs, so a restart cannot mint a second identity
 * for a boundary that already happened.
 */
export function checkpoints(input: CheckpointInput): readonly Replay.Checkpoint[] {
  const found: Replay.Checkpoint[] = []
  const sequence = () => found.length
  for (const taskID of input.plan.tasks) {
    const state = input.tasks.find((task) => task.taskID === taskID)
    if (state === undefined) continue
    const own = input.evidence.filter(
      (item) => item.taskID === taskID && (state.attempt === undefined || item.attempt === state.attempt),
    )
    const external = own.filter((item) => EXTERNAL_TYPES.has(item.type)).map((item) => item.reference)
    found.push({
      schemaVersion: 2,
      id: `cp:${input.plan.id}:${taskID}:${state.attempt ?? 0}:${KIND[state.status] ?? "task_stopped"}`,
      sessionID: input.sessionID,
      projectID: input.projectID,
      planID: input.plan.id,
      taskID,
      ...(state.attempt === undefined ? {} : { attempt: state.attempt }),
      sequence: sequence(),
      kind: KIND[state.status] ?? "task_stopped",
      status: state.status,
      ...(state.agent === undefined ? {} : { agent: state.agent }),
      at: state.completedAt ?? state.startedAt ?? 0,
      evidence: own.map((item) => `${item.type}:${item.reference}`),
      toolRefs: own.filter((item) => item.type === "command" || item.type === "session").map((item) => item.reference),
      external,
      ...(input.fingerprint === undefined ? {} : { fingerprint: input.fingerprint }),
    })
  }
  for (const entry of input.timeline ?? []) {
    // Task lifecycle rows are already derived from the task state above; converting them again
    // would duplicate one boundary and mislabel a creation as a retry. Only boundaries the current
    // task rows cannot express stay here: plan creation, retries and person-applied controls.
    const kind = TIMELINE_KIND[entry.kind]
    if (kind === undefined) continue
    found.push({
      schemaVersion: 2,
      id: `cp:${input.plan.id}:${entry.id}`,
      sessionID: input.sessionID,
      projectID: input.projectID,
      planID: input.plan.id,
      ...(entry.taskID === undefined ? {} : { taskID: entry.taskID }),
      ...(entry.attempt === undefined ? {} : { attempt: entry.attempt }),
      sequence: sequence(),
      kind,
      status: entry.kind,
      at: entry.at,
      evidence: [],
      toolRefs: [],
      external: [],
      ...(input.fingerprint === undefined ? {} : { fingerprint: input.fingerprint }),
    })
  }
  return found.toSorted((left, right) => left.at - right.at || left.sequence - right.sequence)
}

const externalReason = (checkpoint: Replay.Checkpoint) =>
  `This checkpoint precedes ${checkpoint.external.length} external action(s) (${checkpoint.external.slice(0, 3).join(", ")}); repeating them needs a new approval.`

/** Eligibility from recorded facts, never from the user's intent to restart. */
export function classify(
  checkpoint: Replay.Checkpoint,
  current?: Replay.Fingerprint,
): { eligibility: Replay.Eligibility; reason: string } {
  if (checkpoint.status === "running")
    return {
      eligibility: "unsupported",
      reason: "The attempt was still running when it stopped, so its internal state cannot be restored.",
    }
  if (checkpoint.status === "cancelled" || checkpoint.status === "interrupted")
    return { eligibility: "blocked", reason: "The task was stopped before reaching a resumable boundary." }
  if (checkpoint.fingerprint !== undefined && current !== undefined && checkpoint.fingerprint.digest !== current.digest)
    return {
      eligibility: "workspace_mismatch",
      reason: `The workspace changed since this checkpoint (${changedPaths(checkpoint.fingerprint, current).join(", ") || "revision or configuration"}).`,
    }
  if (checkpoint.fingerprint === undefined)
    return { eligibility: "external_state_unverified", reason: "No workspace fingerprint was recorded, so a safe restart cannot be proven." }
  if (checkpoint.external.length > 0)
    return { eligibility: "requires_approval", reason: externalReason(checkpoint) }
  if (checkpoint.evidence.some((item) => item.endsWith(":not_run")))
    return { eligibility: "external_state_unverified", reason: "Recorded evidence was not executed, so the previous result is unknown." }
  return { eligibility: "restart_eligible", reason: "The checkpoint has a matching workspace and no recorded external mutation." }
}

export function changedPaths(recorded: Replay.Fingerprint, current: Replay.Fingerprint): readonly string[] {
  const before = new Set(recorded.paths)
  const after = new Set(current.paths)
  return [...new Set([...recorded.paths, ...current.paths])].filter(
    (path) => before.has(path) !== after.has(path),
  )
}

/** What a restart would preserve, re-run and require approval for. */
export function preview(input: {
  checkpoint: Replay.Checkpoint
  plan: Plan
  tasks: readonly TaskState[]
  current?: Replay.Fingerprint
}): Replay.Preview {
  const decision = classify(input.checkpoint, input.current)
  const completed = input.tasks.filter((task) => task.status === "completed").length
  return {
    checkpointID: input.checkpoint.id,
    ...(input.checkpoint.attempt === undefined ? {} : { originalAttempt: input.checkpoint.attempt }),
    eligibility: decision.eligibility,
    reason: decision.reason,
    completedTasks: completed,
    rerunTasks: input.plan.tasks.length - completed,
    externalActions: input.checkpoint.external.length,
    mismatch:
      input.checkpoint.fingerprint === undefined || input.current === undefined
        ? []
        : changedPaths(input.checkpoint.fingerprint, input.current),
  }
}

/**
 * Metadata for a new attempt. The original attempt is never rewritten; this only names the branch the
 * scheduler would record next.
 */
export function nextAttempt(input: {
  planID: string
  taskID: string
  checkpoint: Replay.Checkpoint
  attempts: readonly { taskID: string; attempt: number }[]
}): { planID: string; taskID: string; attempt: number; checkpointID: string; correlationID: string } {
  const prior = input.attempts.filter((item) => item.taskID === input.taskID).map((item) => item.attempt)
  const attempt = (prior.length === 0 ? 0 : Math.max(...prior)) + 1
  return {
    planID: input.planID,
    taskID: input.taskID,
    attempt,
    checkpointID: input.checkpoint.id,
    correlationID: `${input.planID}:${input.taskID}:${attempt}`,
  }
}

/**
 * Whether a selected checkpoint may start a new attempt.
 *
 * Only a checkpoint the engine already classified as eligible can restart, and an external action
 * additionally needs the caller's explicit approval. The scheduler's retry control is the one
 * execution path: this decision never starts work by itself.
 */
export interface RestartIntent {
  readonly ok: boolean
  readonly eligibility: Replay.Eligibility
  readonly reason: string
  readonly taskID?: string
  readonly needsApproval: boolean
}

export function restartIntent(input: {
  preview: Replay.Preview
  checkpoint: Replay.Checkpoint
  approve?: boolean
}): RestartIntent {
  const base = { eligibility: input.preview.eligibility, reason: input.preview.reason }
  if (input.preview.eligibility === "requires_approval" && input.approve !== true)
    return {
      ...base,
      ok: false,
      needsApproval: true,
      ...(input.checkpoint.taskID === undefined ? {} : { taskID: input.checkpoint.taskID }),
    }
  if (input.preview.eligibility !== "restart_eligible" && input.preview.eligibility !== "requires_approval")
    return {
      ...base,
      ok: false,
      needsApproval: false,
      ...(input.checkpoint.taskID === undefined ? {} : { taskID: input.checkpoint.taskID }),
    }
  if (input.checkpoint.taskID === undefined)
    return { ...base, ok: false, needsApproval: false, reason: "The checkpoint does not name a task to restart." }
  if (input.checkpoint.status !== "failed" && input.checkpoint.status !== "interrupted")
    return {
      ...base,
      ok: false,
      needsApproval: false,
      taskID: input.checkpoint.taskID,
      reason: "Only a failed or interrupted attempt can start a new attempt through the scheduler's retry control.",
    }
  return { ...base, ok: true, needsApproval: false, taskID: input.checkpoint.taskID }
}

/** Side-by-side attempt facts. A metric with no evidence is reported as unavailable, never guessed. */
export function compare(input: {
  planID: string
  left: number
  right: number
  attempts: readonly { taskID: string; attempt: number; status: string; error?: string }[]
  tasks: readonly TaskState[]
  evidence: readonly Evidence[]
}): Replay.AttemptComparison {
  const rows: Replay.Comparison[] = []
  const count = (attempt: number, statuses: readonly string[]) =>
    input.attempts.filter((item) => item.attempt === attempt && statuses.includes(item.status)).length
  rows.push({
    metric: "Failed tasks",
    left: String(count(input.left, ["failed"])),
    right: String(count(input.right, ["failed"])),
  })
  rows.push({
    metric: "Completed tasks",
    left: String(count(input.left, ["completed"])),
    right: String(count(input.right, ["completed"])),
  })
  const files = (attempt: number) =>
    input.evidence.filter((item) => item.attempt === attempt && item.type.startsWith("file_")).length
  rows.push({ metric: "Files changed", left: String(files(input.left)), right: String(files(input.right)) })
  const verified = (attempt: number) =>
    input.evidence.filter((item) => item.attempt === attempt && item.status === "verified").length
  rows.push({ metric: "Verified evidence", left: String(verified(input.left)), right: String(verified(input.right)) })
  const errors = (attempt: number) =>
    input.attempts.filter((item) => item.attempt === attempt && item.error !== undefined).map((item) => item.taskID)
  rows.push({
    metric: "Failing tasks",
    left: errors(input.left).join(", ") || "none",
    right: errors(input.right).join(", ") || "none",
  })
  return { planID: input.planID, left: input.left, right: input.right, rows }
}
