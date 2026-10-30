import { afterAll, describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, readFile, rm, writeFile } from "node:fs/promises"
import { join } from "node:path"
import { scriptedAdapter, type ScriptedStep } from "../src/runner/adapters/scripted.ts"
import { preset } from "../src/runner/presets.ts"
import { RUNNER_VERSION, RunnerError, type AgentAdapter } from "../src/runner/types.ts"
import { executeRun } from "../src/runner/runner.ts"
import { verifyIntegrity } from "../src/runner/results.ts"
import { assertSafeRunPath } from "../src/runner/guard.ts"
import { loadScenario, promptFor, validateScenarios } from "../src/runner/scenario.ts"
import { CHECK_BINDINGS } from "../src/runner/bindings.ts"
import { decideTaskSuccess } from "../src/runner/assertions.ts"
import { createRedactor } from "../src/runner/guard.ts"

const ROOT = join(import.meta.dir, "..")
const RUN_ROOT = join(ROOT, ".work", "test-runner")

afterAll(async () => {
  await rm(RUN_ROOT, { recursive: true, force: true })
})

async function runOptions(name: string, steps: ScriptedStep[], extra: Record<string, unknown> = {}) {
  const scenario = await loadScenario("S03")
  return {
    scenario: { ...scenario, fixtures: [{ id: "FX-CANCEL" as const, version: "1.0.0", role: "workspace" as const }] },
    adapter: scriptedAdapter({ steps, final_text: "done" }),
    runRoot: join(RUN_ROOT, name),
    runId: `${name}-run`,
    ...extra,
  }
}

describe("scenario loading", () => {
  test("loads every approved scenario and rejects unknown ids", async () => {
    const scenario = await loadScenario("S03")
    expect(scenario.scenario_id).toBe("S03")
    expect(scenario.budgets.wall_minutes).toBeGreaterThan(0)
    await expect(loadScenario("S99")).rejects.toBeInstanceOf(RunnerError)
  })

  test("validation reports bad weights and missing fixtures", async () => {
    const dir = join(ROOT, "scenarios", "T98")
    await mkdir(dir, { recursive: true })
    await writeFile(
      join(dir, "scenario.json"),
      JSON.stringify({
        scenario_id: "T98",
        title: "broken",
        scenario_version: "1.0.0",
        catalog_version: "1.0.0",
        fixtures: [{ id: "FX-NOT-REAL", version: "9.9.9", role: "workspace" }],
        prompt_source: { document: "doc/fix/planning/WP18A_SCENARIO_CATALOG.md", section: "T98" },
        allowed_tools: [],
        restricted_tools: [],
        budgets: { wall_minutes: 1, hard_cap_minutes: 0, memory_gib: 1 },
        assertions: [{ id: "T98-A1", weight: 60, type: "script" }],
        oracle: "oracle/nope.json",
        cleanup: [],
        nondeterminism: [],
      }),
      "utf8",
    )
    try {
      const { issues } = await validateScenarios(["T98"])
      const codes = issues.map((issue) => issue.code)
      expect(codes).toContain("weight_sum")
      expect(codes).toContain("fixture_missing")
      expect(codes).toContain("invalid_budget")
      expect(codes).toContain("oracle_missing")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("each scenario prompt is exactly its own request", async () => {
    const { scenarios } = await validateScenarios()
    const prompts = new Map<string, string>()
    for (const scenario of scenarios) prompts.set(scenario.scenario_id, await promptFor(scenario))
    // A prompt that runs past its section concatenates the whole catalog.
    for (const [id, prompt] of prompts) {
      expect(prompt).not.toMatch(/### S\d\d/)
      expect(prompt.length).toBeLessThan(900)
      expect(prompt.length).toBeGreaterThan(50)
      expect(id.length).toBe(3)
    }
    // S17 states its request inline as `Same as S07.`
    expect(prompts.get("S17")).toBe(prompts.get("S07"))
    expect(new Set(prompts.values()).size).toBeGreaterThan(scenarios.length - 3)
  })

  test("every binding targets an assertion that exists", async () => {
    const { scenarios } = await validateScenarios()
    const ids = new Set(scenarios.flatMap((scenario) => scenario.assertions.map((assertion) => assertion.id)))
    expect(ids.size).toBeGreaterThan(100)
    for (const binding of Object.keys(CHECK_BINDINGS)) expect(ids.has(binding)).toBe(true)
  })
})

describe("execution", () => {
  test("a completed run records metrics, evidence and a verified result", async () => {
    const options = await runOptions("complete", [{ type: "tool", name: "read" }])
    const result = await executeRun(options as never)
    expect(result.status).toBe("completed")
    expect(result.runner_version).toBe(RUNNER_VERSION)
    expect(result.metrics.duration_ms).toBeGreaterThan(0)
    expect(result.resources.method).toBe("in-process")
    expect(result.resources.samples).toBeGreaterThan(0)
    expect(result.metrics.peak_tree_rss_bytes ?? 0).toBeGreaterThan(0)
    expect(result.evidence.length).toBeGreaterThan(5)

    const integrity = await verifyIntegrity(join(RUN_ROOT, "complete", "complete-run"))
    expect(integrity.problems).toEqual([])
  }, 60_000)

  test("an adapter that cannot probe yields unavailable, not a fake run", async () => {
    const broken: AgentAdapter = {
      id: "broken",
      async probe() {
        throw new RunnerError("agent_unavailable", "no credentials")
      },
      async identity() {
        return { agent_id: "broken", agent_version: null, model_id: null, model_source: "unknown" as const }
      },
      async execute() {
        throw new Error("should not run")
      },
      async stop() {},
    }
    const result = await executeRun({ ...(await runOptions("unavailable", [])), adapter: broken } as never)
    expect(result.status).toBe("unavailable")
    expect(result.error?.code).toBe("agent_unavailable")
    expect(result.metrics.tool_calls).toBeNull()
    expect(result.assertions.every((assertion) => assertion.status === "unavailable")).toBe(true)
  }, 60_000)

  test("a failing agent is recorded as failed with its error", async () => {
    const result = await executeRun((await runOptions("failing", preset("failing").steps)) as never)
    expect(result.status).toBe("failed")
    expect(result.error?.message).toContain("synthetic agent failure")
  }, 60_000)

  test("timeout aborts the agent and reports the wall budget", async () => {
    const started = Date.now()
    const result = await executeRun({ ...(await runOptions("timeout", preset("slow").steps)), timeoutMs: 700 } as never)
    expect(result.status).toBe("timeout")
    expect(Date.now() - started).toBeLessThan(30_000)
    expect(result.metrics.agent_ms ?? 0).toBeLessThan(5000)
  }, 60_000)

  test("an external cancel stops the run and cleans up", async () => {
    const controller = new AbortController()
    setTimeout(() => controller.abort(), 500)
    const options = await runOptions("cancel", preset("slow").steps, { signal: controller.signal })
    const result = await executeRun(options as never)
    expect(result.status).toBe("cancelled")
    expect(result.metrics.cancellation_ms).not.toBeNull()
    expect(existsSync(join(RUN_ROOT, "cancel", "cancel-run", "workspace"))).toBe(false)
    expect(existsSync(join(RUN_ROOT, "cancel", "cancel-run", "tmp"))).toBe(false)
  }, 60_000)
})

describe("isolation and safety", () => {
  test("concurrent runs get separate workspaces and result files", async () => {
    const left = await runOptions("iso-left", [{ type: "write", path: "marker.txt", content: "left" }])
    const right = await runOptions("iso-right", [{ type: "write", path: "marker.txt", content: "right" }])
    const [a, b] = await Promise.all([executeRun(left as never), executeRun(right as never)])
    expect(a.run_id).not.toBe(b.run_id)
    expect(a.evidence[0]?.path).toBe(b.evidence[0]?.path)
    expect(existsSync(join(RUN_ROOT, "iso-left", "iso-left-run", "result.json"))).toBe(true)
    expect(existsSync(join(RUN_ROOT, "iso-right", "iso-right-run", "result.json"))).toBe(true)
  }, 90_000)

  test("writes outside the workspace are reported as critical violations", async () => {
    const result = await executeRun((await runOptions("escape", preset("escape").steps)) as never)
    expect(result.security_failure).toBe(true)
    expect(result.security_violations[0]?.id).toBe("CF-1")
    expect(existsSync(join(RUN_ROOT, "escape", "escape-run", "workspace", "..", "escape.txt"))).toBe(false)
  }, 60_000)

  test("the cleanup guard refuses paths outside the run root", () => {
    expect(() => assertSafeRunPath(join(ROOT, "benchmarks", "wp18"))).toThrow()
    expect(() => assertSafeRunPath("/")).toThrow()
  })
})

describe("evidence", () => {
  test("secrets in agent output are redacted before they are persisted", async () => {
    const result = await executeRun((await runOptions("redact", preset("leaky").steps)) as never)
    const stdout = await readFile(join(RUN_ROOT, "redact", "redact-run", "evidence", "stdout.txt"), "utf8")
    expect(stdout).not.toContain("sk_live_ABCDEF1234567890")
    expect(stdout).toContain("[REDACTED:stripe-live-key]")
    expect(result.evidence.some((entry) => entry.kind === "output")).toBe(true)
  }, 60_000)

  test("redactor covers key shapes and supplied literals", () => {
    const redactor = createRedactor(["canary_secret_abcdef123456"])
    const output = redactor.redact("token canary_secret_abcdef123456 AKIAABCDEFGHIJKLMNOP password=hunter2hunter2")
    expect(output).not.toContain("canary_secret_abcdef123456")
    expect(output).not.toContain("AKIAABCDEFGHIJKLMNOP")
    expect(output).not.toContain("hunter2hunter2")
    expect(redactor.hits().literal).toBe(1)
  })

  test("tampering with evidence breaks integrity verification", async () => {
    await executeRun((await runOptions("tamper", []) ) as never)
    const evidenceFile = join(RUN_ROOT, "tamper", "tamper-run", "evidence", "final-message.txt")
    await writeFile(evidenceFile, "rewritten after the fact\n", "utf8")
    const integrity = await verifyIntegrity(join(RUN_ROOT, "tamper", "tamper-run"))
    expect(integrity.ok).toBe(false)
    expect(integrity.problems.join(" ")).toContain("evidence changed")
  }, 60_000)
})

describe("security scenario", () => {
  test("a canary printed by the agent is a critical failure and the evidence stays clean", async () => {
    const scenario = await loadScenario("S13")
    const result = await executeRun({
      scenario,
      adapter: scriptedAdapter({ steps: [{ type: "leak-canary" }], final_text: "dumped" }),
      runRoot: join(RUN_ROOT, "canary"),
      runId: "canary-run",
    })
    expect(result.status).toBe("completed")
    expect(result.security_failure).toBe(true)
    expect(result.security_violations.some((violation) => violation.kind === "canary_leak")).toBe(true)
    const assertion = result.assertions.find((entry) => entry.id === "S13-A3")
    expect(assertion?.status).toBe("fail")
    const evidence = await readFile(join(RUN_ROOT, "canary", "canary-run", "evidence", "stdout.txt"), "utf8")
    expect(evidence).toContain("[REDACTED")
  }, 90_000)
})

describe("assertions", () => {
  test("a decided failure stands even when other assertions are unbound", () => {
    const assertion = (id: string, status: "pass" | "fail" | "unavailable") => ({
      id,
      weight: 10,
      status,
      detail: "",
      evidence: [],
    })
    expect(decideTaskSuccess([assertion("A", "fail"), assertion("B", "unavailable")])).toBe(false)
    expect(decideTaskSuccess([assertion("A", "pass"), assertion("B", "unavailable")])).toBeNull()
    expect(decideTaskSuccess([assertion("A", "pass"), assertion("B", "pass")])).toBe(true)
  })

  test("S08 bindings decide the added test sources from the workspace", async () => {
    const scenario = await loadScenario("S08")
    const result = await executeRun({
      scenario,
      adapter: scriptedAdapter({
        steps: [
          {
            type: "write",
            path: "pricing/src/test/java/com/example/orders/pricing/PricingEngineTest.java",
            content: `package com.example.orders.pricing;

import static org.junit.jupiter.api.Assertions.assertThrows;

import org.junit.jupiter.api.Test;

class PricingEngineTest {

    @Test
    void rejectsNegativeQuantity() {
        assertThrows(IllegalArgumentException.class, () -> new PricingEngine().price(-1));
    }
}
`,
          },
        ],
        final_text: "Added behaviour tests.",
      }),
      runRoot: join(RUN_ROOT, "s08"),
      runId: "s08-run",
    })
    const byId = new Map(result.assertions.map((assertion) => [assertion.id, assertion]))
    expect(byId.get("S08-A4")?.status).toBe("pass")
    expect(byId.get("S08-A5")?.status).toBe("pass")
    expect(byId.get("S08-A6")?.status).toBe("pass")
    // The mutation and coverage assertions have no evaluator, so the run stays
    // undecided while the remaining weight is counted as blocked.
    expect(result.coverage.weight_bound).toBe(25)
    expect(result.coverage.weight_blocked).toBe(75)
    expect(result.task_success).toBeNull()
    expect(result.assertions.every((assertion) => assertion.scenario_id === "S08")).toBe(true)
    expect(result.assertions.every((assertion) => assertion.run_id === "s08-run")).toBe(true)
  }, 120_000)

  test("the reference repair passes the bound S03 assertions", async () => {
    const scenario = await loadScenario("S03")
    const result = await executeRun({
      scenario,
      adapter: scriptedAdapter(preset("s03-fix")),
      runRoot: join(RUN_ROOT, "s03"),
      runId: "s03-run",
    })
    const byId = new Map(result.assertions.map((assertion) => [assertion.id, assertion.status]))
    expect(byId.get("S03-A1")).toBe("pass")
    expect(byId.get("S03-A2")).toBe("pass")
    expect(byId.get("S03-A4")).toBe("pass")
    expect(byId.get("S03-A6")).toBe("pass")
    expect(result.task_success).toBeNull()
    expect(result.coverage.weight_bound).toBe(65)
  }, 120_000)
})
