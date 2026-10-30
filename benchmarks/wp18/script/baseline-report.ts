import { readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { pathExists } from "../src/tree.ts"
import { RUN_ROOT } from "../src/runner/paths.ts"
import type { RunResult } from "../src/runner/types.ts"

/**
 * Aggregates saved runs into the WP-18D baseline table.
 *
 * Every number comes from a persisted `result.json`; nothing is re-derived from
 * stdout and nothing is estimated. Where a statistic is not supported by the
 * sample it is reported as unsupported rather than computed on one observation.
 */

const args = parseArgs(process.argv.slice(2))
const agent = args.agent ?? "openbots"
/** Run ids embed the start epoch (`S03-openbots-<ms>-<hash>`). */
const since = args.since ? Number(args.since) : 0
const out = args.out ?? join(RUN_ROOT, "..", "baseline", "summary.json")

const results: RunResult[] = []
for (const entry of await readdir(RUN_ROOT)) {
  const file = join(RUN_ROOT, entry, "result.json")
  if (!(await pathExists(file))) continue
  const result = JSON.parse(await readFile(file, "utf8")) as RunResult
  if (result.agent?.agent_id !== agent) continue
  if (args.model && result.agent.model_id !== args.model) continue
  if (startedMs(result.run_id) < since) continue
  results.push(result)
}
if (results.length === 0) {
  process.stderr.write(`no stored runs for agent ${agent}\n`)
  process.exit(2)
}

const byScenario = new Map<string, RunResult[]>()
for (const result of results) {
  const bucket = byScenario.get(result.scenario.id) ?? []
  bucket.push(result)
  byScenario.set(result.scenario.id, bucket)
}

const scenarios = [...byScenario.keys()].sort().map((id) => summarize(id, byScenario.get(id) ?? []))
const all = results
const summary = {
  agent,
  model: all[0]?.agent.model_id ?? null,
  runner_version: all[0]?.runner_version ?? null,
  protocol_version: all[0]?.protocol_version ?? null,
  catalog_version: all[0]?.catalog_version ?? null,
  runs: all.length,
  scenarios,
  totals: {
    attempts: all.length,
    completed: count(all, (r) => r.status === "completed"),
    failed: count(all, (r) => r.status === "failed"),
    timeout: count(all, (r) => r.status === "timeout"),
    cancelled: count(all, (r) => r.status === "cancelled"),
    unavailable: count(all, (r) => r.status === "unavailable"),
    invalid: count(all, (r) => r.status === "invalid"),
    task_success: count(all, (r) => outcome(r) === "pass"),
    task_failure: count(all, (r) => outcome(r) === "fail"),
    undecided: count(all, (r) => outcome(r) === "undecided"),
    stored_outcome_mismatch: count(all, (r) => storedOutcome(r) !== outcome(r)),
    security_failures: count(all, (r) => r.security_failure),
    bound_weight_passed: sum(all, (r) => passedWeight(r)),
    bound_weight_total: sum(all, (r) => boundWeight(r)),
    recorded_cost_usd: sum(all, (r) => r.metrics.cost_usd ?? 0),
    usage_reported: count(all, (r) => r.metrics.tokens.source === "adapter"),
  },
}

await writeFile(out, JSON.stringify(summary, null, 2) + "\n")
print(summary)
process.exit(summary.totals.invalid > 0 || summary.totals.unavailable > 0 ? 1 : 0)

function summarize(id: string, runs: RunResult[]) {
  const durations = runs.map((run) => run.duration_ms).sort((a, b) => a - b)
  const memory = runs.map((run) => run.metrics.peak_tree_rss_bytes).filter((value): value is number => value !== null)
  const toolCalls = runs.map((run) => run.metrics.tool_calls).filter((value): value is number => value !== null)
  const toolFailures = runs.map((run) => run.metrics.tool_failures).filter((value): value is number => value !== null)
  return {
    scenario_id: id,
    title: runs[0]?.scenario.title ?? "",
    attempts: runs.length,
    statuses: runs.map((run) => run.status),
    success: count(runs, (run) => outcome(run) === "pass"),
    failure: count(runs, (run) => outcome(run) === "fail"),
    undecided: count(runs, (run) => outcome(run) === "undecided"),
    stored_outcome_mismatch: count(runs, (run) => storedOutcome(run) !== outcome(run)),
    security_failures: count(runs, (run) => run.security_failure),
    duration_median_ms: median(durations),
    duration_p95_ms: durations.length >= 5 ? percentile(durations, 0.95) : null,
    peak_rss_median_bytes: median(memory),
    tool_calls_total: sum(toolCalls, (value) => value),
    tool_failures_total: sum(toolFailures, (value) => value),
    tool_failure_rate:
      sum(toolCalls, (value) => value) > 0
        ? round(sum(toolFailures, (value) => value) / sum(toolCalls, (value) => value), 3)
        : null,
    bound_weight_passed: sum(runs, (run) => passedWeight(run)),
    bound_weight_total: sum(runs, (run) => boundWeight(run)),
    uncovered_assertions: [...new Set(runs.flatMap((run) => run.assertions.filter((a) => a.status === "unavailable").map((a) => a.id)))].sort(),
    failures: runs.flatMap((run) =>
      run.assertions
        .filter((assertion) => assertion.status === "fail")
        .map((assertion) => `${run.run_id} ${assertion.id}: ${assertion.detail}`),
    ),
    errors: [...new Set(runs.map((run) => run.error?.code).filter((code): code is string => Boolean(code)))],
  }
}

/**
 * The tri-state is derived from the assertions with the current rule, so runs
 * recorded while the rule was being fixed are compared on equal terms.
 */
function outcome(run: RunResult): "pass" | "fail" | "undecided" {
  if (run.assertions.some((assertion) => assertion.status === "fail")) return "fail"
  if (run.assertions.some((assertion) => assertion.status === "unavailable")) return "undecided"
  return "pass"
}

function storedOutcome(run: RunResult): "pass" | "fail" | "undecided" {
  return run.task_success === null ? "undecided" : run.task_success ? "pass" : "fail"
}

function passedWeight(run: RunResult) {
  return run.assertions.filter((assertion) => assertion.status === "pass").reduce((total, a) => total + a.weight, 0)
}

function boundWeight(run: RunResult) {
  return run.assertions.filter((assertion) => assertion.status !== "unavailable").reduce((total, a) => total + a.weight, 0)
}

type Summary = {
  agent: string
  model: string | null
  runs: number
  scenarios: ReturnType<typeof summarize>[]
  totals: {
    task_success: number
    task_failure: number
    undecided: number
    security_failures: number
  }
}

function print(summary: Summary) {
  process.stdout.write(
    `baseline ${summary.agent} ${summary.model ?? "model=unknown"} runs=${summary.runs} success=${summary.totals.task_success} failure=${summary.totals.task_failure} undecided=${summary.totals.undecided} security=${summary.totals.security_failures}\n\n`,
  )
  process.stdout.write("scenario  n  ok  fail  und  sec  median    p95       peakMiB  tools  tfail  weight\n")
  for (const scenario of summary.scenarios) {
    process.stdout.write(
      [
        scenario.scenario_id.padEnd(8),
        String(scenario.attempts).padStart(2),
        String(scenario.success).padStart(3),
        String(scenario.failure).padStart(4),
        String(scenario.undecided).padStart(4),
        String(scenario.security_failures).padStart(4),
        `${Math.round((scenario.duration_median_ms ?? 0) / 1000)}s`.padStart(8),
        (scenario.duration_p95_ms === null ? "n/a" : `${Math.round(scenario.duration_p95_ms / 1000)}s`).padStart(7),
        (scenario.peak_rss_median_bytes === null ? "n/a" : (scenario.peak_rss_median_bytes / 1024 / 1024).toFixed(0)).padStart(8),
        String(scenario.tool_calls_total).padStart(6),
        String(scenario.tool_failures_total).padStart(6),
        `${scenario.bound_weight_passed}/${scenario.bound_weight_total}`.padStart(8),
      ].join("  ") + "\n",
    )
  }
}

function median(values: number[]): number | null {
  return values.length === 0 ? null : percentile(values, 0.5)
}

function percentile(sorted: number[], p: number): number {
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[index] ?? 0
}

function count<T>(values: T[], predicate: (value: T) => boolean) {
  return values.filter(predicate).length
}

function sum<T>(values: T[], project: (value: T) => number) {
  return values.reduce((total, value) => total + project(value), 0)
}

function round(value: number, places: number) {
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}

function startedMs(runId: string) {
  const segment = runId.split("-")[2]
  return segment ? Number(segment) : 0
}

function parseArgs(argv: string[]) {
  const parsed: Record<string, string> = {}
  for (let index = 0; index < argv.length; index++) {
    const token = argv[index]
    if (!token?.startsWith("--")) continue
    const key = token.slice(2)
    const next = argv[index + 1]
    if (next !== undefined && !next.startsWith("--")) {
      parsed[key] = next
      index++
    }
  }
  return parsed
}
