export * as VerificationReport from "./verification.js"

import type { Correction } from "@openbots/schema/correction"
import type { Review } from "@openbots/schema/review"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskHistory } from "@openbots/schema/task-history"
import { TaskResult } from "@openbots/schema/task-result"
import { TaskVerification } from "@openbots/schema/task-verification"
import { CorrectionReport } from "./correction.js"
import { Planner } from "./planner.js"
import { TaskHistoryReport } from "./task-history.js"
import type { TaskScheduler } from "./task-scheduler.js"

/**
 * Verifies a finished plan against the request it answers.
 *
 * This is the independent check the completion claim is not allowed to skip: requirements come
 * from the request and the accepted plan, every check is answered from durable rows a task or a
 * tool actually produced, and a missing result is `not_run` or `blocked` — never `passed`. No
 * model opinion enters this file.
 */
export interface Input {
  readonly plan: TaskPlan.Plan
  readonly tasks: readonly TaskScheduler.TaskState[]
  readonly evidence: readonly TaskHistory.Evidence[]
  /** The bounded correction lifecycle, when a caller derived it. It may only reduce a claim. */
  readonly correction?: Correction.State
  /** The independent review, when one ran. A blocking finding prevents a full claim. */
  readonly review?: Review.Report
}

/**
 * The measurable things the request asks for.
 *
 * Each accepted task contributes its criterion. A request clause no accepted task covers stays in
 * the list as an uncovered requirement, so dropping a step from the plan cannot silently drop it
 * from the report.
 */
export function requirements(plan: TaskPlan.Plan): readonly TaskVerification.Requirement[] {
  const covered = new Set(plan.tasks.map((task) => normalize(task.description)))
  const fromTasks = plan.tasks.map(
    (task): TaskVerification.Requirement => ({
      planID: plan.id,
      id: `req-${task.id}`,
      text: task.acceptance ?? task.description,
      source: "task",
      taskID: task.id,
      mandatory: true,
    }),
  )
  const missing = Planner.requirements(plan.request).flatMap((clause, index) =>
    covered.has(normalize(clause))
      ? []
      : [
          {
            planID: plan.id,
            id: `req-request-${index + 1}`,
            text: clause,
            source: "request" as const,
            mandatory: true,
          },
        ],
  )
  return [...fromTasks, ...missing]
}

/** The report a client reads; pure, so a restart recomputes exactly what ran. */
export function report(input: Input): TaskVerification.Report {
  const at = Date.now()
  const needs = requirements(input.plan)
  const stateOf = (taskID: TaskPlan.TaskID) => input.tasks.find((entry) => entry.task.id === taskID)
  const checks: TaskVerification.Check[] = []

  for (const requirement of needs) {
    const task = requirement.taskID === undefined ? undefined : input.plan.tasks.find((entry) => entry.id === requirement.taskID)
    if (task === undefined) {
      checks.push({
        planID: input.plan.id,
        id: `check-${requirement.id}`,
        method: "requirement coverage",
        requirementID: requirement.id,
        expected: requirement.text,
        actual: "No accepted task covers this part of the request.",
        status: "not_run",
        mandatory: requirement.mandatory,
        at,
      })
      continue
    }
    const state = stateOf(task.id)
    const verification = TaskHistoryReport.verificationOf(input.plan.id, task, state, input.evidence)
    const own = currentAttempt(input).filter((item) => item.taskID === task.id)
    // A task that failed is a failed requirement even though it produced no check result; a task
    // that never got to run is blocked. Only a finished-and-unproven task stays merely unverified.
    const status =
      state?.status === "failed"
        ? "failed"
        : state?.status === "skipped" || state?.status === "cancelled" || state?.status === "interrupted"
          ? "blocked"
          : verificationStatus(verification.status)
    checks.push({
      planID: input.plan.id,
      id: `check-${requirement.id}`,
      method: "acceptance",
      requirementID: requirement.id,
      taskID: task.id,
      expected: requirement.text,
      ...(own.length === 0
        ? { actual: state?.result?.summary ?? "The task recorded no evidence." }
        : { actual: own.map((item) => `${item.type}:${item.reference}`).join(", "), evidence: own[0]?.reference }),
      status,
      mandatory: requirement.mandatory,
      at,
      ...(verification.detail === undefined ? {} : { error: verification.detail }),
    })
  }

  const evidenceOf = (types: readonly TaskHistory.EvidenceType[]) =>
    currentAttempt(input).filter((item) => types.includes(item.type))
  const writes = input.plan.tasks.filter((task) => TaskPlan.mutation(task) !== "read")
  const tests = evidenceOf(["unit_test", "integration_test", "e2e_test"])
  const build = evidenceOf(["command"]).filter((item) => buildCommand.test(item.reference))
  const security = evidenceOf(["security"])
  const gitEvidence = evidenceOf(["git_commit", "git_push", "pull_request", "ci", "git_merge"])
  const gitWanted = gitEvidence.length > 0 || gitRequest.test(input.plan.request)

  const aggregate = (
    id: string,
    method: string,
    expected: string,
    found: readonly TaskHistory.Evidence[],
    mandatory: boolean,
  ): TaskVerification.Check => ({
    planID: input.plan.id,
    id,
    method,
    expected,
    ...(found.length === 0 ? {} : { actual: summary(found), evidence: found[0]?.reference }),
    status: aggregateStatus(found),
    mandatory,
    at,
  })

  const needsChecks = writes.length > 0 || input.plan.tasks.some((task) => task.type === "verification")
  checks.push(
    aggregate("check-tests", "tests", "The tests the request asks for ran and passed.", tests, needsChecks),
    aggregate("check-build", "build", "The project compiles or its build check passes.", build, needsChecks),
    aggregate(
      "check-security",
      "security",
      "A security check ran and passed.",
      security,
      securityRequest.test(input.plan.request),
    ),
  )

  const gitSteps = TaskHistoryReport.gitSteps({
    plan: input.plan,
    state: { tasks: input.tasks },
    evidence: input.evidence,
  })
  for (const step of gitSteps.filter((entry) => gitStepNames.has(entry.name))) {
    checks.push({
      planID: input.plan.id,
      id: `check-git-${step.name}`,
      method: `git.${step.name}`,
      expected: `The ${step.name} step completed against the real remote.`,
      ...(step.detail === undefined ? {} : { actual: step.detail }),
      status: stepState(step.state),
      mandatory: gitWanted,
      at,
    })
  }

  const requirementChecks = checks.filter((check) => check.requirementID !== undefined)
  const coverage = {
    total: needs.length,
    verified: requirementsOf(needs, requirementChecks, "passed"),
    failed: requirementsOf(needs, requirementChecks, "failed"),
    not_run: needs.length - requirementsOf(needs, requirementChecks, "passed") - requirementsOf(needs, requirementChecks, "failed"),
  }
  const findings = findingsOf(input.plan.id, needs, checks)
  const failures = checks.filter((check) => check.status === "failed")
  const missingMandatory = checks.filter(
    (check) => check.mandatory && (check.status === "not_run" || check.status === "blocked"),
  )
  /** A mandatory requirement that is not passing is what stops a full claim, not only a failure. */
  const unproven = requirementChecks.filter((check) => check.mandatory && check.status !== "passed")
  const statuses = input.plan.tasks.map((task) => stateOf(task.id)?.status ?? "pending")
  const completedAll = input.plan.tasks.length > 0 && statuses.every((status) => status === "completed")
  const cancelled =
    input.plan.tasks.length > 0 &&
    statuses.every((status) => status === "cancelled" || status === "interrupted" || status === "skipped")

  const reasons: string[] = []
  if (failures.length > 0) reasons.push(`${failures.length} check${failures.length === 1 ? "" : "s"} failed.`)
  if (missingMandatory.length > 0)
    reasons.push(`${missingMandatory.length} mandatory check${missingMandatory.length === 1 ? "" : "s"} did not run.`)
  if (unproven.length > 0)
    reasons.push(`${unproven.length} mandatory requirement${unproven.length === 1 ? "" : "s"} could not be verified.`)
  if (!completedAll && !cancelled) reasons.push("Not every task completed.")
  if (failures.length === 0 && missingMandatory.length === 0 && completedAll) reasons.push("Every mandatory check passed.")

  const measured: TaskVerification.Decision = cancelled
    ? "cancelled"
    : failures.length > 0
      ? "failed"
      : unproven.length > 0 || missingMandatory.length > 0 || !completedAll
        ? "blocked"
        : coverage.verified === coverage.total
          ? "verified"
          : "partially_verified"

  // The gate is the one place a finished plan is stopped from claiming more than its evidence says: a
  // stopped correction loop or a blocking review finding downgrades the decision and states why.
  const gate = CorrectionReport.completion({
    verification: measured,
    ...(input.correction === undefined ? {} : { state: input.correction }),
    ...(input.review === undefined ? {} : { review: input.review }),
  })
  if (gate.decision !== measured) reasons.push(...gate.reasons)
  const decision = gate.decision

  // At most one correction is requested, and a failed requirement is corrected before a merely
  // unproven one, so the report never proposes redoing passing work.
  const correctable = [
    ...requirementChecks.filter((check) => check.mandatory && check.status === "failed"),
    ...requirementChecks.filter((check) => check.mandatory && check.status === "blocked"),
  ]
  const corrections: TaskVerification.Correction[] =
    failures.length === 0 && correctable.length === 0
      ? []
      : correctable.slice(0, 1).flatMap((check, index) => [
          {
            planID: input.plan.id,
            attempt: index + 1,
            ...(check.requirementID === undefined ? {} : { requirementID: check.requirementID }),
            ...(check.taskID === undefined ? {} : { taskID: check.taskID }),
            action: `Correct the failed requirement and re-run the affected check: ${check.expected}`,
            status: "requested" as const,
            detail: "One automatic correction is allowed before the result is reported as failed.",
            at,
          },
        ])

  return {
    planID: input.plan.id,
    requirements: needs,
    checks,
    findings,
    corrections,
    coverage,
    decision,
    reasons,
    reviewedAt: at,
  }
}

/** A compact, reader-facing summary. States the outcome before any detail. */
export function render(report: TaskVerification.Report): string {
  const lines = [
    "## AI Verification Report",
    "",
    `Requirements: ${report.coverage.verified}/${report.coverage.total} verified`,
    "",
    ...report.checks
      .filter((check) => check.requirementID === undefined)
      .map((check) => `- ${check.method}: ${label(check.status)}${check.actual === undefined ? "" : ` — ${TaskResult.redact(check.actual)}`}`),
    "",
    `Overall: ${report.decision === "verified" ? "VERIFIED" : "NOT VERIFIED"} (${report.decision})`,
  ]
  if (report.findings.length > 0) {
    lines.push("", "Findings:", ...report.findings.map((finding) => `- [${finding.severity}] ${TaskResult.redact(finding.message)}`))
  }
  if (report.corrections.length > 0) {
    lines.push(
      "",
      "Correction limited to one cycle:",
      ...report.corrections.map((correction) => `- ${correction.action} (${correction.status})`),
    )
  }
  return lines.join("\n")
}

/**
 * The one task a correction may be executed for.
 *
 * A report that names a correction wins, because the engine already chose the most important
 * failure. An explicit task is accepted only when a mandatory check for it failed or the report
 * requested a correction for it, so a passing task can never be retried through this path.
 */
export function correctionTarget(report: TaskVerification.Report, taskID?: TaskPlan.TaskID) {
  if (taskID !== undefined) {
    const requested = report.corrections.some((correction) => correction.taskID === taskID)
    const failed = report.checks.some(
      (check) => check.taskID === taskID && check.mandatory && (check.status === "failed" || check.status === "blocked"),
    )
    return requested || failed ? taskID : undefined
  }
  const requested = report.corrections.find((correction) => correction.taskID !== undefined)?.taskID
  if (requested !== undefined) return requested
  return report.checks.find(
    (check) => check.taskID !== undefined && check.mandatory && (check.status === "failed" || check.status === "blocked"),
  )?.taskID
}

const gitStepNames: ReadonlySet<string> = new Set(["commit", "push", "pull_request", "ci", "merge"])

// A build verifier records the command it actually ran, so the report recognises the commands the
// supported build systems declare rather than only the JavaScript ones.
const buildCommand =
  /\b(build|compile|verify|typecheck|tsc|lint|bun run check|mvn|mvnw|gradlew?|cargo|dotnet build|go build|python -m build)\b/i
const securityRequest = /\b(security|secure|auth|permission|sandbox|secret|credential)s?\b/i
const gitRequest = /\b(commit|push|merge|pull request|PR)\b/i

function verificationStatus(status: TaskHistory.VerificationStatus): TaskVerification.Status {
  switch (status) {
    case "passed":
      return "passed"
    case "failed":
      return "failed"
    case "blocked":
      return "blocked"
    case "running":
      return "running"
    case "not_required":
      return "not_applicable"
    default:
      return "not_run"
  }
}

/** Evidence decides the attempt that produced it, so a retry is not failed by the run it replaced. */
function currentAttempt(input: Input): readonly TaskHistory.Evidence[] {
  const attempts = new Map(input.tasks.map((entry) => [entry.task.id, entry.attempts]))
  return input.evidence.filter((item) => {
    const attempt = attempts.get(item.taskID)
    return item.attempt === undefined || attempt === undefined || item.attempt === attempt
  })
}

function aggregateStatus(found: readonly TaskHistory.Evidence[]): TaskVerification.Status {
  if (found.some((item) => item.status === "failed")) return "failed"
  if (found.some((item) => item.status === "not_run")) return "not_run"
  if (found.length === 0) return "not_run"
  return "passed"
}

function stepState(state: TaskHistory.StepState): TaskVerification.Status {
  switch (state) {
    case "pass":
      return "passed"
    case "fail":
      return "failed"
    case "blocked":
      return "blocked"
    default:
      return "not_run"
  }
}

/** How many requirements have a check in a given status; a requirement with no check never counts. */
function requirementsOf(
  needs: readonly TaskVerification.Requirement[],
  checks: readonly TaskVerification.Check[],
  status: TaskVerification.Status,
) {
  return needs.filter((requirement) =>
    checks.some((check) => check.requirementID === requirement.id && check.status === status),
  ).length
}

function findingsOf(
  planID: TaskPlan.ID,
  needs: readonly TaskVerification.Requirement[],
  checks: readonly TaskVerification.Check[],
): readonly TaskVerification.Finding[] {
  const forCheck = checks.flatMap((check, index): TaskVerification.Finding[] => {
    if (check.status === "failed")
      return [
        {
          planID,
          id: `finding-${index + 1}`,
          severity: "error" as const,
          ...(check.requirementID === undefined ? {} : { requirementID: check.requirementID }),
          ...(check.taskID === undefined ? {} : { taskID: check.taskID }),
          message: `${check.method} failed: ${check.expected}${check.actual === undefined ? "" : ` — ${check.actual}`}`,
          ...(check.evidence === undefined ? {} : { evidence: check.evidence }),
        },
      ]
    if (check.mandatory && (check.status === "not_run" || check.status === "blocked"))
      return [
        {
          planID,
          id: `finding-${index + 1}`,
          severity: "warning" as const,
          ...(check.requirementID === undefined ? {} : { requirementID: check.requirementID }),
          ...(check.taskID === undefined ? {} : { taskID: check.taskID }),
          message: `${check.method} did not run: ${check.expected}`,
        },
      ]
    return []
  })
  const uncovered = needs
    .filter((requirement) => requirement.taskID === undefined)
    .map(
      (requirement, index): TaskVerification.Finding => ({
        planID,
        id: `finding-uncovered-${index + 1}`,
        severity: "error",
        requirementID: requirement.id,
        message: `No accepted task covers this request: ${requirement.text}`,
      }),
    )
  return [...uncovered, ...forCheck].slice(0, 20)
}

const normalize = (text: string) =>
  text
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim()

const summary = (found: readonly TaskHistory.Evidence[]) =>
  found.map((item) => `${item.type}:${item.reference} (${item.status})`).join(", ")

function label(status: TaskVerification.Status) {
  return status.replace("_", " ").toUpperCase()
}
