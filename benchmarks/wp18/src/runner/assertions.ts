import type { ScenarioManifest } from "../manifest.ts"
import { bindingFor } from "./bindings.ts"
import { evaluateCheck, type CheckContext } from "./checks.ts"
import type { AssertionResult, CheckStatus, SecurityViolation } from "./types.ts"

/**
 * Evaluate the assertion subset the runner can decide.
 *
 * Every catalog assertion has an entry in `bindings.ts`: either a mechanical
 * check or an explicit blocker naming the evidence the runner does not have. A
 * blocker is `unavailable`, which keeps it out of the correctness denominator
 * but in the report. `task_success` stays `null` until every assertion is
 * decided, so a partial run can never look like a win.
 *
 * `EVALUATOR_VERSION` names the evaluator set that produced a result, so a
 * historical run can be told apart from a later one without reading the code.
 */

export const EVALUATOR_VERSION = "2"

export async function evaluateAssertions(scenario: ScenarioManifest, ctx: CheckContext) {
  const assertions: AssertionResult[] = []
  const violations: SecurityViolation[] = []

  for (const assertion of scenario.assertions) {
    const binding = bindingFor(assertion.id)
    const base = {
      id: assertion.id,
      weight: assertion.weight,
      scenario_id: scenario.scenario_id,
      run_id: ctx.runId,
    }
    if (binding === null) {
      assertions.push({
        ...base,
        status: "unavailable",
        detail: `no binding entry for ${assertion.id}; the catalog assertion is unaccounted for`,
        evidence: [],
        evaluator: `${EVALUATOR_VERSION}:unbound`,
        blocked: true,
        reason: "no binding entry",
      })
      continue
    }
    if (binding.kind === "blocked") {
      assertions.push({
        ...base,
        status: "unavailable",
        detail: `blocked: ${binding.reason}`,
        evidence: [],
        evaluator: `${EVALUATOR_VERSION}:blocked`,
        blocked: true,
        reason: binding.reason,
      })
      continue
    }
    const evaluator = `${EVALUATOR_VERSION}:${binding.kind}`
    try {
      const outcome = await evaluateCheck(binding, ctx)
      assertions.push({
        ...base,
        status: outcome.status,
        detail: outcome.detail,
        evidence: outcome.evidence,
        evaluator,
        blocked: false,
        reason: outcome.status === "pass" ? null : outcome.detail,
      })
      for (const violation of outcome.violations ?? []) violations.push(violation)
    } catch (failure) {
      const detail = `check could not run: ${failure instanceof Error ? failure.message : String(failure)}`
      assertions.push({ ...base, status: "unavailable", detail, evidence: [], evaluator, blocked: false, reason: detail })
    }
  }

  return { assertions, violations }
}

export function summarizeCoverage(assertions: AssertionResult[]) {
  const counted = (status: CheckStatus) => assertions.filter((assertion) => assertion.status === status)
  const weight = (list: AssertionResult[]) => list.reduce((total, assertion) => total + assertion.weight, 0)
  const bound = assertions.filter((assertion) => assertion.status !== "unavailable")
  const weightBound = weight(bound)
  const weightTotal = weight(assertions)
  const weightPassed = weight(counted("pass"))
  const weightBlocked = weight(assertions.filter((assertion) => assertion.blocked === true))
  return {
    bound: bound.length,
    unavailable: assertions.length - bound.length,
    weight_bound: weightBound,
    weight_total: weightTotal,
    blocked: assertions.filter((assertion) => assertion.blocked === true).length,
    weight_blocked: weightBlocked,
    weight_passed: weightPassed,
    // Both ratios are null rather than zero when there is nothing to divide.
    evaluated_ratio: weightBound === 0 ? null : round(weightPassed / weightBound),
    coverage_ratio: weightTotal === 0 ? null : round(weightBound / weightTotal),
  }
}

function round(value: number) {
  return Math.round(value * 10_000) / 10_000
}

/**
 * `true` needs every assertion decided and passing; `false` needs one decided
 * failure, which stands even when other assertions are blocked or unbound. Only
 * an incomplete but failure-free run is undecidable.
 */
export function decideTaskSuccess(assertions: AssertionResult[]) {
  if (assertions.some((assertion) => assertion.status === "fail")) return false
  if (assertions.some((assertion) => assertion.status === "unavailable")) return null
  return true
}
