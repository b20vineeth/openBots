export * as TaskHistory from "./task-history.js"

import { Schema } from "effect"
import { Agent } from "./agent.js"
import { optional, NonNegativeInt } from "./schema.js"
import { TaskPlan } from "./task-plan.js"

/**
 * A durable record of what a plan actually did.
 *
 * These types are read models over rows the projector already writes from the durable task
 * events: no model authors them, and an unverified claim never becomes evidence.
 */

/**
 * Verification is tracked separately from execution. A task can finish its work and still have
 * unproven or failed verification, and the two states must never be collapsed into "done".
 */
export const VerificationStatus = Schema.Literals([
  "not_required",
  "pending",
  "running",
  "passed",
  "failed",
  "blocked",
  "not_run",
]).annotate({ identifier: "TaskHistory.VerificationStatus" })
export type VerificationStatus = typeof VerificationStatus.Type

export const EvidenceType = Schema.Literals([
  "file_changed",
  "file_created",
  "command",
  "unit_test",
  "integration_test",
  "e2e_test",
  "browser",
  "git_commit",
  "git_push",
  "git_merge",
  "pull_request",
  "ci",
  "api",
  "migration",
  "security",
  "screenshot",
  "subagent",
  "session",
]).annotate({ identifier: "TaskHistory.EvidenceType" })
export type EvidenceType = typeof EvidenceType.Type

/** `recorded` means it was captured; `verified` and `failed` are assigned only by a real check. */
export const EvidenceStatus = Schema.Literals(["recorded", "verified", "failed", "not_run"]).annotate({
  identifier: "TaskHistory.EvidenceStatus",
})
export type EvidenceStatus = typeof EvidenceStatus.Type

export const Evidence = Schema.Struct({
  planID: TaskPlan.ID,
  taskID: TaskPlan.TaskID,
  attempt: optional(NonNegativeInt),
  type: EvidenceType,
  /** The task or check that produced it. */
  source: Schema.String,
  /** A path, command, URL or identifier a reader can follow. */
  reference: Schema.String,
  status: EvidenceStatus,
  timeCreated: NonNegativeInt,
}).annotate({ identifier: "TaskHistory.Evidence" })
export type Evidence = typeof Evidence.Type

export const TimelineKind = Schema.Literals([
  "plan_created",
  "plan_revised",
  "plan_completed",
  "task_created",
  "task_ready",
  "task_started",
  "task_waiting",
  "approval_requested",
  "approval_granted",
  "approval_denied",
  "task_paused",
  "task_resumed",
  "task_retried",
  "task_skipped",
  "task_cancelled",
  "task_failed",
  "task_completed",
  "task_interrupted",
  "control",
]).annotate({ identifier: "TaskHistory.TimelineKind" })
export type TimelineKind = typeof TimelineKind.Type

export const Timeline = Schema.Struct({
  id: NonNegativeInt,
  planID: TaskPlan.ID,
  taskID: optional(TaskPlan.TaskID),
  attempt: optional(NonNegativeInt),
  kind: TimelineKind,
  at: NonNegativeInt,
  /** Who caused it: the scheduler, a person, or the planner. */
  initiator: Schema.String,
  detail: optional(Schema.String),
}).annotate({ identifier: "TaskHistory.Timeline" })
export type Timeline = typeof Timeline.Type

/** One execution attempt. Retrying opens a new attempt; a finished one is never rewritten. */
export const Attempt = Schema.Struct({
  planID: TaskPlan.ID,
  taskID: TaskPlan.TaskID,
  attempt: NonNegativeInt,
  agent: Agent.ID,
  status: TaskPlan.Status,
  startedAt: optional(NonNegativeInt),
  completedAt: optional(NonNegativeInt),
  error: optional(Schema.String),
  verification: VerificationStatus,
}).annotate({ identifier: "TaskHistory.Attempt" })
export type Attempt = typeof Attempt.Type

export const Verification = Schema.Struct({
  planID: TaskPlan.ID,
  taskID: TaskPlan.TaskID,
  status: VerificationStatus,
  /** Why it is in that state, e.g. the criterion that was not met. */
  detail: optional(Schema.String),
  /** How many evidence records the task left. */
  evidence: NonNegativeInt,
}).annotate({ identifier: "TaskHistory.Verification" })
export type Verification = typeof Verification.Type

/** The ten steps a software change goes through, each only as far as it is proven. */
export const GitStepName = Schema.Literals([
  "implementation",
  "tests",
  "commit",
  "push",
  "pull_request",
  "ci",
  "approvals",
  "merge",
  "remote_main",
  "post_merge",
]).annotate({ identifier: "TaskHistory.GitStepName" })
export type GitStepName = typeof GitStepName.Type

export const StepState = Schema.Literals(["pass", "fail", "blocked", "not_run"]).annotate({
  identifier: "TaskHistory.StepState",
})
export type StepState = typeof StepState.Type

export const GitStep = Schema.Struct({
  name: GitStepName,
  state: StepState,
  detail: optional(Schema.String),
}).annotate({ identifier: "TaskHistory.GitStep" })
export type GitStep = typeof GitStep.Type

/** What the evidence supports, never what anyone hoped. */
export const Decision = Schema.Literals(["GO", "PARTIAL", "BLOCKED", "NO-GO", "CANCELLED"]).annotate({
  identifier: "TaskHistory.Decision",
})
export type Decision = typeof Decision.Type

export const Completion = Schema.Struct({
  planID: TaskPlan.ID,
  decision: Decision,
  /** Why the decision is what it is, in the order the evidence was checked. */
  reasons: Schema.Array(Schema.String),
  tasks: Schema.Struct({
    total: NonNegativeInt,
    completed: NonNegativeInt,
    failed: NonNegativeInt,
    blocked: NonNegativeInt,
    cancelled: NonNegativeInt,
    pending: NonNegativeInt,
  }),
  verification: Schema.Struct({
    passed: NonNegativeInt,
    failed: NonNegativeInt,
    not_run: NonNegativeInt,
  }),
  changes: Schema.Struct({ modified: NonNegativeInt, created: NonNegativeInt }),
  git: Schema.Array(GitStep),
}).annotate({ identifier: "TaskHistory.Completion" })
export type Completion = typeof Completion.Type

export const History = Schema.Struct({
  planID: TaskPlan.ID,
  attempts: Schema.Array(Attempt),
  timeline: Schema.Array(Timeline),
  evidence: Schema.Array(Evidence),
  verification: Schema.Array(Verification),
  completion: Completion,
}).annotate({ identifier: "TaskHistory.History" })
export type History = typeof History.Type

export const Format = Schema.Literals(["markdown", "json"]).annotate({ identifier: "TaskHistory.Format" })
export type Format = typeof Format.Type

export const Export = Schema.Struct({
  filename: Schema.String,
  format: Format,
  content: Schema.String,
}).annotate({ identifier: "TaskHistory.Export" })
export type Export = typeof Export.Type

export const ExportRequest = Schema.Struct({
  planID: TaskPlan.ID,
  format: Format,
}).annotate({ identifier: "TaskHistory.ExportRequest" })
export type ExportRequest = typeof ExportRequest.Type
