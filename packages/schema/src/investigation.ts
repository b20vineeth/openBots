export * as Investigation from "./investigation.js"

import { Schema } from "effect"
import { optional, NonNegativeInt } from "./schema.js"
import { TaskPlan } from "./task-plan.js"

/**
 * A durable, evidence-backed investigation of one execution failure.
 *
 * Nothing here is authored by a model: the category, snapshot and hypotheses are derived from
 * the failed task, the command it ran, its recorded evidence and the verification report. A
 * hypothesis is never labelled a root cause until a reproduction confirms it.
 */
export const Category = Schema.Literals([
  "compilation",
  "test_assertion",
  "dependency",
  "configuration",
  "runtime",
  "network",
  "auth",
  "database",
  "resource",
  "timeout",
  "filesystem",
  "git",
  "tool",
  "environment",
  "unknown",
]).annotate({ identifier: "Investigation.Category" })
export type Category = typeof Category.Type

export const Confidence = Schema.Literals(["low", "medium", "high"]).annotate({
  identifier: "Investigation.Confidence",
})
export type Confidence = typeof Confidence.Type

export const Status = Schema.Literals([
  "open",
  "fix_proposed",
  "fix_applied",
  "fix_verified",
  "fix_failed",
  "blocked",
  "cancelled",
]).annotate({ identifier: "Investigation.Status" })
export type Status = typeof Status.Type

export const ReproductionStatus = Schema.Literals([
  "not_run",
  "blocked",
  "reproduced",
  "not_reproduced",
]).annotate({ identifier: "Investigation.ReproductionStatus" })
export type ReproductionStatus = typeof ReproductionStatus.Type

/** Everything the investigation looked at, bounded and redacted before it is stored or shown. */
export const Snapshot = Schema.Struct({
  sessionID: Schema.String,
  projectID: optional(Schema.String),
  taskID: optional(TaskPlan.TaskID),
  attempt: optional(NonNegativeInt),
  category: Category,
  /** The observed failure, not a summary of what someone hoped happened. */
  error: Schema.String,
  stack: optional(Schema.String),
  /** The command that failed, when one was recorded. */
  command: optional(Schema.String),
  exitCode: optional(Schema.Number),
  tool: optional(Schema.String),
  agent: optional(Schema.String),
  /** The git revision the work ran against, when recorded. */
  revision: optional(Schema.String),
  changedFiles: Schema.Array(Schema.String),
  /** Verification checks that named this task, with their real status. */
  checks: Schema.Array(
    Schema.Struct({
      method: Schema.String,
      status: Schema.String,
      expected: Schema.String,
      actual: optional(Schema.String),
    }),
  ),
}).annotate({ identifier: "Investigation.Snapshot" })
export type Snapshot = typeof Snapshot.Type

/** One possible cause, with the evidence for and against it and what would confirm it. */
export const Hypothesis = Schema.Struct({
  id: Schema.String,
  cause: Schema.String,
  confidence: Confidence,
  supporting: Schema.Array(Schema.String),
  contradictory: Schema.Array(Schema.String),
  checks: Schema.Array(Schema.String),
}).annotate({ identifier: "Investigation.Hypothesis" })
export type Hypothesis = typeof Hypothesis.Type

export const Reproduction = Schema.Struct({
  status: ReproductionStatus,
  /** The command a person could authorize; absent when no safe command was recorded. */
  command: optional(Schema.String),
  reason: optional(Schema.String),
  result: optional(Schema.String),
}).annotate({ identifier: "Investigation.Reproduction" })
export type Reproduction = typeof Reproduction.Type

/** A minimal correction; it is never applied by the investigation itself. */
export const Proposal = Schema.Struct({
  files: Schema.Array(Schema.String),
  change: Schema.String,
  expected: Schema.String,
  risks: Schema.Array(Schema.String),
  verification: Schema.Array(Schema.String),
  /** Permissions the correction would need; the approval path stays external. */
  permissions: Schema.Array(Schema.String),
}).annotate({ identifier: "Investigation.Proposal" })
export type Proposal = typeof Proposal.Type

export const Correction = Schema.Struct({
  attempt: NonNegativeInt,
  action: Schema.String,
  status: Schema.Literals(["requested", "applied", "failed", "blocked"]),
  detail: optional(Schema.String),
}).annotate({ identifier: "Investigation.Correction" })
export type Correction = typeof Correction.Type

export const Entry = Schema.Struct({
  id: Schema.String,
  planID: TaskPlan.ID,
  taskID: optional(TaskPlan.TaskID),
  attempt: optional(NonNegativeInt),
  /** Stable identity used to avoid reopening the same failure. */
  signature: Schema.String,
  category: Category,
  status: Status,
  title: Schema.String,
  snapshot: Snapshot,
  hypotheses: Schema.Array(Hypothesis),
  reproduction: Reproduction,
  proposal: optional(Proposal),
  corrections: Schema.Array(Correction),
  /** Other investigations whose signature is related, newest first. */
  related: Schema.Array(Schema.String),
  createdAt: NonNegativeInt,
}).annotate({ identifier: "Investigation.Investigation" })
export type Entry = typeof Entry.Type

export const Report = Schema.Struct({
  planID: TaskPlan.ID,
  investigations: Schema.Array(Entry),
  /** How many failures were actionable enough to investigate. */
  detected: NonNegativeInt,
  /** How many failures were the same signature and were not reopened. */
  duplicates: NonNegativeInt,
}).annotate({ identifier: "Investigation.Report" })
export type Report = typeof Report.Type

/** A person approving the one correction an investigation proposed. */
export const RemediationRequest = Schema.Struct({
  planID: TaskPlan.ID,
  investigationID: Schema.String,
}).annotate({ identifier: "Investigation.RemediationRequest" })
export type RemediationRequest = typeof RemediationRequest.Type

export const RemediationResponse = Schema.Struct({
  accepted: Schema.Boolean,
  investigationID: Schema.String,
  taskID: optional(TaskPlan.TaskID),
  reason: Schema.String,
  message: optional(Schema.String),
}).annotate({ identifier: "Investigation.RemediationResponse" })
export type RemediationResponse = typeof RemediationResponse.Type
