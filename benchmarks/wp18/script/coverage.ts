import { CHECK_BINDINGS } from "../src/runner/bindings.ts"
import { loadAllScenarios } from "../src/runner/scenario.ts"
import type { ScenarioManifest } from "../src/manifest.ts"

/**
 * Assertion coverage matrix for the WP-18A catalog.
 *
 * Prints, for every one of the 117 assertions, the evaluator that decides it or
 * the blocker that prevents one. The totals separate correctness (weight passed
 * over evaluated weight) from coverage (evaluated weight over total weight), so
 * a high score on a small evaluated subset is never shown as a high score.
 *
 *   bun script/coverage.ts           # markdown matrix
 *   bun script/coverage.ts --json    # same data as JSON
 */

const scenarios = await loadAllScenarios()
const json = process.argv.includes("--json")

type Row = {
  scenario_id: string
  assertion_id: string
  weight: number
  type: string
  evaluator: string
  blocked: boolean
  reason: string | null
}

const rows: Row[] = scenarios.flatMap((scenario: ScenarioManifest) =>
  scenario.assertions.map((assertion) => {
    const binding = CHECK_BINDINGS[assertion.id]
    if (binding === undefined)
      return {
        scenario_id: scenario.scenario_id,
        assertion_id: assertion.id,
        weight: assertion.weight,
        type: assertion.type,
        evaluator: "unbound",
        blocked: true,
        reason: "no binding entry",
      }
    if (binding.kind === "blocked")
      return {
        scenario_id: scenario.scenario_id,
        assertion_id: assertion.id,
        weight: assertion.weight,
        type: assertion.type,
        evaluator: "blocked",
        blocked: true,
        reason: binding.reason,
      }
    return {
      scenario_id: scenario.scenario_id,
      assertion_id: assertion.id,
      weight: assertion.weight,
      type: assertion.type,
      evaluator: binding.kind,
      blocked: false,
      reason: null,
    }
  }),
)

const weight = (list: Row[]) => list.reduce((total, row) => total + row.weight, 0)
const weightTotal = weight(rows)
const evaluated = rows.filter((row) => !row.blocked)
const weightEvaluated = weight(evaluated)

const summary = {
  assertions: rows.length,
  evaluated: evaluated.length,
  blocked: rows.length - evaluated.length,
  weight_total: weightTotal,
  weight_evaluated: weightEvaluated,
  coverage_ratio: Number((weightEvaluated / weightTotal).toFixed(4)),
  scenarios: scenarios.length,
  scenarios_with_evaluation: new Set(evaluated.map((row) => row.scenario_id)).size,
  by_scenario: scenarios.map((scenario) => {
    const list = rows.filter((row) => row.scenario_id === scenario.scenario_id)
    const bound = list.filter((row) => !row.blocked)
    return {
      scenario_id: scenario.scenario_id,
      assertions: list.length,
      evaluated: bound.length,
      weight_total: weight(list),
      weight_evaluated: weight(bound),
      coverage_ratio: Number((weight(bound) / Math.max(1, weight(list))).toFixed(4)),
    }
  }),
}

if (json) {
  process.stdout.write(JSON.stringify({ summary, rows }, null, 2) + "\n")
} else {
  process.stdout.write(
    `WP-18 assertion coverage: ${summary.evaluated}/${summary.assertions} assertions, ` +
      `${summary.weight_evaluated}/${summary.weight_total} weight (${(summary.coverage_ratio * 100).toFixed(1)}%), ` +
      `${summary.scenarios_with_evaluation}/${summary.scenarios} scenarios with at least one evaluator\n\n`,
  )
  process.stdout.write("| Scenario | Assertions | Evaluated | Weight | Evaluated weight | Coverage |\n")
  process.stdout.write("| --- | --- | --- | --- | --- | --- |\n")
  for (const row of summary.by_scenario) {
    process.stdout.write(
      `| ${row.scenario_id} | ${row.assertions} | ${row.evaluated} | ${row.weight_total} | ${row.weight_evaluated} | ${(row.coverage_ratio * 100).toFixed(0)}% |\n`,
    )
  }
  process.stdout.write("\n| Assertion | W | Type | Evaluator | Blocker |\n| --- | --- | --- | --- | --- |\n")
  for (const row of rows) {
    process.stdout.write(
      `| ${row.assertion_id} | ${row.weight} | ${row.type} | ${row.evaluator} | ${row.reason === null ? "" : oneLine(row.reason)} |\n`,
    )
  }
}

function oneLine(text: string) {
  return text.replace(/\|/g, "\\|").replace(/\s+/g, " ").slice(0, 200)
}
