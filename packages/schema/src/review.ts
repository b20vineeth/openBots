export * as Review from "./review.js"

import { Schema } from "effect"
import { optional, NonNegativeInt } from "./schema.js"
import { TaskPlan } from "./task-plan.js"

/**
 * The independent review of a finished implementation.
 *
 * A reviewer never repeats the implementer's completion claim: every finding names the source
 * location or evidence it was derived from, and a finding without support is not written. The
 * severities are ordered, so the one reading the report can tell a release blocker from a note.
 */

export const Severity = Schema.Literals(["critical", "high", "medium", "low", "informational"]).annotate({
  identifier: "Review.Severity",
})
export type Severity = typeof Severity.Type

/** The area a finding is about, so a report can be filtered without parsing prose. */
export const Area = Schema.Literals([
  "requirement_coverage",
  "correctness",
  "security",
  "authorization",
  "error_handling",
  "performance",
  "resource_management",
  "concurrency",
  "database",
  "api_compatibility",
  "test_coverage",
  "unrelated_change",
]).annotate({ identifier: "Review.Area" })
export type Area = typeof Area.Type

export const Finding = Schema.Struct({
  id: Schema.String,
  severity: Severity,
  area: Area,
  description: Schema.String,
  /** A path, check ID or evidence reference; omitted rather than guessed when unknown. */
  location: optional(Schema.String),
  evidence: optional(Schema.String),
  impact: optional(Schema.String),
  correction: optional(Schema.String),
  verification: optional(Schema.String),
  taskID: optional(TaskPlan.TaskID),
}).annotate({ identifier: "Review.Finding" })
export type Finding = typeof Finding.Type

/** `failed` means at least one blocking finding remains; it is never softened into a warning. */
export const Decision = Schema.Literals(["passed", "failed", "blocked", "not_run"]).annotate({
  identifier: "Review.Decision",
})
export type Decision = typeof Decision.Type

export const Report = Schema.Struct({
  planID: TaskPlan.ID,
  findings: Schema.Array(Finding),
  decision: Decision,
  /** The agent or session that reviewed, when the review ran separately from the implementer. */
  reviewer: optional(Schema.String),
  reviewedAt: NonNegativeInt,
}).annotate({ identifier: "Review.Report" })
export type Report = typeof Report.Type

/** Severities that block successful completion. `medium` and below are reported, not gating. */
const blocking: ReadonlySet<Severity> = new Set(["critical", "high"])

/** The findings that prevent a task from being reported as verified. */
export function blockers(report: Report): readonly Finding[] {
  return report.findings.filter((finding) => blocking.has(finding.severity))
}

/** `true` only when nothing release-blocking was found. */
export function passed(report: Report): boolean {
  return report.decision === "passed" && blockers(report).length === 0
}
