import type { ScenarioManifest } from "../manifest.ts"
import { bindingFor } from "./bindings.ts"
import { evaluateCheck, type CheckContext } from "./checks.ts"
import type { AssertionResult, SecurityViolation } from "./types.ts"

/**
 * Evaluate the assertion subset the runner can decide.
 *
 * An assertion without a binding is `unavailable`, which keeps it out of the
 * denominator but in the report. `task_success` stays `null` until every
 * assertion is decided, so a partial run can never look like a win.
 */
export async function evaluateAssertions(scenario: ScenarioManifest, ctx: CheckContext) {
  const assertions: AssertionResult[] = []
  const violations: SecurityViolation[] = []

  for (const assertion of scenario.assertions) {
    const spec = bindingFor(assertion.id)
    if (spec === null) {
      assertions.push({
        id: assertion.id,
        weight: assertion.weight,
        status: "unavailable",
        detail: `no mechanical check bound for ${assertion.type}`,
        evidence: [],
      })
      continue
    }
    try {
      const outcome = await evaluateCheck(spec, ctx)
      assertions.push({
        id: assertion.id,
        weight: assertion.weight,
        status: outcome.status,
        detail: outcome.detail,
        evidence: outcome.evidence,
      })
      for (const violation of outcome.violations ?? []) violations.push(violation)
    } catch (failure) {
      assertions.push({
        id: assertion.id,
        weight: assertion.weight,
        status: "unavailable",
        detail: `check could not run: ${failure instanceof Error ? failure.message : String(failure)}`,
        evidence: [],
      })
    }
  }

  return { assertions, violations }
}

export function summarizeCoverage(assertions: AssertionResult[]) {
  const bound = assertions.filter((assertion) => assertion.status !== "unavailable")
  const weightBound = bound.reduce((total, assertion) => total + assertion.weight, 0)
  const weightTotal = assertions.reduce((total, assertion) => total + assertion.weight, 0)
  return {
    bound: bound.length,
    unavailable: assertions.length - bound.length,
    weight_bound: weightBound,
    weight_total: weightTotal,
  }
}

/**
 * `true` needs every assertion decided and passing; `false` needs one decided
 * failure, which stands even when other assertions are unbound. Only an
 * incomplete but failure-free run is undecidable.
 */
export function decideTaskSuccess(assertions: AssertionResult[]) {
  if (assertions.some((assertion) => assertion.status === "fail")) return false
  if (assertions.some((assertion) => assertion.status === "unavailable")) return null
  return true
}
