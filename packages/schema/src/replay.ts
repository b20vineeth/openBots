export * as Replay from "./replay.js"

import { Schema } from "effect"
import { optional, NonNegativeInt } from "./schema.js"
import { TaskPlan } from "./task-plan.js"

/**
 * Historical execution evidence for replay and time travel.
 *
 * A checkpoint records that a boundary happened; it is not a filesystem snapshot and it is not
 * authorization to execute anything. Restarting always creates a new attempt.
 */
export const CheckpointKind = Schema.Literals([
  "plan_created",
  "task_started",
  "task_completed",
  "task_failed",
  "task_stopped",
  "task_retried",
  "verification",
  "approval",
]).annotate({ identifier: "Replay.CheckpointKind" })
export type CheckpointKind = typeof CheckpointKind.Type

export const Eligibility = Schema.Literals([
  "restart_eligible",
  "requires_approval",
  "workspace_mismatch",
  "external_state_unverified",
  "unsupported",
  "blocked",
]).annotate({ identifier: "Replay.Eligibility" })
export type Eligibility = typeof Eligibility.Type

/** Only stable, bounded facts: revision, branch, dirty paths, and identities, never file contents. */
export const Fingerprint = Schema.Struct({
  head: Schema.String,
  branch: Schema.String,
  dirty: Schema.Boolean,
  paths: Schema.Array(Schema.String),
  attempt: optional(NonNegativeInt),
  config: optional(Schema.String),
  toolVersion: optional(Schema.String),
  digest: Schema.String,
}).annotate({ identifier: "Replay.Fingerprint" })
export type Fingerprint = typeof Fingerprint.Type

export const Checkpoint = Schema.Struct({
  id: Schema.String,
  sessionID: Schema.String,
  projectID: Schema.String,
  planID: Schema.String,
  taskID: optional(Schema.String),
  attempt: optional(NonNegativeInt),
  sequence: NonNegativeInt,
  kind: CheckpointKind,
  status: Schema.String,
  agent: optional(Schema.String),
  at: NonNegativeInt,
  evidence: Schema.Array(Schema.String),
  toolRefs: Schema.Array(Schema.String),
  external: Schema.Array(Schema.String),
  fingerprint: optional(Fingerprint),
}).annotate({ identifier: "Replay.Checkpoint" })
export type Checkpoint = typeof Checkpoint.Type

export const Preview = Schema.Struct({
  checkpointID: Schema.String,
  originalAttempt: optional(NonNegativeInt),
  eligibility: Eligibility,
  reason: Schema.String,
  completedTasks: NonNegativeInt,
  rerunTasks: NonNegativeInt,
  externalActions: NonNegativeInt,
  mismatch: Schema.Array(Schema.String),
}).annotate({ identifier: "Replay.Preview" })
export type Preview = typeof Preview.Type

export const Snapshot = Schema.Struct({
  planID: TaskPlan.ID,
  projectID: Schema.String,
  checkpoints: Schema.Array(Checkpoint),
  previews: Schema.Array(Preview),
  current: optional(Fingerprint),
}).annotate({ identifier: "Replay.Snapshot" })
export type Snapshot = typeof Snapshot.Type

export const RestartRequest = Schema.Struct({
  planID: TaskPlan.ID,
  checkpointID: Schema.String,
  /** An external action requires the caller to acknowledge it explicitly. */
  approve: optional(Schema.Boolean),
}).annotate({ identifier: "Replay.RestartRequest" })
export type RestartRequest = typeof RestartRequest.Type

export const RestartResponse = Schema.Struct({
  accepted: Schema.Boolean,
  eligibility: Eligibility,
  reason: Schema.String,
  taskID: optional(Schema.String),
  attempt: optional(NonNegativeInt),
  message: optional(Schema.String),
}).annotate({ identifier: "Replay.RestartResponse" })
export type RestartResponse = typeof RestartResponse.Type

export const Comparison = Schema.Struct({
  metric: Schema.String,
  left: Schema.String,
  right: Schema.String,
}).annotate({ identifier: "Replay.Comparison" })
export type Comparison = typeof Comparison.Type

export const AttemptComparison = Schema.Struct({
  planID: Schema.String,
  left: NonNegativeInt,
  right: NonNegativeInt,
  rows: Schema.Array(Comparison),
}).annotate({ identifier: "Replay.AttemptComparison" })
export type AttemptComparison = typeof AttemptComparison.Type
