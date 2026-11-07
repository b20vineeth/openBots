export * as Replay from "./replay.js"

import { Schema } from "effect"
import { optional, NonNegativeInt } from "./schema.js"
import { TaskPlan } from "./task-plan.js"

/** Bumped when the replay read model changes shape; readers refuse a newer version. */
export const SCHEMA_VERSION = 2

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
  /** Bumped only when a stored checkpoint's meaning changes; readers reject a newer version. */
  schemaVersion: NonNegativeInt,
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

export const Comparison = Schema.Struct({
  metric: Schema.String,
  left: Schema.String,
  right: Schema.String,
}).annotate({ identifier: "Replay.Comparison" })
export type Comparison = typeof Comparison.Type

/**
 * One boundary in an execution's recorded timeline.
 *
 * `recorded` is true when the row itself exists durably; `false` means the event was reconstructed
 * from recorded rows (for example a verification result folded from evidence) and must be presented
 * as such.
 */
export const EventType = Schema.Literals([
  "execution_started",
  "execution_completed",
  "task_created",
  "task_started",
  "task_retried",
  "task_resumed",
  "task_completed",
  "task_failed",
  "task_stopped",
  "agent_delegated",
  "tool_invoked",
  "tool_completed",
  "tool_failed",
  "approval_requested",
  "approval_granted",
  "approval_denied",
  "checkpoint_created",
  "verification_completed",
  "investigation_completed",
  "execution_failed",
  "execution_cancelled",
  "execution_interrupted",
]).annotate({ identifier: "Replay.EventType" })
export type EventType = typeof EventType.Type

export const Event = Schema.Struct({
  id: Schema.String,
  executionID: Schema.String,
  projectID: Schema.String,
  sessionID: Schema.String,
  planID: Schema.String,
  taskID: optional(Schema.String),
  parentTaskID: optional(Schema.String),
  agentID: optional(Schema.String),
  attempt: optional(NonNegativeInt),
  type: EventType,
  sequence: NonNegativeInt,
  at: NonNegativeInt,
  status: Schema.String,
  /** The recorded tool or surface, never an instruction to run it again. */
  tool: optional(Schema.String),
  /** A path, command, URL or identifier the recorded input can be followed through. */
  inputRef: optional(Schema.String),
  /** Where the recorded result lives; absent means no result was captured. */
  outputRef: optional(Schema.String),
  duration: optional(NonNegativeInt),
  error: optional(Schema.String),
  checkpointID: optional(Schema.String),
  evidence: Schema.Array(Schema.String),
  correlationID: Schema.String,
  /** Only set when a recorded row names a chat message; never inferred from ordering. */
  messageID: optional(Schema.String),
  recorded: Schema.Boolean,
}).annotate({ identifier: "Replay.Event" })
export type Event = typeof Event.Type

/** Where a plan's attempts came from. A restart adds a link; it never rewrites the parent. */
export const Lineage = Schema.Struct({
  executionID: Schema.String,
  attempt: NonNegativeInt,
  parentExecutionID: optional(Schema.String),
  checkpointID: optional(Schema.String),
  createdAt: NonNegativeInt,
  status: Schema.String,
}).annotate({ identifier: "Replay.Lineage" })
export type Lineage = typeof Lineage.Type

/** The bounded slice of a timeline a reader asked for, and what surrounds it. */
export const Window = Schema.Struct({
  start: NonNegativeInt,
  end: NonNegativeInt,
  total: NonNegativeInt,
  hasPrevious: Schema.Boolean,
  hasNext: Schema.Boolean,
  selected: optional(NonNegativeInt),
}).annotate({ identifier: "Replay.Window" })
export type Window = typeof Window.Type

/** Problems found while reading recorded rows. `corrupt` blocks every restart. */
export const Integrity = Schema.Struct({
  schemaVersion: NonNegativeInt,
  duplicateEvents: Schema.Array(Schema.String),
  outOfOrder: Schema.Boolean,
  corrupt: Schema.Boolean,
  issues: Schema.Array(Schema.String),
}).annotate({ identifier: "Replay.Integrity" })
export type Integrity = typeof Integrity.Type

/** Reconstructed state at one cursor, compared with another. Never a claim about file contents. */
export const FrameComparison = Schema.Struct({
  planID: Schema.String,
  left: Schema.String,
  right: Schema.String,
  rows: Schema.Array(Comparison),
}).annotate({ identifier: "Replay.FrameComparison" })
export type FrameComparison = typeof FrameComparison.Type

export const Direction = Schema.Literals(["first", "next", "previous", "last", "jump"]).annotate({
  identifier: "Replay.Direction",
})
export type Direction = typeof Direction.Type

/** Query shape for reading a bounded window around one event. */
export const Cursor = Schema.Struct({
  eventID: optional(Schema.String),
  direction: optional(Direction),
  limit: optional(NonNegativeInt),
  left: optional(Schema.String),
  right: optional(Schema.String),
}).annotate({ identifier: "Replay.Cursor" })
export type Cursor = typeof Cursor.Type

export const Snapshot = Schema.Struct({
  planID: TaskPlan.ID,
  projectID: Schema.String,
  checkpoints: Schema.Array(Checkpoint),
  previews: Schema.Array(Preview),
  current: optional(Fingerprint),
  schemaVersion: NonNegativeInt,
  executionID: Schema.String,
  lineage: Schema.Array(Lineage),
  events: Schema.Array(Event),
  window: Window,
  integrity: Integrity,
  comparison: optional(FrameComparison),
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

export const AttemptComparison = Schema.Struct({
  planID: Schema.String,
  left: NonNegativeInt,
  right: NonNegativeInt,
  rows: Schema.Array(Comparison),
}).annotate({ identifier: "Replay.AttemptComparison" })
export type AttemptComparison = typeof AttemptComparison.Type
