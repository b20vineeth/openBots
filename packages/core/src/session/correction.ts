export * as CorrectionReport from "./correction.js"

import type { Correction } from "@openbots/schema/correction"
import type { Investigation } from "@openbots/schema/investigation"
import { Review } from "@openbots/schema/review"
import type { TaskHistory } from "@openbots/schema/task-history"
import type { TaskPlan } from "@openbots/schema/task-plan"
import { TaskResult } from "@openbots/schema/task-result"
import type { TaskVerification } from "@openbots/schema/task-verification"
import { SecretScrub } from "../secret-scrub.js"

/**
 * The bounded correction lifecycle: failure → investigation → root cause → correction → build →
 * test → review.
 *
 * This module is pure and derives everything from durable rows. An attempt exists because evidence
 * carrying that attempt number was written; a stop exists because a limit, a cancellation, a
 * revocation or an unsupported cause ended the cycle. It runs no command and creates no second task
 * scheduler: a caller drives the retry through the task attempt path that already exists.
 */

/** The proposed defaults, reconciled with the per-task attempt limit the scheduler already keeps. */
export const defaults: Correction.Limits = { maxAttempts: 3, maxIdenticalFailures: 2 }

export interface FingerprintInput {
  /** The stage that produced the failure, so a build failure never collides with a test failure. */
  readonly stage: "build" | "test" | "review"
  readonly category: string
  readonly message: string
  /** The failing test, when one is named. */
  readonly test?: string
  /** A workspace-relative source location, when one is known. */
  readonly location?: string
}

/**
 * A stable identity for one failure.
 *
 * Redaction runs before hashing, so a credential that appeared in an error text can never reach a
 * persisted fingerprint. Volatile parts an identical failure reprints differently — hashes, line and
 * column numbers, timings — are normalised away, which is what lets a repeated failure be recognised
 * as repeated instead of looking like progress.
 */
export function fingerprint(input: FingerprintInput) {
  return hash(
    [input.stage, input.category, input.test ?? "", input.location ?? "", normalize(input.message)].join("|"),
  )
}

export interface AttemptsInput {
  readonly evidence: readonly TaskHistory.Evidence[]
  readonly investigations?: readonly Investigation.Entry[]
}

/**
 * The attempts the evidence records, oldest first.
 *
 * Evidence with no attempt number belongs to the first attempt, which is how a plan that never
 * retried is read. Build and test outcomes come from the evidence types the verifier already writes,
 * so an attempt can never claim a check that produced no evidence.
 */
export function attempts(input: AttemptsInput): readonly Correction.Attempt[] {
  const numbers = [...new Set(input.evidence.map((item) => item.attempt ?? 1))].toSorted((left, right) => left - right)
  return numbers.map((attempt) => attemptOf(attempt, input))
}

function attemptOf(attempt: number, input: AttemptsInput): Correction.Attempt {
  const own = input.evidence.filter((item) => (item.attempt ?? 1) === attempt)
  // A verified fix is not a failure, so it must not become the attempt's fingerprint.
  const investigated = (input.investigations ?? []).filter(
    (entry) => (entry.attempt ?? 1) === attempt && entry.status !== "fix_verified",
  )
  const failed = own.filter((item) => item.status === "failed")
  const changedFiles = [
    ...new Set(
      own.flatMap((item) =>
        item.type === "file_changed" || item.type === "file_created" ? [item.reference] : [],
      ),
    ),
  ].toSorted()
  const created = new Set(
    own.filter((item) => item.type === "file_created").map((item) => item.reference),
  )
  const regressionTest = changedFiles.find((file) => created.has(file) && isTest(file))
  const observed = investigated[0]
  const failure = observed?.snapshot.error ?? failed[0]?.reference

  return {
    attempt,
    fingerprint:
      observed?.signature ??
      (failed.length === 0
        ? ""
        : fingerprint({
            stage: "build",
            category: "unknown",
            message: failed.map((item) => item.reference).join(" "),
          })),
    ...(failure === undefined ? {} : { failure: TaskResult.truncate(TaskResult.redact(failure), 1_000) }),
    category: observed?.category ?? "unknown",
    changedFiles,
    ...(regressionTest === undefined ? {} : { regressionTest }),
    build: statusOf(own, ["command"]),
    test: statusOf(own, ["unit_test", "integration_test", "e2e_test"]),
    at: own.reduce((latest, item) => Math.max(latest, item.timeCreated), 0),
  }
}

function statusOf(
  own: readonly TaskHistory.Evidence[],
  types: readonly TaskHistory.EvidenceType[],
): TaskVerification.Status {
  const matching = own.filter((item) => types.includes(item.type))
  if (matching.some((item) => item.status === "failed")) return "failed"
  // `recorded` is evidence a check captured, which the verification report already aggregates as a
  // pass; `not_run` is the one status that must never become one.
  if (matching.some((item) => item.status === "recorded" || item.status === "verified")) return "passed"
  return "not_run"
}

export interface StateInput {
  readonly planID: TaskPlan.ID
  readonly verification: TaskVerification.Report
  readonly attempts: readonly Correction.Attempt[]
  readonly investigations?: readonly Investigation.Entry[]
  readonly review?: Review.Report
  readonly cancelled?: boolean
  /** Set when the project's authorization was removed while the task was running. */
  readonly authorizationRevoked?: boolean
  /** Set when the next step needs a person's approval before it may run. */
  readonly approvalRequired?: boolean
  readonly limits?: Correction.Limits
}

/** The lifecycle state a plan is in, derived from its verification report and its attempts. */
export function state(input: StateInput): Correction.State {
  const limits = input.limits ?? defaults
  const stop = stopOf(input, limits)
  return {
    planID: input.planID,
    stage: stageOf(input, stop),
    attempts: input.attempts,
    limits,
    ...(stop === undefined ? { resumeAt: input.attempts.length + 1 } : { stop }),
    reasons: reasonsOf(input, limits, stop),
  }
}

/**
 * Whether another correction may run, and why not.
 *
 * The decision reuses the same stop the state reports, so a scheduler that asks twice cannot be told
 * two different things, and a stopped loop is never restarted by asking again.
 */
export function next(input: StateInput): Correction.Decision {
  const current = state(input)
  if (current.stop === undefined)
    return {
      allowed: true,
      attempt: current.resumeAt ?? current.attempts.length + 1,
      reason: `Attempt ${current.attempts.length + 1} of ${current.limits.maxAttempts} may run for the recorded failure.`,
    }
  return {
    allowed: false,
    stop: current.stop,
    reason: current.reasons[0] ?? `Automatic correction stopped: ${current.stop}.`,
  }
}

function stopOf(input: StateInput, limits: Correction.Limits): Correction.StopReason | undefined {
  if (input.cancelled === true) return "cancelled"
  if (input.authorizationRevoked === true) return "authorization_revoked"
  const entries = input.investigations ?? []
  // A denial is not a defect to correct: changing source to work around a permission it does not
  // have would be a security bypass, so the loop stops instead.
  if (entries.some((entry) => entry.status === "blocked" || entry.category === "auth")) return "unsafe_operation"

  const latest = input.attempts.at(-1)
  if (latest !== undefined && latest.fingerprint === "" && latest.build !== "failed" && latest.test !== "failed")
    return "resolved"

  if (input.approvalRequired === true) return "approval_required"
  if (input.attempts.length >= limits.maxAttempts) return "attempts_exhausted"
  if (repeated(input.attempts, limits.maxIdenticalFailures)) return "repeated_failure"
  // An unclassified failure with no proposed correction has no confirmed cause to correct.
  if (entries.some((entry) => entry.status === "open" && entry.proposal === undefined)) return "root_cause_unknown"
  return undefined
}

function stageOf(input: StateInput, stop: Correction.StopReason | undefined): Correction.Stage {
  if (input.cancelled === true || input.verification.decision === "cancelled") return "cancelled"
  if (input.verification.checks.some((check) => check.status === "running")) return "verification_running"

  switch (input.verification.decision) {
    case "failed":
      return stop === undefined ? "correction_running" : "verification_failed"
    case "blocked":
      return "verification_blocked"
    case "verified":
      if (input.review === undefined) return input.attempts.length > 0 ? "review_pending" : "verification_passed"
      return Review.passed(input.review) ? "verification_passed" : "review_failed"
    case "partially_verified":
      return "verification_pending"
    default:
      return "implementation_completed"
  }
}

function reasonsOf(
  input: StateInput,
  limits: Correction.Limits,
  stop: Correction.StopReason | undefined,
): readonly string[] {
  const count = `${input.attempts.length} of ${limits.maxAttempts} automatic correction attempt${limits.maxAttempts === 1 ? "" : "s"} used.`
  switch (stop) {
    case "cancelled":
      return ["The task was cancelled, so no further correction runs.", count]
    case "authorization_revoked":
      return ["The project authorization was revoked, so no further correction runs.", count]
    case "unsafe_operation":
      return ["The failure was a denied or unsafe operation that source correction must not work around.", count]
    case "resolved":
      return ["The latest attempt built and tested without a recorded failure.", count]
    case "approval_required":
      return ["The next step needs approval before it may run.", count]
    case "attempts_exhausted":
      return [`The attempt limit of ${limits.maxAttempts} was reached.`, count]
    case "repeated_failure":
      return [
        `The same failure fingerprint repeated ${limits.maxIdenticalFailures} times, so the corrections made no progress.`,
        count,
      ]
    case "root_cause_unknown":
      return ["The failure could not be classified and no correction was proposed.", count]
    default:
      return [count]
  }
}

/** How many trailing attempts share the newest fingerprint. */
function repeated(list: readonly Correction.Attempt[], max: number) {
  const last = list.at(-1)
  if (last === undefined || last.fingerprint === "") return false
  const differing = [...list].reverse().findIndex((entry) => entry.fingerprint !== last.fingerprint)
  return (differing === -1 ? list.length : differing) >= max
}

export interface CompletionInput {
  readonly verification: TaskVerification.Decision
  /** Omitted when no correction lifecycle was derived; the gate then judges review and evidence only. */
  readonly state?: Correction.State
  readonly review?: Review.Report
}

/**
 * The final gate.
 *
 * A verified claim needs all four: the verification decision is `verified`, the loop resolved,
 * a review that ran found nothing blocking, and — when a correction actually happened — the review
 * ran at all. Implementation that was made but not proven reports its own state instead.
 */
export function completion(input: CompletionInput): Correction.Completion {
  if (input.verification !== "verified")
    return {
      verified: false,
      decision: input.verification,
      reasons: [`Required verification is ${input.verification.replace("_", " ")}, so the work is not verified.`],
    }

  if (input.state?.stage === "cancelled")
    return { verified: false, decision: "cancelled", reasons: ["The task was cancelled before verification completed."] }

  if (input.state?.stop !== undefined && input.state.stop !== "resolved")
    return {
      verified: false,
      decision: "blocked",
      reasons: input.state.reasons.slice(0, 2),
    }

  if (input.review !== undefined && !Review.passed(input.review))
    return {
      verified: false,
      decision: "failed",
      reasons: Review.blockers(input.review).map(
        (finding) => `${finding.severity} review finding: ${finding.description}`,
      ),
    }

  if (input.review === undefined && (input.state?.attempts.length ?? 0) > 0)
    return {
      verified: false,
      decision: "blocked",
      reasons: ["An automatic correction ran, so an independent review is required before completion."],
    }

  return { verified: true, decision: "verified", reasons: ["Every mandatory check passed and no blocking finding remains."] }
}

const isTest = (file: string) =>
  /\.(?:test|spec)\.[cm]?[jt]sx?$/i.test(file) || /(?:Test|Tests|IT)\.java$/.test(file) || /(?:^|\/|_)test[^/]*\.py$/i.test(file)

function normalize(text: string) {
  // `SecretScrub` covers the bare `token=` and `credential:` forms `TaskResult.redact` deliberately
  // leaves alone, so a fingerprint never depends on a value that was a credential.
  return SecretScrub.text(text)
    .replace(/\b[0-9a-f]{7,64}\b/gi, "<id>")
    .replace(/\b\d+(?:\.\d+)?\s?(?:ms|s|m)\b/g, "<time>")
    .replace(/\bline\s+\d+\b/gi, "<line>")
    .replace(/(?<=:)\d+:\d+/g, "<pos>")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase()
}

/** FNV-1a, so a fingerprint is stable across processes and independent of object hashing. */
function hash(text: string) {
  let value = 0x811c9dc5
  for (let index = 0; index < text.length; index += 1) {
    value ^= text.charCodeAt(index)
    value = Math.imul(value, 0x01000193) >>> 0
  }
  return value.toString(16).padStart(8, "0")
}
