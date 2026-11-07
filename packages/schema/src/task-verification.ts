export * as TaskVerification from "./task-verification.js"

import { Schema } from "effect"
import { optional, NonNegativeInt } from "./schema.js"
import { TaskPlan } from "./task-plan.js"

/**
 * The contract one task verification result satisfies.
 *
 * Every field answers a question a reader can check without trusting the agent: which task and
 * attempt produced it, which requirement it covers, how it was checked, what was expected, what
 * actually happened, and where the evidence is. A status the evidence does not support is never
 * written as `passed`.
 */
export const Status = Schema.Literals([
  "not_run",
  "running",
  "passed",
  "failed",
  "blocked",
  "not_applicable",
]).annotate({ identifier: "TaskVerification.Status" })
export type Status = typeof Status.Type

/** The final answer. Only `verified` may be reported as successful completion. */
export const Decision = Schema.Literals([
  "verified",
  "partially_verified",
  "failed",
  "blocked",
  "cancelled",
]).annotate({ identifier: "TaskVerification.Decision" })
export type Decision = typeof Decision.Type

export const Requirement = Schema.Struct({
  planID: TaskPlan.ID,
  /** Stable per plan, so a report can be compared across runs. */
  id: Schema.String,
  /** The measurable thing the user asked for, in their own words when possible. */
  text: Schema.String,
  /** Whether it came from the request itself or from an accepted task's criterion. */
  source: Schema.Literals(["request", "task"]),
  /** The task that answers it, when one does. */
  taskID: optional(TaskPlan.TaskID),
  /** A mandatory requirement blocks `verified`; an optional one does not. */
  mandatory: Schema.Boolean,
}).annotate({ identifier: "TaskVerification.Requirement" })
export type Requirement = typeof Requirement.Type

export const Check = Schema.Struct({
  planID: TaskPlan.ID,
  id: Schema.String,
  /** What was checked: an acceptance criterion, a test suite, a build, security, a git step. */
  method: Schema.String,
  requirementID: optional(Schema.String),
  taskID: optional(TaskPlan.TaskID),
  /** The result the check had to produce to pass. */
  expected: Schema.String,
  /** What the recorded evidence actually says. Never filled from a model's opinion. */
  actual: optional(Schema.String),
  status: Status,
  /** A path, command, session or identifier a reader can follow. */
  evidence: optional(Schema.String),
  /** Whether a missing or failed result blocks `verified`. */
  mandatory: Schema.Boolean,
  at: NonNegativeInt,
  error: optional(Schema.String),
}).annotate({ identifier: "TaskVerification.Check" })
export type Check = typeof Check.Type

export const Finding = Schema.Struct({
  planID: TaskPlan.ID,
  id: Schema.String,
  severity: Schema.Literals(["error", "warning", "info"]),
  requirementID: optional(Schema.String),
  taskID: optional(TaskPlan.TaskID),
  message: Schema.String,
  evidence: optional(Schema.String),
}).annotate({ identifier: "TaskVerification.Finding" })
export type Finding = typeof Finding.Type

/**
 * One bounded correction of a failed verification. At most one is requested per failure; it is
 * recorded whether it was applied, so a retry can never silently look like a first attempt.
 */
export const Correction = Schema.Struct({
  planID: TaskPlan.ID,
  attempt: NonNegativeInt,
  requirementID: optional(Schema.String),
  taskID: optional(TaskPlan.TaskID),
  action: Schema.String,
  status: Schema.Literals(["requested", "applied", "failed", "blocked"]),
  detail: optional(Schema.String),
  at: NonNegativeInt,
}).annotate({ identifier: "TaskVerification.Correction" })
export type Correction = typeof Correction.Type

export const Coverage = Schema.Struct({
  total: NonNegativeInt,
  verified: NonNegativeInt,
  failed: NonNegativeInt,
  not_run: NonNegativeInt,
}).annotate({ identifier: "TaskVerification.Coverage" })
export type Coverage = typeof Coverage.Type

/** Everything the panel and the final answer read, derived from durable records. */
export const Report = Schema.Struct({
  planID: TaskPlan.ID,
  requirements: Schema.Array(Requirement),
  checks: Schema.Array(Check),
  findings: Schema.Array(Finding),
  corrections: Schema.Array(Correction),
  coverage: Coverage,
  decision: Decision,
  /** Why the decision is what it is, in the order evidence was checked. */
  reasons: Schema.Array(Schema.String),
  /** The session or agent that reviewed, when a separate reviewer ran. */
  reviewer: optional(Schema.String),
  reviewedAt: NonNegativeInt,
}).annotate({ identifier: "TaskVerification.Report" })
export type Report = typeof Report.Type

export const Request = Schema.Struct({
  planID: TaskPlan.ID,
}).annotate({ identifier: "TaskVerification.Request" })
export type Request = typeof Request.Type

/** A person asking the scheduler to execute the one correction the report allows. */
export const CorrectionRequest = Schema.Struct({
  planID: TaskPlan.ID,
  /** Omitted means the first correction the report names. */
  taskID: optional(TaskPlan.TaskID),
}).annotate({ identifier: "TaskVerification.CorrectionRequest" })
export type CorrectionRequest = typeof CorrectionRequest.Type

export const CorrectionResponse = Schema.Struct({
  accepted: Schema.Boolean,
  taskID: optional(TaskPlan.TaskID),
  reason: Schema.String,
  message: optional(Schema.String),
}).annotate({ identifier: "TaskVerification.CorrectionResponse" })
export type CorrectionResponse = typeof CorrectionResponse.Type

/** `true` only for a decision that may be reported as successful completion. */
export function verified(report: Report) {
  return report.decision === "verified"
}
