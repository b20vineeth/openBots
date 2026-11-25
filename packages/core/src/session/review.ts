export * as ReviewReport from "./review.js"

import type { Correction } from "@openbots/schema/correction"
import type { Investigation } from "@openbots/schema/investigation"
import { Review } from "@openbots/schema/review"
import type { TaskPlan } from "@openbots/schema/task-plan"
import { TaskResult } from "@openbots/schema/task-result"
import type { TaskVerification } from "@openbots/schema/task-verification"

/**
 * The independent review of a finished implementation.
 *
 * The reviewer is independent in what it reads, not in what it says: every finding is derived from a
 * verification check, an investigation, or the diff between what the task declared and what it
 * changed. It never repeats the implementer's summary, and it never invents a source location — a
 * finding without a check, a file or an investigation behind it is simply not written.
 */

export interface Input {
  readonly plan: TaskPlan.Plan
  readonly verification: TaskVerification.Report
  readonly attempts?: readonly Correction.Attempt[]
  readonly investigations?: readonly Investigation.Entry[]
  /** Files the plan actually changed, when the caller knows them. */
  readonly changedFiles?: readonly string[]
  /** The paths the authorized task scope covers; anything outside it is reported as unrelated. */
  readonly scope?: readonly string[]
  readonly reviewer?: string
  readonly at?: number
}

/** Findings are capped so one broken suite cannot produce an unreadable report. */
const limit = 5

export function assess(input: Input): Review.Report {
  const blockers = requirementFindings(input)
  const findings: Review.Finding[] = [
    ...securityFindings(input),
    ...blockers,
    ...correctionFindings(input),
    ...scopeFindings(input),
    ...coverageFindings(input),
  ]

  return {
    planID: input.plan.id,
    findings,
    decision: decisionOf(input, findings),
    ...(input.reviewer === undefined ? {} : { reviewer: input.reviewer }),
    reviewedAt: input.at ?? Date.now(),
  }
}

/** One line per finding, so the review can be expanded without a separate screen. */
export function render(report: Review.Report) {
  if (report.findings.length === 0) return "## Independent review\n\nNo finding was recorded."
  return [
    "## Independent review",
    "",
    `Decision: ${report.decision.toUpperCase()}`,
    "",
    ...report.findings.map(
      (finding) =>
        `- [${finding.severity}] ${finding.area}: ${TaskResult.redact(finding.description)}${finding.location === undefined ? "" : ` (${finding.location})`}`,
    ),
  ].join("\n")
}

function securityFindings(input: Input): readonly Review.Finding[] {
  return input.verification.checks
    .filter((check) => check.method === "security" && check.mandatory && check.status !== "passed")
    .slice(0, limit)
    .map((check, index) => ({
      id: `review-security-${index + 1}`,
      severity: "critical" as const,
      area: "security" as const,
      description: `A required security check did not pass: ${check.expected}`,
      ...(check.evidence === undefined ? {} : { evidence: check.evidence }),
      ...(check.actual === undefined ? {} : { impact: check.actual }),
      correction: "Restore the security behaviour the check covers and re-run it.",
      verification: `Re-run the ${check.method} check.`,
    }))
}

/**
 * A mandatory requirement whose check failed, or never ran, is what a reviewer rejects first: it is
 * the only finding that maps straight onto what the person asked for.
 */
function requirementFindings(input: Input): readonly Review.Finding[] {
  const rejected = input.verification.checks.filter(
    (check) => check.requirementID !== undefined && check.mandatory && check.status !== "passed",
  )
  return rejected.slice(0, limit).map((check, index) => ({
    id: `review-requirement-${index + 1}`,
    severity: "high" as const,
    area: "requirement_coverage" as const,
    description: `${check.status === "failed" ? "A required acceptance check failed" : "A required acceptance check did not run"}: ${check.expected}`,
    ...(check.evidence === undefined ? {} : { evidence: check.evidence }),
    ...(check.actual === undefined ? {} : { impact: check.actual }),
    ...(check.taskID === undefined ? {} : { taskID: check.taskID }),
    correction: "Correct the implementation so the acceptance check passes.",
    verification: "Re-run the acceptance check for this requirement.",
  }))
}

/** A correction that left no regression test has proven nothing about staying fixed. */
function correctionFindings(input: Input): readonly Review.Finding[] {
  const attempts = input.attempts ?? []
  if (attempts.length === 0 || attempts.some((attempt) => attempt.regressionTest !== undefined)) return []
  return [
    {
      id: "review-regression-test",
      severity: "medium",
      area: "test_coverage",
      description: "An automatic correction was applied without recording a regression test that reproduces the defect.",
      correction: "Add a focused regression test next to the corrected code and run it.",
      verification: "Run the new test against the corrected implementation.",
    },
  ]
}

/** Editing something the task never declared is reported, not silently accepted. */
function scopeFindings(input: Input): readonly Review.Finding[] {
  if (input.scope === undefined || input.changedFiles === undefined) return []
  const outside = input.changedFiles.filter((file) => !input.scope!.some((root) => within(root, file)))
  return outside.slice(0, limit).map((file, index) => ({
    id: `review-unrelated-${index + 1}`,
    severity: "medium" as const,
    area: "unrelated_change" as const,
    description: `The change touched a file outside the declared task scope: ${file}`,
    location: file,
    correction: "Revert the unrelated change, or declare it as part of the task scope.",
    verification: "Re-run the affected checks with only the intended change applied.",
  }))
}

function coverageFindings(input: Input): readonly Review.Finding[] {
  const unknown = (input.investigations ?? []).filter((entry) => entry.category === "unknown")
  return [
    ...(input.verification.coverage.not_run === 0
      ? []
      : [
          {
            id: "review-coverage",
            severity: "low" as const,
            area: "requirement_coverage" as const,
            description: `${input.verification.coverage.not_run} requirement${input.verification.coverage.not_run === 1 ? "" : "s"} have no verification result.`,
            correction: "Run the verification the requirement needs.",
            verification: "Re-run the verification report for the plan.",
          },
        ]),
    ...unknown.slice(0, limit).map((entry, index) => ({
      id: `review-root-cause-${index + 1}`,
      severity: "medium" as const,
      area: "correctness" as const,
      description: `An investigated failure could not be classified, so its root cause is not established: ${TaskResult.truncate(TaskResult.redact(entry.title), 200)}`,
      ...(entry.signature === "" ? {} : { evidence: entry.signature }),
      correction: "Classify the failure from its logs before changing source.",
      verification: "Re-run the failing command with the diagnosis applied.",
    })),
  ]
}

function decisionOf(input: Input, findings: Review.Finding[]): Review.Decision {
  if (findings.some((finding) => finding.severity === "critical" || finding.severity === "high")) return "failed"
  if (input.verification.decision === "blocked") return "blocked"
  if (input.verification.decision === "cancelled") return "blocked"
  return "passed"
}

/** Whether `file` sits under `root`, on either separator, without assuming absolute paths. */
function within(root: string, file: string) {
  const normalizedRoot = root.replaceAll("\\", "/").replace(/\/+$/, "")
  const normalizedFile = file.replaceAll("\\", "/")
  return normalizedFile === normalizedRoot || normalizedFile.startsWith(`${normalizedRoot}/`)
}
