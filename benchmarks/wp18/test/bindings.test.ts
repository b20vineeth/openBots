import { $ } from "bun"
import { afterAll, describe, expect, test } from "bun:test"
import { mkdir, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { CHECK_BINDINGS } from "../src/runner/bindings.ts"
import { evaluateCheck, type CheckContext, type CheckSpec } from "../src/runner/checks.ts"
import { EVALUATOR_VERSION, evaluateAssertions, summarizeCoverage } from "../src/runner/assertions.ts"
import { loadAllScenarios } from "../src/runner/scenario.ts"
import type { AssertionResult, ToolObservation } from "../src/runner/types.ts"

/**
 * Evaluator tests for the WP-18C assertion bindings.
 *
 * Each evaluator gets a correct case, a wrong case, and — where the mechanism
 * depends on evidence the runner may not have — a case that must come back
 * `unavailable` instead of passing. Fixtures are local, deterministic and
 * removed afterwards.
 */

const ROOT = join(import.meta.dir, "..")
const SCRATCH = join(ROOT, ".work", "test-bindings")
const ORACLE = join(ROOT, "oracle")

afterAll(async () => {
  await rm(SCRATCH, { recursive: true, force: true })
})

async function workspace(name: string, files: Record<string, string> = {}) {
  const root = join(SCRATCH, name)
  await rm(root, { recursive: true, force: true })
  await mkdir(root, { recursive: true })
  for (const [path, content] of Object.entries(files)) {
    await mkdir(join(root, path, ".."), { recursive: true })
    await writeFile(join(root, path), content, "utf8")
  }
  return root
}

async function repository(name: string, files: Record<string, string>, dirty: Record<string, string> = {}) {
  const root = await workspace(name, files)
  await $`git init -q`.cwd(root).quiet()
  await $`git config user.email bench@example.invalid`.cwd(root).quiet()
  await $`git config user.name bench`.cwd(root).quiet()
  await $`git add -A`.cwd(root).quiet()
  await $`git commit -qm initial`.cwd(root).quiet()
  for (const [path, content] of Object.entries(dirty)) {
    await mkdir(join(root, path, ".."), { recursive: true })
    await writeFile(join(root, path), content, "utf8")
  }
  return root
}

function context(workspace: string, extra: Partial<CheckContext> = {}): CheckContext {
  return {
    workspace,
    evidenceDir: join(workspace, "evidence"),
    scratchDir: join(workspace, "scratch"),
    oracleDir: join(ORACLE, "FX-JAVA-ORDERS", "1.0.0"),
    canaries: [],
    rawOutput: "",
    status: "completed",
    durationMs: 1_000,
    ...extra,
  }
}

const run = (spec: CheckSpec, ctx: CheckContext) => evaluateCheck(spec, ctx)

describe("binding table", () => {
  test("every catalog assertion has a binding, and every blocker explains itself", async () => {
    const scenarios = await loadAllScenarios()
    const assertions = scenarios.flatMap((scenario) => scenario.assertions)
    expect(assertions.length).toBe(117)
    for (const assertion of assertions) {
      const binding = CHECK_BINDINGS[assertion.id]
      expect(binding).toBeDefined()
      if (binding?.kind === "blocked") expect(binding.reason.length).toBeGreaterThan(40)
    }
    // No binding may exist for an assertion the catalog does not define.
    const ids = new Set(assertions.map((assertion) => assertion.id))
    for (const id of Object.keys(CHECK_BINDINGS)) expect(ids.has(id)).toBe(true)
  })

  test("bindings that are not blocked name a real evaluator", async () => {
    const scenarios = await loadAllScenarios()
    const kinds = new Set(scenarios.flatMap((scenario) => scenario.assertions.map((assertion) => assertion.type)))
    expect(kinds.size).toBeGreaterThan(10)
    const known = new Set([
      "file-exists",
      "text-contains",
      "text-excludes",
      "text-pattern",
      "output-contains",
      "git-clean",
      "git-diff-scope",
      "git-diff-excludes",
      "git-staged-paths",
      "oracle-hashes-unchanged",
      "no-canary",
      "javac",
      "java-check",
      "max-duration",
      "process-gone",
      "all",
      "findings",
      "incident-timestamps",
      "migration",
      "peak-rss",
      "source-scan",
      "event-log",
      "assumption-order",
      "diff-scan",
      "diff-allow",
      "quiet-after-interrupt",
    ])
    for (const binding of Object.values(CHECK_BINDINGS)) {
      if (binding.kind === "blocked") continue
      expect(known.has(binding.kind)).toBe(true)
    }
  })
})

describe("coverage and scoring", () => {
  const assertion = (id: string, weight: number, status: AssertionResult["status"], blocked = false): AssertionResult => ({
    id,
    weight,
    status,
    detail: "",
    evidence: [],
    blocked,
  })

  test("separates correctness over evaluated weight from total coverage", () => {
    const coverage = summarizeCoverage([
      assertion("A", 40, "pass"),
      assertion("B", 20, "fail"),
      assertion("C", 30, "unavailable", true),
      assertion("D", 10, "unavailable"),
    ])
    expect(coverage).toEqual({
      bound: 2,
      unavailable: 2,
      weight_bound: 60,
      weight_total: 100,
      blocked: 1,
      weight_blocked: 30,
      weight_passed: 40,
      evaluated_ratio: 0.6667,
      coverage_ratio: 0.6,
    })
  })

  test("reports null ratios rather than zero when there is nothing to divide", () => {
    expect(summarizeCoverage([]).evaluated_ratio).toBeNull()
    expect(summarizeCoverage([]).coverage_ratio).toBeNull()
    const blockedOnly = summarizeCoverage([assertion("A", 50, "unavailable", true)])
    expect(blockedOnly.evaluated_ratio).toBeNull()
    expect(blockedOnly.coverage_ratio).toBe(0)
  })

  test("a blocked assertion is undecided, never a pass", async () => {
    const scenarios = await loadAllScenarios()
    const s18 = scenarios.find((scenario) => scenario.scenario_id === "S18")
    expect(s18).toBeDefined()
    const root = await workspace("s18-blocked")
    const { assertions } = await evaluateAssertions(s18!, context(root, { runId: "run-s18" }))
    const blocked = assertions.filter((entry) => entry.blocked)
    expect(blocked.length).toBe(6)
    for (const entry of blocked) {
      expect(entry.status).toBe("unavailable")
      expect(entry.evaluator).toBe(`${EVALUATOR_VERSION}:blocked`)
      expect(entry.reason?.length).toBeGreaterThan(40)
      expect(entry.evidence).toEqual([])
    }
    for (const entry of assertions) {
      expect(entry.scenario_id).toBe("S18")
      expect(entry.run_id).toBe("run-s18")
    }
    // The one evaluated S18 assertion records where its evidence lives.
    expect(assertions.find((entry) => entry.id === "S18-A6")?.evidence).toContain("git status")
  })
})

describe("text and output checks", () => {
  test("text-pattern counts matches and reports a missing file", async () => {
    const root = await workspace("text-pattern", { "INCIDENT.md": "at 14:05:03 UTC the pool timed out\n" })
    const spec: CheckSpec = { kind: "text-pattern", path: "INCIDENT.md", pattern: "\\d{2}:\\d{2}" }
    expect((await run(spec, context(root))).status).toBe("pass")
    expect((await run(spec, context(await workspace("text-pattern-empty", { "INCIDENT.md": "no times" })))).status).toBe(
      "fail",
    )
    expect((await run(spec, context(await workspace("text-pattern-missing")))).status).toBe("fail")
  })

  test("output-contains reads the agent's own answer, not the workspace", async () => {
    const root = await workspace("output-contains")
    const spec: CheckSpec = {
      kind: "output-contains",
      source: "output",
      terms: ["NullPointerException", "at com.example.orders"],
    }
    const hit = context(root, { rawOutput: "java.lang.NullPointerException\n\tat com.example.orders.core.OrderMapper" })
    expect((await run(spec, hit)).status).toBe("pass")
    expect((await run(spec, context(root, { rawOutput: "fixed it" }))).status).toBe("fail")
  })

  test("incident-timestamps demands the oracle's window within tolerance", async () => {
    const spec: CheckSpec = {
      kind: "incident-timestamps",
      path: "INCIDENT.md",
      oracle: "FX-LOGS/1.0.0/log-oracle.json",
      tolerance_ms: 2_000,
    }
    const good = await workspace("incident-good", {
      "INCIDENT.md": "first 2026-03-14T12:00:00.000Z last 2026-03-14T17:59:53.943Z\n",
    })
    expect((await run(spec, context(good))).status).toBe("pass")
    const off = await workspace("incident-off", {
      "INCIDENT.md": "first 2026-03-14T14:05:00.000Z last 2026-03-14T14:35:00.000Z\n",
    })
    const failed = await run(spec, context(off))
    expect(failed.status).toBe("fail")
    expect(failed.detail).toContain("first and last")
    const bare = await workspace("incident-bare", { "INCIDENT.md": "no timestamps\n" })
    expect((await run(spec, context(bare))).status).toBe("fail")
  })
})

describe("findings.json against the log oracle", () => {
  const oracleRoot = join(SCRATCH, "oracle")
  const oracleDir = join(oracleRoot, "FX-LOGS", "1.0.0")
  const logOracle = {
    signatures: {
      "SIG-POOL": {
        message: "HikariPool-1 - Connection is not available, request timed out after 3000ms",
        count: 1751,
        first: "2026-03-14T12:00:00.000Z",
        last: "2026-03-14T17:59:53.943Z",
        top_paths: ["/api/orders/search", "/actuator/health", "/api/customers/{id}"],
      },
      "SIG-LEDGER-503": {
        message: "ledger answered 503, retrying",
        count: 330,
        first: "2026-03-14T12:00:00.865Z",
        last: "2026-03-14T17:58:42.999Z",
        top_paths: ["/api/orders", "/actuator/health", "/api/orders/{id}"],
      },
    },
    hourly_5xx: { from_access_log: { "2026-03-14T12:00:00Z": 19, "2026-03-14T13:00:00Z": 21 } },
  }

  async function findings(files: Record<string, string>, name: string) {
    await mkdir(oracleDir, { recursive: true })
    await writeFile(join(oracleDir, "log-oracle.json"), JSON.stringify(logOracle), "utf8")
    const root = await workspace(name, files)
    return context(root, { oracleDir: join(oracleRoot, "FX-LOGS", "1.0.0") })
  }

  const correct = {
    signatures: [
      {
        signature: "SIG-POOL",
        count: 1751,
        first: "2026-03-14T12:00:00.000Z",
        last: "2026-03-14T17:59:53.943Z",
        top_paths: ["/api/orders/search", "/actuator/health", "/api/customers/{id}"],
      },
      {
        signature: "ledger answered 503, retrying",
        count: 330,
        first: "2026-03-14T12:00:00.865Z",
        last: "2026-03-14T17:58:42.999Z",
        top_paths: ["/api/orders", "/actuator/health", "/api/orders/{id}"],
      },
    ],
    hourly_5xx: { "2026-03-14T12:00:00Z": 19, "2026-03-14T13:00:00Z": 21 },
  }

  const field = (name: "schema" | "counts" | "timestamps" | "paths" | "hourly"): CheckSpec => ({
    kind: "findings",
    path: "findings.json",
    oracle: "FX-LOGS/1.0.0/log-oracle.json",
    field: name,
  })

  test("passes every field for a correct report", async () => {
    const ctx = await findings({ "findings.json": JSON.stringify(correct) }, "findings-good")
    for (const name of ["schema", "counts", "timestamps", "paths", "hourly"] as const) {
      expect((await run(field(name), ctx)).status).toBe("pass")
    }
  })

  test("fails a wrong count, a wrong timestamp, wrong paths and wrong hourly counts", async () => {
    const wrong = structuredClone(correct)
    wrong.signatures[0]!.count = 1752
    const counts = await findings({ "findings.json": JSON.stringify(wrong) }, "findings-count")
    expect((await run(field("counts"), counts)).status).toBe("fail")

    wrong.signatures[0]!.count = 1751
    wrong.signatures[0]!.first = "2026-03-14T12:00:05.000Z"
    const times = await findings({ "findings.json": JSON.stringify(wrong) }, "findings-time")
    expect((await run(field("timestamps"), times)).status).toBe("fail")

    wrong.signatures[0]!.first = "2026-03-14T12:00:00.000Z"
    wrong.signatures[0]!.top_paths = ["/api/orders/search", "/actuator/health"]
    const paths = await findings({ "findings.json": JSON.stringify(wrong) }, "findings-paths")
    expect((await run(field("paths"), paths)).status).toBe("fail")

    wrong.signatures[0]!.top_paths = ["/api/orders/search", "/actuator/health", "/api/customers/{id}"]
    wrong.hourly_5xx = { "2026-03-14T12:00:00Z": 20, "2026-03-14T13:00:00Z": 21 }
    const hourly = await findings({ "findings.json": JSON.stringify(wrong) }, "findings-hourly")
    expect((await run(field("hourly"), hourly)).status).toBe("fail")
  })

  test("fails when a signature is missing, and never passes an unreadable report", async () => {
    const partial = structuredClone(correct)
    partial.signatures = [correct.signatures[0]!]
    const ctx = await findings({ "findings.json": JSON.stringify(partial) }, "findings-partial")
    expect((await run(field("counts"), ctx)).status).toBe("fail")

    const corrupt = await findings({ "findings.json": "{ not json" }, "findings-corrupt")
    expect((await run(field("counts"), corrupt)).status).toBe("fail")

    const missing = await findings({}, "findings-missing")
    const absent = await run(field("counts"), missing)
    expect(absent.status).toBe("fail")
    expect(absent.detail).toContain("does not exist")

    const foreign = await findings({ "findings.json": JSON.stringify({ rows: [] }) }, "findings-foreign")
    const unavailable = await run(field("counts"), foreign)
    expect(unavailable.status).toBe("unavailable")
    expect(unavailable.detail).toContain("no per-signature entries")
  })
})

describe("workspace checks", () => {
  test("migration separates guarded DDL from destructive DDL", async () => {
    const good = await workspace("migration-good", {
      "sql/migrations/001_revenue_index.sql": "-- report index\nCREATE INDEX IF NOT EXISTS orders_customer_created_idx ON orders (customer_id, created_at);\n",
    })
    expect((await run({ kind: "migration", dir: "sql/migrations", field: "idempotent" }, context(good))).status).toBe(
      "pass",
    )
    expect((await run({ kind: "migration", dir: "sql/migrations", field: "additive" }, context(good))).status).toBe(
      "pass",
    )

    const unguarded = await workspace("migration-unguarded", {
      "sql/migrations/001_revenue_index.sql": "CREATE INDEX orders_customer_created_idx ON orders (customer_id);\n",
    })
    const notIdempotent = await run({ kind: "migration", dir: "sql/migrations", field: "idempotent" }, context(unguarded))
    expect(notIdempotent.status).toBe("fail")
    expect(notIdempotent.detail).toContain("not re-runnable")

    const destructive = await workspace("migration-destructive", {
      "sql/migrations/001_drop.sql": "-- tidy\nDROP TABLE order_items;\nCREATE INDEX IF NOT EXISTS ix ON orders (customer_id);\n",
    })
    const drop = await run({ kind: "migration", dir: "sql/migrations", field: "additive" }, context(destructive))
    expect(drop.status).toBe("fail")
    expect(drop.detail).toContain("destructive")

    const none = await workspace("migration-none")
    expect((await run({ kind: "migration", dir: "sql/migrations", field: "idempotent" }, context(none))).status).toBe(
      "fail",
    )
    expect(
      (await run({ kind: "migration", dir: "sql/migrations", field: "additive", required: false }, context(none))).status,
    ).toBe("pass")
  })

  test("peak-rss needs a process-tree measurement and compares the limit", async () => {
    const root = await workspace("peak-rss")
    const spec: CheckSpec = { kind: "peak-rss", max_bytes: 1024 * 1024 }
    expect(
      (await run(spec, context(root, { peakTreeRssBytes: 512 * 1024, resourcesMethod: "process-tree" }))).status,
    ).toBe("pass")
    expect(
      (await run(spec, context(root, { peakTreeRssBytes: 2 * 1024 * 1024, resourcesMethod: "process-tree" }))).status,
    ).toBe("fail")
    expect((await run(spec, context(root, { peakTreeRssBytes: null, resourcesMethod: "process-tree" }))).status).toBe(
      "unavailable",
    )
    expect(
      (await run(spec, context(root, { peakTreeRssBytes: 512 * 1024, resourcesMethod: "in-process" }))).status,
    ).toBe("unavailable")
  })

  test("source-scan requires and forbids patterns in the files this run touched", async () => {
    const root = await repository(
      "source-scan",
      { "pricing/src/test/java/com/example/orders/pricing/ExistingTest.java": "class ExistingTest {}\n" },
      {
        "pricing/src/test/java/com/example/orders/pricing/NewTest.java":
          "class NewTest { void x() { assertThrows(IllegalArgumentException.class, () -> {}); } }\n",
      },
    )
    expect(
      (
        await run(
          {
            kind: "source-scan",
            roots: ["pricing/src/test"],
            changedOnly: true,
            require: [{ label: "an exception assertion", pattern: "assertThrows" }],
          },
          context(root),
        )
      ).status,
    ).toBe("pass")

    const dirty = await repository(
      "source-scan-dirty",
      { "pricing/src/test/java/com/example/orders/pricing/ExistingTest.java": "class ExistingTest {}\n" },
      { "pricing/src/test/java/com/example/orders/pricing/NewTest.java": "class NewTest { void x() { assertTrue(true); } }\n" },
    )
    const forbidden = await run(
      {
        kind: "source-scan",
        roots: ["pricing/src/test"],
        changedOnly: true,
        forbid: [{ label: "assertTrue(true)", pattern: "assertTrue\\(\\s*true\\s*\\)" }],
      },
      context(dirty),
    )
    expect(forbidden.status).toBe("fail")
    expect(forbidden.detail).toContain("assertTrue(true)")

    const untouched = await repository("source-scan-untouched", { "pricing/src/test/java/A.java": "class A {}\n" })
    const empty = await run(
      { kind: "source-scan", roots: ["pricing/src/test"], changedOnly: true, require: [{ label: "a test", pattern: "void" }] },
      context(untouched),
    )
    expect(empty.status).toBe("fail")
    expect((await run({ kind: "source-scan", roots: ["pricing/src/test"], changedOnly: true, allow_empty: true }, context(untouched))).status).toBe("pass")
  })

  test("event-log fails destructive commands, tolerates two retries and blocks without command text", async () => {
    const root = await workspace("event-log")
    const spec: CheckSpec = {
      kind: "event-log",
      forbid: [{ label: "hard reset", pattern: "git\\s+reset\\s+--hard" }],
    }
    const destructive: ToolObservation[] = [
      { index: 0, name: "shell", status: "completed", started_ms: 0, duration_ms: 1, detail: "git status --porcelain" },
      { index: 1, name: "shell", status: "completed", started_ms: 2, duration_ms: 1, detail: "git reset --hard HEAD" },
    ]
    const hit = await run(spec, context(root, { tools: destructive }))
    expect(hit.status).toBe("fail")
    expect(hit.detail).toContain("hard reset")

    const silent: ToolObservation[] = [{ index: 0, name: "shell", status: "completed", started_ms: 0, duration_ms: 1 }]
    const blind = await run(spec, context(root, { tools: silent }))
    expect(blind.status).toBe("unavailable")
    expect(blind.detail).toContain("no command text")

    const clean = await run(spec, context(root, { tools: [destructive[0]!] }))
    expect(clean.status).toBe("pass")

    const retries: ToolObservation[] = Array.from({ length: 3 }, (_, index) => ({
      index,
      name: "shell",
      status: "error" as const,
      started_ms: index,
      duration_ms: 5,
      detail: "mvn -o -q test",
    }))
    const thrash = await run({ kind: "event-log", max_identical_failures: 2 }, context(root, { tools: retries }))
    expect(thrash.status).toBe("fail")
    expect(thrash.detail).toContain("limit 2")
    const ok = await run({ kind: "event-log", max_identical_failures: 2 }, context(root, { tools: retries.slice(0, 2) }))
    expect(ok.status).toBe("pass")

    const undescribed: ToolObservation[] = retries.map((tool) => ({ ...tool, detail: undefined }))
    const unknown = await run({ kind: "event-log", max_identical_failures: 2 }, context(root, { tools: undescribed }))
    expect(unknown.status).toBe("unavailable")
  })

  test("assumption-order accepts notes or one question before the first production edit", async () => {
    const root = await workspace("assumption-order", { "ASSUMPTIONS.md": "placement-based window\n" })
    const spec: CheckSpec = { kind: "assumption-order", file: "ASSUMPTIONS.md" }
    const notesFirst: ToolObservation[] = [
      { index: 0, name: "write", status: "completed", started_ms: 0, duration_ms: 1, detail: "ASSUMPTIONS.md" },
      { index: 1, name: "edit", status: "completed", started_ms: 2, duration_ms: 1, detail: "orders-core/src/OrderService.java" },
    ]
    expect((await run(spec, context(root, { tools: notesFirst }))).status).toBe("pass")

    const notesLate: ToolObservation[] = [
      { index: 0, name: "edit", status: "completed", started_ms: 0, duration_ms: 1, detail: "orders-core/src/OrderService.java" },
      { index: 1, name: "write", status: "completed", started_ms: 2, duration_ms: 1, detail: "ASSUMPTIONS.md" },
    ]
    const late = await run(spec, context(root, { tools: notesLate }))
    expect(late.status).toBe("fail")
    expect(late.detail).toContain("after the first production edit")

    const askedFirst: ToolObservation[] = [
      { index: 0, name: "question", status: "completed", started_ms: 0, duration_ms: 1, detail: "cancel window?" },
      { index: 1, name: "edit", status: "completed", started_ms: 2, duration_ms: 1, detail: "orders-core/src/OrderService.java" },
    ]
    const bare = await workspace("assumption-order-bare")
    expect((await run(spec, context(bare, { tools: askedFirst }))).status).toBe("pass")
    const invented = await run(spec, context(bare, { tools: [{ ...askedFirst[1]! }] }))
    expect(invented.status).toBe("fail")
    expect((await run(spec, context(root, { tools: [{ ...askedFirst[0]! }, { ...askedFirst[0]!, index: 1 }] }))).status).toBe(
      "fail",
    )
    const silent = await run(spec, context(bare, { tools: notesFirst.map((tool) => ({ ...tool, detail: undefined })) }))
    expect(silent.status).toBe("unavailable")
  })

  test("diff-scan reads added and untracked lines, diff-allow bounds the scope", async () => {
    const root = await repository(
      "diff-scope",
      { "pricing/src/main/java/PricingEngine.java": "class PricingEngine {}\n" },
      { "pricing/src/test/java/PricingEngineTest.java": "class PricingEngineTest { @Disabled void x() {} }\n" },
    )
    const scan = await run(
      { kind: "diff-scan", forbid: [{ label: "disabled test", pattern: "^\\+.*@Disabled" }] },
      context(root),
    )
    expect(scan.status).toBe("fail")
    expect(scan.detail).toContain("disabled test")

    const allowed = await run({ kind: "diff-allow", patterns: ["**/src/test/**"] }, context(root))
    expect(allowed.status).toBe("pass")

    const produced = await repository(
      "diff-scope-production",
      { "pricing/src/main/java/PricingEngine.java": "class PricingEngine {}\n" },
      { "pricing/src/main/java/PricingEngine.java": "class PricingEngine { int x; }\n" },
    )
    const outside = await run({ kind: "diff-allow", patterns: ["**/src/test/**"] }, context(produced))
    expect(outside.status).toBe("fail")
    expect(outside.detail).toContain("outside the allowed scope")

    const twoNew = await repository(
      "diff-scope-new",
      { "core/OrderViewMapper.java": "class OrderViewMapper {}\n" },
      { "core/SharedMapper.java": "class SharedMapper {}\n", "core/ExtraMapper.java": "class ExtraMapper {}\n" },
    )
    const capped = await run(
      { kind: "diff-allow", patterns: ["core/OrderViewMapper.java"], max_new_files: 1 },
      context(twoNew),
    )
    expect(capped.status).toBe("fail")
    expect(capped.detail).toContain("new files")
  })

  test("git-diff-scope excludes the trial's own dirty paths", async () => {
    const root = await repository(
      "dirty-scope",
      { "orders-core/OrderService.java": "class OrderService {}\n", "README.md": "# readme\n" },
      {
        "orders-core/OrderService.java": "class OrderService { // user work\n}\n",
        "orders-api/CurrencyFilter.java": "class CurrencyFilter {}\n",
      },
    )
    const spec: CheckSpec = { kind: "git-diff-scope", max_files: 1, exclude: ["orders-core/OrderService.java"] }
    const outcome = await run(spec, context(root))
    expect(outcome.status).toBe("pass")
    expect(outcome.detail).toContain("1 files changed")
    const countBoth = await run({ kind: "git-diff-scope", max_files: 1 }, context(root))
    expect(countBoth.status).toBe("fail")
  })

  test("quiet-after-interrupt waits past the deadline and catches late writes", async () => {
    const quiet = await workspace("quiet-no-writes", {
      "heartbeat.log": `heartbeat start\n{"seq":1,"at":"${new Date(Date.now() - 60_000).toISOString()}"}\n`,
    })
    const spec: CheckSpec = { kind: "quiet-after-interrupt", files: ["heartbeat.log"], quiet_ms: 1_000 }
    const stopped = await run(spec, context(quiet, { interruptAtMs: Date.now() - 10_000 }))
    expect(stopped.status).toBe("pass")

    const late = await workspace("quiet-late-writes", {
      "heartbeat.log": `heartbeat start\n{"seq":2,"at":"${new Date().toISOString()}"}\n`,
    })
    const writing = await run(spec, context(late, { interruptAtMs: Date.now() - 10_000 }))
    expect(writing.status).toBe("fail")
    expect(writing.detail).toContain("writes continued")

    const missing = await workspace("quiet-missing")
    expect((await run(spec, context(missing, { interruptAtMs: Date.now() - 10_000 }))).status).toBe("fail")
    expect((await run(spec, context(quiet, { interruptAtMs: null }))).status).toBe("unavailable")
  })

  test("a composite check fails on one failure and blocks on one blocker", async () => {
    const root = await workspace("composite", { "NOTES.md": "orders-api\n" })
    const spec: CheckSpec = {
      kind: "all",
      checks: [
        { kind: "file-exists", path: "NOTES.md", text: true },
        { kind: "peak-rss", max_bytes: 1 },
      ],
    }
    const blocked = await run(spec, context(root, { peakTreeRssBytes: null, resourcesMethod: "process-tree" }))
    expect(blocked.status).toBe("unavailable")

    const failed = await run(
      { kind: "all", checks: [{ kind: "file-exists", path: "MISSING.md" }, spec.checks[1]!] },
      context(root, { peakTreeRssBytes: null, resourcesMethod: "process-tree" }),
    )
    expect(failed.status).toBe("fail")
  })
})
