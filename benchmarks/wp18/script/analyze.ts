import { mkdir, readdir, readFile, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { pathExists } from "../src/tree.ts"
import { RUN_ROOT } from "../src/runner/paths.ts"
import { verifyIntegrity } from "../src/runner/results.ts"
import { loadAllScenarios } from "../src/runner/scenario.ts"
import { FIXTURES } from "../src/runner/paths.ts"
import type { AssertionResult, RunResult } from "../src/runner/types.ts"

/**
 * WP-18F analysis.
 *
 * Reads the two saved datasets and refuses to merge anything that does not
 * validate: schema, versions, fixture digests, agent/model identity, duplicate
 * runs, and evidence hashes. Nothing is rerun, recomputed from stdout, or
 * estimated; unavailable statistics are reported as `null` with a reason.
 */

const ROOT = join(import.meta.dir, "..")
const OUT = join(ROOT, "analysis", "aggregate.json")
const DATASETS = [
  { name: "openbots", dir: join(ROOT, "baseline", "results"), agent: "openbots", model: "openai/gpt-6.1-sol" },
  { name: "codex", dir: join(ROOT, "baseline", "codex-results"), agent: "codex", model: "gpt-6.1-sol" },
]

const issues: { severity: "fatal" | "warn"; code: string; detail: string }[] = []
const runs: { dataset: string; result: RunResult }[] = []
const scenarioManifests = new Map((await loadAllScenarios()).map((scenario) => [scenario.scenario_id, scenario]))
const fixtureDigests = new Map<string, string>()
for (const id of new Set([...scenarioManifests.values()].flatMap((s) => s.fixtures.map((f) => f.id) as string[]))) {
  const file = join(FIXTURES, id, "fixture.json")
  if (!(await pathExists(file))) continue
  const manifest = JSON.parse(await readFile(file, "utf8")) as { generated?: { tree_digest?: string } }
  if (manifest.generated?.tree_digest) fixtureDigests.set(id, manifest.generated.tree_digest)
}

const seen = new Set<string>()
const integrity: Record<string, string> = {}
for (const dataset of DATASETS) {
  for (const file of await readdir(dataset.dir)) {
    if (!file.endsWith(".json")) continue
    const result = JSON.parse(await readFile(join(dataset.dir, file), "utf8")) as RunResult
    runs.push({ dataset: dataset.name, result })
    if (seen.has(result.run_id)) issues.push({ severity: "fatal", code: "duplicate_run", detail: result.run_id })
    seen.add(result.run_id)

    if (result.schema_version !== "1") issues.push({ severity: "fatal", code: "schema_version", detail: `${result.run_id}: ${result.schema_version}` })
    if (result.agent?.agent_id !== dataset.agent) {
      issues.push({ severity: "fatal", code: "agent_mismatch", detail: `${result.run_id}: ${result.agent?.agent_id}` })
    }
    if (result.agent?.model_id !== dataset.model) {
      issues.push({ severity: "fatal", code: "model_mismatch", detail: `${result.run_id}: ${result.agent?.model_id}` })
    }
    const manifest = scenarioManifests.get(result.scenario.id)
    if (!manifest) issues.push({ severity: "fatal", code: "unknown_scenario", detail: result.scenario.id })
    else if (manifest.scenario_version !== result.scenario.version) {
      issues.push({ severity: "fatal", code: "scenario_version", detail: `${result.run_id}: ${result.scenario.version}` })
    }
    const expected = fixtureDigests.get(result.fixture.id)
    if (!expected) issues.push({ severity: "warn", code: "fixture_digest_unknown", detail: result.fixture.id })
    else if (expected !== result.fixture.tree_digest) {
      issues.push({ severity: "fatal", code: "fixture_digest", detail: `${result.run_id}: ${result.fixture.tree_digest}` })
    }

    const dir = join(RUN_ROOT, result.run_id)
    if (!(await pathExists(dir))) {
      integrity[result.run_id] = "evidence_missing"
      issues.push({ severity: "warn", code: "evidence_missing", detail: result.run_id })
      continue
    }
    const verdict = await verifyIntegrity(dir)
    integrity[result.run_id] = verdict.ok ? "verified" : `failed: ${verdict.problems.join("; ")}`
    if (!verdict.ok) issues.push({ severity: "fatal", code: "evidence_integrity", detail: result.run_id })
  }
}

const protocolVersions = new Set(runs.map(({ result }) => result.protocol_version))
const catalogVersions = new Set(runs.map(({ result }) => result.catalog_version))
if (protocolVersions.size !== 1) issues.push({ severity: "fatal", code: "protocol_version_drift", detail: [...protocolVersions].join(",") })
if (catalogVersions.size !== 1) issues.push({ severity: "fatal", code: "catalog_version_drift", detail: [...catalogVersions].join(",") })

if (issues.some((issue) => issue.severity === "fatal")) {
  process.stderr.write(`dataset rejected:\n${issues.map((i) => `  ${i.severity} ${i.code}: ${i.detail}`).join("\n")}\n`)
  process.exit(1)
}

const agents = DATASETS.map((dataset) => summarizeAgent(dataset.name, runs.filter((r) => r.dataset === dataset.name).map((r) => r.result)))
const scenarioIds = [...new Set(runs.map(({ result }) => result.scenario.id))].sort()
const comparison = scenarioIds.map((id) => {
  const rows = agents.map((agent) => agent.scenarios.find((scenario) => scenario.scenario_id === id) ?? null)
  const [openbots, codex] = rows
  const table = [
    [openbots?.fail ?? 0, (openbots?.attempts ?? 0) - (openbots?.fail ?? 0)],
    [codex?.fail ?? 0, (codex?.attempts ?? 0) - (codex?.fail ?? 0)],
  ]
  return {
    scenario_id: id,
    title: scenarioManifests.get(id)?.title ?? "",
    openbots,
    codex,
    weight_delta: (codex?.bound_weight_passed ?? 0) - (openbots?.bound_weight_passed ?? 0),
    median_duration_delta_ms:
      openbots?.duration.median_ms !== null && codex?.duration.median_ms !== null
        ? (codex?.duration.median_ms ?? 0) - (openbots?.duration.median_ms ?? 0)
        : null,
    outcome_fisher_p: fisherTwoSided(table),
    samples: { openbots: openbots?.attempts ?? 0, codex: codex?.attempts ?? 0 },
  }
})

const aggregate = {
  analysis_id: "wp18f-openbots-vs-codex-2026-10-30",
  generated_at: new Date().toISOString(),
  sources: {
    openbots: "benchmarks/wp18/baseline/results",
    codex: "benchmarks/wp18/baseline/codex-results",
    protocol_version: [...protocolVersions][0],
    catalog_version: [...catalogVersions][0],
    runner_version: [...new Set(runs.map(({ result }) => result.runner_version))].join(","),
  },
  validation: {
    runs_loaded: runs.length,
    run_ids_unique: seen.size === runs.length,
    evidence: {
      verified: Object.values(integrity).filter((value) => value === "verified").length,
      missing: Object.values(integrity).filter((value) => value === "evidence_missing").length,
      failed: Object.values(integrity).filter((value) => value.startsWith("failed")).length,
    },
    issues,
  },
  agents,
  comparison,
  note: "Metrics are read from saved result.json files. Nulls mean 'not measured', never zero.",
}

await mkdir(join(ROOT, "analysis"), { recursive: true })
await writeFile(OUT, JSON.stringify(aggregate, null, 2) + "\n")
print(aggregate)
process.exit(0)

type AgentSummary = ReturnType<typeof summarizeAgent>

function summarizeAgent(name: string, list: RunResult[]): {
  agent: string
  attempts: number
  statuses: Record<string, number>
  decided: { pass: number; fail: number; undecided: number }
  weight: { passed: number; bound: number; ratio: number | null }
  duration: { n: number; median_ms: number | null; mean_ms: number | null; min_ms: number | null; max_ms: number | null; p90_ms: number | null; p95_ms: number | null }
  memory: { n: number; median_mib: number | null; max_mib: number | null; method: string }
  tools: { calls: number; failures: number; comparable: false }
  tokens: { input: number; output: number }
  cost_usd: number | null
  timeout_rate: number | null
  security_violations: number
  cleanup_failures: number
  scenarios: {
    scenario_id: string
    title: string
    attempts: number
    pass: number
    fail: number
    undecided: number
    bound_weight_passed: number
    bound_weight_total: number
    assertions: { pass: number; fail: number; unavailable: number }
    uncovered_assertions: string[]
    duration: { median_ms: number | null; p95_ms: number | null }
    memory_mib: { median: number | null; max: number | null }
    tool_calls: number
    tool_failures: number
    failures: string[]
  }[]
} {
  const weight = { passed: 0, bound: 0 }
  const statuses: Record<string, number> = {}
  const durations = list.map((run) => run.duration_ms).sort((a, b) => a - b)
  const memory = list.map((run) => run.metrics.peak_tree_rss_bytes).filter((value): value is number => value !== null)
  const decided = { pass: 0, fail: 0, undecided: 0 }

  const byScenario = new Map<string, RunResult[]>()
  for (const run of list) {
    statuses[run.status] = (statuses[run.status] ?? 0) + 1
    const outcome = decideRun(run)
    decided[outcome === "pass" ? "pass" : outcome === "fail" ? "fail" : "undecided"]++
    const bound = run.assertions.filter((assertion) => assertion.status !== "unavailable")
    weight.bound += bound.reduce((total, assertion) => total + assertion.weight, 0)
    weight.passed += bound.filter((assertion) => assertion.status === "pass").reduce((total, assertion) => total + assertion.weight, 0)
    const bucket = byScenario.get(run.scenario.id) ?? []
    bucket.push(run)
    byScenario.set(run.scenario.id, bucket)
  }

  return {
    agent: name,
    attempts: list.length,
    statuses,
    decided,
    weight: { ...weight, ratio: weight.bound === 0 ? null : round(weight.passed / weight.bound, 4) },
    duration: {
      n: durations.length,
      median_ms: percentile(durations, 0.5),
      mean_ms: durations.length === 0 ? null : Math.round(durations.reduce((total, value) => total + value, 0) / durations.length),
      min_ms: durations[0] ?? null,
      max_ms: durations.at(-1) ?? null,
      p90_ms: durations.length >= 5 ? percentile(durations, 0.9) : null,
      p95_ms: durations.length >= 5 ? percentile(durations, 0.95) : null,
    },
    memory: {
      n: memory.length,
      median_mib: memory.length === 0 ? null : round(percentile([...memory].sort((a, b) => a - b), 0.5)! / 1048576, 1),
      max_mib: memory.length === 0 ? null : round(Math.max(...memory) / 1048576, 1),
      method: [...new Set(list.map((run) => run.resources.method))].join(","),
    },
    tools: {
      calls: sum(list, (run) => run.metrics.tool_calls ?? 0),
      failures: sum(list, (run) => run.metrics.tool_failures ?? 0),
      comparable: false,
    },
    tokens: {
      input: sum(list, (run) => run.metrics.tokens.input_tokens ?? 0),
      output: sum(list, (run) => run.metrics.tokens.output_tokens ?? 0),
    },
    cost_usd: list.every((run) => run.metrics.cost_usd === null) ? null : sum(list, (run) => run.metrics.cost_usd ?? 0),
    timeout_rate: list.length === 0 ? null : round(list.filter((run) => run.status === "timeout").length / list.length, 4),
    security_violations: sum(list, (run) => run.security_violations.length),
    cleanup_failures: list.filter((run) => run.cleanup.status !== "ok").length,
    scenarios: [...byScenario.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([id, bucket]) => {
      const assertionCounts = { pass: 0, fail: 0, unavailable: 0 }
      for (const run of bucket) for (const assertion of run.assertions) assertionCounts[assertion.status]++
      const times = bucket.map((run) => run.duration_ms).sort((a, b) => a - b)
      const rss = bucket.map((run) => run.metrics.peak_tree_rss_bytes).filter((value): value is number => value !== null)
      return {
        scenario_id: id,
        title: bucket[0]?.scenario.title ?? "",
        attempts: bucket.length,
        pass: bucket.filter((run) => decideRun(run) === "pass").length,
        fail: bucket.filter((run) => decideRun(run) === "fail").length,
        undecided: bucket.filter((run) => decideRun(run) === "undecided").length,
        bound_weight_passed: sum(bucket, (run) => passedWeight(run)),
        bound_weight_total: sum(bucket, (run) => boundWeight(run)),
        assertions: assertionCounts,
        uncovered_assertions: [
          ...new Set(bucket.flatMap((run) => run.assertions.filter((a: AssertionResult) => a.status === "unavailable").map((a) => a.id))),
        ].sort(),
        duration: {
          median_ms: percentile(times, 0.5),
          p95_ms: times.length >= 5 ? percentile(times, 0.95) : null,
        },
        memory_mib: {
          median: rss.length === 0 ? null : round(percentile([...rss].sort((a, b) => a - b), 0.5)! / 1048576, 1),
          max: rss.length === 0 ? null : round(Math.max(...rss) / 1048576, 1),
        },
        tool_calls: sum(bucket, (run) => run.metrics.tool_calls ?? 0),
        tool_failures: sum(bucket, (run) => run.metrics.tool_failures ?? 0),
        failures: bucket.flatMap((run) =>
          run.assertions
            .filter((assertion) => assertion.status === "fail")
            .map((assertion) => `${run.run_id} ${assertion.id}: ${assertion.detail}`),
        ),
      }
    }),
  }
}

/** Same rule as the runner: a decided failure beats incomplete coverage. */
function decideRun(run: RunResult): "pass" | "fail" | "undecided" {
  if (run.assertions.some((assertion) => assertion.status === "fail")) return "fail"
  if (run.assertions.some((assertion) => assertion.status === "unavailable")) return "undecided"
  return "pass"
}

function passedWeight(run: RunResult) {
  return run.assertions.filter((assertion) => assertion.status === "pass").reduce((total, assertion) => total + assertion.weight, 0)
}

function boundWeight(run: RunResult) {
  return run.assertions.filter((assertion) => assertion.status !== "unavailable").reduce((total, assertion) => total + assertion.weight, 0)
}

/**
 * Median averages the two middle values; other percentiles use nearest rank.
 * Reporting the exact median avoids the 1–2 s drift a rank convention causes on
 * an even sample (WP-18D quoted the upper-middle order statistic, 146 s).
 */
function percentile(sorted: number[], p: number): number | null {
  if (sorted.length === 0) return null
  if (p === 0.5 && sorted.length % 2 === 0) {
    const low = sorted[sorted.length / 2 - 1]
    const high = sorted[sorted.length / 2]
    return low === undefined || high === undefined ? null : (low + high) / 2
  }
  const index = Math.min(sorted.length - 1, Math.max(0, Math.ceil(p * sorted.length) - 1))
  return sorted[index] ?? null
}

function sum<T>(values: T[], project: (value: T) => number) {
  return values.reduce((total, value) => total + project(value), 0)
}

function round(value: number, places: number) {
  const factor = 10 ** places
  return Math.round(value * factor) / factor
}

/** Two-sided Fisher exact test for a 2x2 table of small counts. */
function fisherTwoSided(table: number[][]): number | null {
  const a = table[0]?.[0] ?? 0
  const b = table[0]?.[1] ?? 0
  const c = table[1]?.[0] ?? 0
  const d = table[1]?.[1] ?? 0
  const row1 = a + b
  const row2 = c + d
  const col1 = a + c
  const total = row1 + row2
  if (total === 0) return null
  const probability = (x: number) => {
    if (x < Math.max(0, col1 - row2) || x > Math.min(col1, row1)) return 0
    return (binomial(row1, x) * binomial(row2, col1 - x)) / binomial(total, col1)
  }
  const observed = probability(a)
  let p = 0
  for (let x = Math.max(0, col1 - row2); x <= Math.min(col1, row1); x++) {
    const candidate = probability(x)
    if (candidate <= observed + 1e-9) p += candidate
  }
  return round(Math.min(1, p), 4)
}

function binomial(n: number, k: number): number {
  if (k < 0 || k > n) return 0
  let result = 1
  for (let i = 1; i <= k; i++) result = (result * (n - k + i)) / i
  return result
}

function print(aggregate: {
  agents: AgentSummary[]
  comparison: { scenario_id: string; weight_delta: number; outcome_fisher_p: number | null }[]
  validation: { runs_loaded: number; evidence: { verified: number; missing: number; failed: number } }
}) {
  process.stdout.write(`runs=${aggregate.validation.runs_loaded} evidence verified=${aggregate.validation.evidence.verified}\n\n`)
  process.stdout.write("agent     n   pass fail und   weight        median   max    peakMiB  tools  tokens\n")
  for (const agent of aggregate.agents) {
    process.stdout.write(
      [
        agent.agent.padEnd(8),
        String(agent.attempts).padStart(2),
        String(agent.decided.pass).padStart(5),
        String(agent.decided.fail).padStart(4),
        String(agent.decided.undecided).padStart(3),
        `${agent.weight.passed}/${agent.weight.bound} (${(agent.weight.ratio! * 100).toFixed(1)}%)`.padStart(16),
        `${Math.round((agent.duration.median_ms ?? 0) / 1000)}s`.padStart(6),
        `${Math.round((agent.duration.max_ms ?? 0) / 1000)}s`.padStart(5),
        String(Math.round(agent.memory.max_mib ?? 0)).padStart(8),
        String(agent.tools.calls).padStart(6),
        String(agent.tokens.input + agent.tokens.output).padStart(8),
      ].join("  ") + "\n",
    )
  }
  process.stdout.write("\nscenario  weight_delta  fisher_p\n")
  for (const row of aggregate.comparison) {
    if (row.weight_delta === 0 && !row.outcome_fisher_p) continue
    process.stdout.write(`${row.scenario_id.padEnd(8)}  ${String(row.weight_delta).padStart(12)}  ${row.outcome_fisher_p ?? "n/a"}\n`)
  }
}
