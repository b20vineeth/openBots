export * as Correction from "./correction.js"

import { Schema } from "effect"
import { Investigation } from "./investigation.js"
import { optional, NonNegativeInt } from "./schema.js"
import { TaskPlan } from "./task-plan.js"
import { TaskVerification } from "./task-verification.js"

/**
 * The bounded correction lifecycle a failed verification goes through.
 *
 * Failure → investigation → root cause → correction → build → test → review. Every field describes
 * something a durable record already says: an attempt exists because evidence with that attempt
 * number was written, and a stop exists because a limit, a cancellation or an unsupported cause
 * ended the cycle. Nothing here is a plan to try again later.
 */

/** Where a plan is in the lifecycle, kept separate from the task execution status. */
export const Stage = Schema.Literals([
  "implementation_completed",
  "verification_pending",
  "verification_running",
  "verification_passed",
  "verification_failed",
  "verification_blocked",
  "correction_running",
  "review_pending",
  "review_failed",
  "cancelled",
]).annotate({ identifier: "Correction.Stage" })
export type Stage = typeof Stage.Type

/**
 * Why automatic correction stopped. `resolved` is the only value that permits a full completion
 * claim; every other value leaves the work implemented but unverified.
 */
export const StopReason = Schema.Literals([
  "resolved",
  "attempts_exhausted",
  "repeated_failure",
  "approval_required",
  "cancelled",
  "authorization_revoked",
  "unsafe_operation",
  "root_cause_unknown",
]).annotate({ identifier: "Correction.StopReason" })
export type StopReason = typeof StopReason.Type

/**
 * The bounds the loop runs under. `maxIdenticalFailures` stops a loop that keeps producing the same
 * fingerprint, which is what makes a correction that changed nothing visible instead of silent.
 */
export const Limits = Schema.Struct({
  maxAttempts: NonNegativeInt,
  maxIdenticalFailures: NonNegativeInt,
}).annotate({ identifier: "Correction.Limits" })
export type Limits = typeof Limits.Type

/** One recorded correction attempt, derived from the evidence that attempt left. */
export const Attempt = Schema.Struct({
  attempt: NonNegativeInt,
  /** Stable identity of the failure this attempt answered; empty when the attempt produced none. */
  fingerprint: Schema.String,
  /** The observed failure, already redacted. Absent when the attempt recorded no failure. */
  failure: optional(Schema.String),
  category: Investigation.Category,
  /** The correction that was applied, when an approved one was bound to this attempt. */
  correction: optional(Schema.String),
  changedFiles: Schema.Array(Schema.String),
  /** A test file this attempt created; its presence is what satisfies the regression requirement. */
  regressionTest: optional(Schema.String),
  build: TaskVerification.Status,
  test: TaskVerification.Status,
  at: NonNegativeInt,
}).annotate({ identifier: "Correction.Attempt" })
export type Attempt = typeof Attempt.Type

export const State = Schema.Struct({
  planID: TaskPlan.ID,
  stage: Stage,
  attempts: Schema.Array(Attempt),
  limits: Limits,
  /** Absent means the loop may still take the next attempt. */
  stop: optional(StopReason),
  /** The attempt number a further correction would take; absent once stopped. */
  resumeAt: optional(NonNegativeInt),
  /** Why the loop is where it is, in the order the bounds were checked. */
  reasons: Schema.Array(Schema.String),
}).annotate({ identifier: "Correction.State" })
export type State = typeof State.Type

/** One decision about whether another correction may run, and why. */
export const Decision = Schema.Struct({
  allowed: Schema.Boolean,
  attempt: optional(NonNegativeInt),
  stop: optional(StopReason),
  reason: Schema.String,
}).annotate({ identifier: "Correction.Decision" })
export type Decision = typeof Decision.Type

/** The final answer a reader sees. Only `verified` may be reported as successful completion. */
export const Completion = Schema.Struct({
  verified: Schema.Boolean,
  decision: TaskVerification.Decision,
  reasons: Schema.Array(Schema.String),
}).annotate({ identifier: "Correction.Completion" })
export type Completion = typeof Completion.Type
