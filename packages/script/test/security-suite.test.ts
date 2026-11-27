import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"
import {
  buildReport,
  commandFor,
  emptyCounts,
  exitCodeFor,
  guardNames,
  parseArgs,
  planSuites,
  redact,
  renderMarkdown,
  reportDirectory,
  reportStatus,
  runTarget,
  sandboxPreflight,
  selectSuites,
  suiteStatus,
  SUITES,
  SUITE_VERSION,
  totalsOf,
  type Case,
  type Counts,
  type Suite,
  type SuiteResult,
  type TargetResult,
} from "../src/security-suite"

const suite: Suite = {
  id: "alpha",
  title: "Alpha suite",
  limitations: ["a documented gap"],
  targets: [
    { dir: "packages/core", files: ["test/one.test.ts", "test/two.test.ts"], skipBudget: 1 },
    { dir: "packages/core", files: ["test/three.test.ts"], skipBudget: 0 },
  ],
}

const targetResult = (input: Partial<Omit<TargetResult, "counts">> & { counts?: Partial<Counts> } = {}): TargetResult => ({
  dir: "packages/core",
  files: ["test/one.test.ts"],
  command: "bun test test/one.test.ts",
  exitCode: 0,
  durationMs: 10,
  timedOut: false,
  junit: true,
  ...input,
  counts: { ...emptyCounts(), ...input.counts },
  cases: input.cases ?? [],
})

const suiteResult = (input: Partial<SuiteResult> = {}): SuiteResult => ({
  id: "alpha",
  title: "Alpha suite",
  limitations: [],
  status: "pass",
  notes: [],
  skipBudget: 0,
  counts: { tests: 2, pass: 2, fail: 0, skip: 0 },
  durationMs: 20,
  targets: [targetResult()],
  ...input,
})

const caseEntry = (input: Partial<Case> & { name: string }): Case => ({
  suite: "alpha",
  file: "test/one.test.ts",
  status: "pass",
  ...input,
})

const report = (
  input: { suites?: SuiteResult[]; missing?: { suite: string; file: string }[]; overridden?: string[]; scope?: { selected: number; total: number } } = {},
) =>
  buildReport({
    runId: "run-1",
    startedAt: "2026-10-28T00:00:00.000Z",
    finishedAt: "2026-10-28T00:00:01.000Z",
    durationMs: 1000,
    git: { head: "2e70336", branch: "main", dirty: 3, dirtyHash: "8c1f" },
    environment: { platform: "win32", release: "10.0", arch: "x64", bun: "1.4.4", node: "22", ci: false },
    guard: { blocked: [], overridden: input.overridden ?? [] },
    scope: input.scope ?? { selected: 1, total: 1 },
    suites: input.suites ?? [suiteResult()],
    missing: input.missing ?? [],
  })

describe("test discovery", () => {
  test("plans only the explicitly named files in a stable order", () => {
    const { tasks, missing } = planSuites([suite], () => true)
    expect(missing).toEqual([])
    expect(tasks.map((task) => task.command)).toEqual([
      "bun test test/one.test.ts test/two.test.ts",
      "bun test test/three.test.ts",
    ])
    expect(commandFor(suite.targets[0]!)).toBe("bun test test/one.test.ts test/two.test.ts")
  })

  test("reports every missing file instead of shrinking the suite", () => {
    const { tasks, missing } = planSuites([suite], (_dir, file) => file !== "test/two.test.ts")
    expect(missing).toEqual([{ suite: "alpha", file: "packages/core/test/two.test.ts" }])
    // The target with a missing file is not executed at all; the other target still is.
    expect(tasks.map((task) => task.command)).toEqual(["bun test test/three.test.ts"])
  })

  test("sorts suites by id so the report order never depends on declaration order", () => {
    const reversed = [suite, { ...suite, id: "zeta" }].reverse()
    const { tasks } = planSuites(reversed, () => true)
    expect(tasks.map((task) => task.suite.id)).toEqual(["alpha", "alpha", "zeta", "zeta"])
  })

  test("the approved suite list is the security surface and names six suites", () => {
    expect(SUITES.map((entry) => entry.id).sort()).toEqual([
      "credentials",
      "isolation",
      "mcp",
      "permissions",
      "sandbox",
      "secrets-ipc",
    ])
    for (const entry of SUITES) {
      expect(entry.targets.length).toBeGreaterThan(0)
      for (const target of entry.targets) {
        // One file per invocation: sharing a bun process across the MCP files was measured failing 3 of 6
        // combined runs against 6 of 6 isolated runs, so the runner never groups them.
        expect(target.files).toHaveLength(1)
        // An explicit file is what keeps the runner off the rest of the repository.
        expect(target.files[0]).toContain(".test.ts")
      }
    }
  })
})

describe("suite selection", () => {
  test("selects a subset and reports unknown ids", () => {
    const { suites, unknown } = selectSuites(SUITES, ["mcp", "isolation", "nope"])
    expect(suites.map((entry) => entry.id).sort()).toEqual(["isolation", "mcp"])
    expect(unknown).toEqual(["nope"])
  })

  test("no --only means every approved suite", () => {
    expect(selectSuites(SUITES, undefined).suites).toHaveLength(SUITES.length)
    expect(selectSuites(SUITES, []).suites).toHaveLength(SUITES.length)
  })
})

describe("result aggregation", () => {
  test("sums case counts across targets", () => {
    const totals = totalsOf([
      suiteResult({ counts: { tests: 3, pass: 2, fail: 1, skip: 0 } }),
      suiteResult({ counts: { tests: 2, pass: 1, fail: 0, skip: 1 } }),
    ])
    expect(totals).toEqual({ tests: 5, pass: 3, fail: 1, skip: 1 })
  })

  test("a failing case fails the suite even when the exit code is zero", () => {
    expect(suiteStatus([targetResult({ counts: { fail: 1 } })], 0)).toBe("fail")
  })

  test("a nonzero exit code fails the suite", () => {
    expect(suiteStatus([targetResult({ exitCode: 1 })], 0)).toBe("fail")
  })

  test("a target without a verdict blocks the suite", () => {
    expect(suiteStatus([targetResult({ exitCode: null, timedOut: true })], 0)).toBe("blocked")
    expect(suiteStatus([], 0)).toBe("blocked")
  })

  test("skips inside the documented budget pass, and outside it make the suite partial", () => {
    expect(suiteStatus([targetResult({ counts: { skip: 2 } })], 2)).toBe("pass")
    expect(suiteStatus([targetResult({ counts: { skip: 3 } })], 2)).toBe("partial")
  })
})

describe("exit-code propagation", () => {
  test("maps each status to one exit code", () => {
    expect(exitCodeFor("PASS")).toBe(0)
    expect(exitCodeFor("FAIL")).toBe(1)
    expect(exitCodeFor("BLOCKED")).toBe(2)
    expect(exitCodeFor("PARTIAL")).toBe(3)
  })

  test("a missing suite blocks the run even when every executed suite passed", () => {
    const status = reportStatus({
      suites: [suiteResult()],
      missing: [{ suite: "beta", file: "packages/core/test/beta.test.ts" }],
      guard: { blocked: [], overridden: [] },
    })
    expect(status).toBe("BLOCKED")
    expect(exitCodeFor(status)).toBe(2)
  })

  test("a failure outranks a partial result", () => {
    expect(
      reportStatus({
        suites: [suiteResult({ status: "partial" }), suiteResult({ id: "beta", status: "fail" })],
        missing: [],
        guard: { blocked: [], overridden: [] },
      }),
    ).toBe("FAIL")
  })

  test("an empty run cannot be a pass", () => {
    expect(reportStatus({ suites: [], missing: [], guard: { blocked: [], overridden: [] } })).toBe("BLOCKED")
  })

  test("an overridden credential guard caps a green run at partial", () => {
    const built = report({ overridden: ["OPENAI_API_KEY"] })
    expect(built.status).toBe("PARTIAL")
    expect(built.exitCode).toBe(3)
  })

  test("a subset run is never reported as a full pass", () => {
    const built = report({ scope: { selected: 1, total: 5 } })
    expect(built.status).toBe("PARTIAL")
    expect(built.scope).toEqual({ selected: 1, total: 5 })
    expect(renderMarkdown(built)).toContain("subset run, cannot be a full pass")
  })
})

describe("child execution", () => {
  const run = async (input: { name: string; source: string; timeoutMs?: number }) => {
    const dir = await mkdtemp(path.join(tmpdir(), "security-runner-"))
    try {
      await Bun.write(path.join(dir, input.name), input.source)
      const raw = path.join(dir, "raw")
      await Bun.write(path.join(raw, ".keep"), "")
      const result = await runTarget({
        suite,
        target: { dir: ".", files: [input.name], skipBudget: 0 },
        root: dir,
        raw,
        timeoutMs: input.timeoutMs ?? 60_000,
      })
      return { result, suiteStatus: suiteStatus([result], 0) }
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  }

  test("propagates a failing child exit code and records the case", async () => {
    const { result, suiteStatus: status } = await run({
      name: "fail.test.ts",
      source: 'import { expect, test } from "bun:test"\ntest("boom", () => expect(1).toBe(2))\n',
    })
    expect(result.exitCode).not.toBe(0)
    expect(result.timedOut).toBe(false)
    expect(result.junit).toBe(true)
    expect(result.counts.fail).toBe(1)
    expect(result.cases.map((entry) => entry.status)).toEqual(["fail"])
    expect(status).toBe("fail")
  })

  test("a passing child exits zero and its case is a pass", async () => {
    const { result, suiteStatus: status } = await run({
      name: "pass.test.ts",
      source: 'import { expect, test } from "bun:test"\ntest("fine", () => expect(1).toBe(1))\n',
    })
    expect(result.exitCode).toBe(0)
    expect(result.counts).toEqual({ tests: 1, pass: 1, fail: 0, skip: 0 })
    expect(status).toBe("pass")
  })

  test("a child that outruns its timeout has no verdict and blocks the suite", async () => {
    const { result, suiteStatus: status } = await run({
      name: "slow.test.ts",
      source: 'import { test } from "bun:test"\ntest("slow", async () => { await Bun.sleep(2_000) })\n',
      timeoutMs: 150,
    })
    expect(result.timedOut).toBe(true)
    expect(result.exitCode).toBeNull()
    expect(result.counts).toEqual(emptyCounts())
    expect(status).toBe("blocked")
    expect(reportStatus({ suites: [{ ...suiteResult({ status }), status }], missing: [], guard: { blocked: [], overridden: [] } })).toBe(
      "BLOCKED",
    )
  })
})

describe("report shape", () => {
  test("carries the fields the workflow needs, sorted deterministically", () => {
    const built = report({
      suites: [
        suiteResult({ id: "zeta", title: "Zeta", limitations: ["gap z"] }),
        suiteResult({ id: "alpha", title: "Alpha", limitations: ["gap a"] }),
      ],
    })
    expect(Object.keys(built)).toEqual([
      "schemaVersion",
      "runId",
      "command",
      "suiteVersion",
      "startedAt",
      "finishedAt",
      "durationMs",
      "status",
      "exitCode",
      "git",
      "environment",
      "guard",
      "scope",
      "selection",
      "skipBudget",
      "totals",
      "suites",
      "failures",
      "skipped",
      "missing",
      "unsupported",
    ])
    expect(built.schemaVersion).toBe(2)
    expect(built.command).toBe("bun run test:security")
    expect(built.suiteVersion).toBe(SUITE_VERSION)
    expect(built.selection).toEqual(["alpha", "zeta"])
    expect(built.skipBudget).toBe(0)
    expect(built.git).toEqual({ head: "2e70336", branch: "main", dirty: 3, dirtyHash: "8c1f" })
    expect(built.environment.platform).toBe("win32")
    expect(built.suites.map((entry) => entry.id)).toEqual(["alpha", "zeta"])
    expect(built.unsupported.length).toBeGreaterThan(0)
  })

  test("JSON is stable for identical inputs", () => {
    expect(JSON.stringify(report())).toBe(JSON.stringify(report()))
  })

  test("orders failures by file, line and name regardless of input order", () => {
    const cases: Case[] = [
      caseEntry({ name: "third", file: "test/b.test.ts", line: 9, status: "fail" }),
      caseEntry({ name: "first", file: "test/a.test.ts", line: 20, status: "fail" }),
      caseEntry({ name: "second", file: "test/a.test.ts", line: 4, status: "fail" }),
    ]
    const built = report({ suites: [suiteResult({ status: "fail", targets: [targetResult({ exitCode: 1, cases })] })] })
    expect(built.failures.map((entry) => entry.name)).toEqual(["second", "first", "third"])
  })

  test("lists missing suites and skipped cases explicitly", () => {
    const built = report({
      suites: [
        suiteResult({
          status: "partial",
          targets: [targetResult({ counts: { skip: 2 }, cases: [caseEntry({ name: "posix only", status: "skip" })] })],
        }),
      ],
      missing: [{ suite: "beta", file: "packages/core/test/beta.test.ts" }],
    })
    expect(built.missing).toEqual([{ suite: "beta", file: "packages/core/test/beta.test.ts" }])
    expect(built.skipped.map((entry) => entry.name)).toEqual(["posix only"])
    expect(built.status).toBe("BLOCKED")
  })
})

describe("markdown generation", () => {
  const markdown = renderMarkdown(
    report({
      suites: [
        suiteResult({
          status: "fail",
          limitations: ["a documented gap"],
          counts: { tests: 2, pass: 1, fail: 1, skip: 0 },
          targets: [
            targetResult({
              exitCode: 1,
              counts: { tests: 2, pass: 1, fail: 1, skip: 0 },
              cases: [caseEntry({ name: "denied tool runs", line: 42, status: "fail", message: "expected deny" })],
            }),
          ],
        }),
      ],
    }),
  )

  test("renders the status, environment, suite table and failures", () => {
    expect(markdown.startsWith("# Security regression report — FAIL")).toBe(true)
    expect(markdown).toContain("- Commit: `2e70336` on `main`")
    expect(markdown).toContain("- Host: win32")
    expect(markdown).toContain("- Command: `bun run test:security`")
    expect(markdown).toContain("| alpha | fail | 2 | 1 | 1 | 0 | 0 | 20 ms |")
    expect(markdown).toContain("`test/one.test.ts:42` — denied tool runs: expected deny")
    expect(markdown).toContain("## Unsupported scenarios")
    expect(markdown).toContain("## Suite limitations")
    expect(markdown).toContain("a documented gap")
  })

  test("says None instead of rendering empty sections", () => {
    expect(markdown).not.toContain("## Skipped cases\n\n- ")
    const green = renderMarkdown(report())
    expect(green).toContain("## Failures\n\nNone.")
    expect(green).toContain("## Skipped cases\n\nNone.")
    expect(green).toContain("No guarded credential variable was present.")
    expect(green).toContain("## Missing suites\n\nNone.")
  })
})

describe("sensitive data", () => {
  test("reports only the names of guarded variables", () => {
    const names = guardNames({ OPENAI_API_KEY: "sk-live-value", OPENCODE_PASSWORD: "hunter2hunter2" })
    expect(names).toEqual(["OPENAI_API_KEY", "OPENCODE_PASSWORD"])
    expect(guardNames({ PATH: "/usr/bin" })).toEqual([])
  })

  test("masks credential shapes and the values of guarded variables", () => {
    const text = "401 sk-abcdefgh1234 ghp_abcdefgh1234 token=abc123 api_key=xyz Bearer-style ok"
    const masked = redact(text, ["hunter2hunter2"])
    expect(masked).not.toContain("sk-abcdefgh1234")
    expect(masked).not.toContain("ghp_abcdefgh1234")
    expect(masked).not.toContain("abc123")
    expect(masked).not.toContain("xyz")
    expect(masked).toContain("[redacted]")
    expect(redact("value hunter2hunter2 here", ["hunter2hunter2"])).toBe("value [redacted] here")
  })

  test("scrubs a secret that reached a case message", () => {
    const built = buildReport({
      runId: "run-1",
      startedAt: "2026-10-28T00:00:00.000Z",
      finishedAt: "2026-10-28T00:00:01.000Z",
      durationMs: 1,
      git: { head: "2e70336", branch: "main", dirty: 0, dirtyHash: "" },
      environment: { platform: "win32", release: "10.0", arch: "x64", bun: "1.4.4", node: "22", ci: false },
      guard: { blocked: [], overridden: [] },
      suites: [
        suiteResult({
          status: "fail",
          targets: [
            targetResult({
              exitCode: 1,
              cases: [caseEntry({ name: "leaks", status: "fail", message: "token=supersecretvalue" })],
            }),
          ],
        }),
      ],
      missing: [],
      secrets: ["supersecretvalue"],
    })
    const serialized = `${JSON.stringify(built)}\n${renderMarkdown(built)}`
    expect(serialized).not.toContain("supersecretvalue")
    expect(serialized).toContain("[redacted]")
  })
})

describe("arguments and paths", () => {
  test("parses the supported flags", () => {
    expect(parseArgs(["--list"])).toEqual({ mode: "list", timeoutMs: 300_000, ignoreEnvironment: false })
    expect(parseArgs(["--only", "mcp, isolation", "--out", "tmp/x", "--timeout", "60", "--ignore-environment"])).toEqual({
      mode: "run",
      only: ["mcp", "isolation"],
      out: "tmp/x",
      timeoutMs: 60_000,
      ignoreEnvironment: true,
    })
  })

  test("rejects unknown flags and an invalid timeout", () => {
    expect(() => parseArgs(["--nope"])).toThrow("unknown argument")
    expect(() => parseArgs(["--out"])).toThrow("needs a value")
    expect(() => parseArgs(["--timeout", "0"])).toThrow("positive number")
  })

  test("keys the default report directory to the commit", () => {
    expect(reportDirectory("D:/repo", "2e70336124b1abc")).toBe(path.join("D:/repo", "doc/fix/security", "2e70336124b1"))
    expect(reportDirectory("D:/repo", "2e70336124b1abc", "tmp/out")).toBe(path.resolve("D:/repo", "tmp/out"))
  })
})

describe("sandbox prerequisite", () => {
  // The preparation command is injected so the orchestration contract is checked without touching the
  // artifact or the operating system; the suite's own preflight runs it for real.
  const prepared = (status: number | null, stderr = "", stdout = "") => () => ({ status, stderr, stdout })

  test.skipIf(process.platform !== "win32")("keeps the suite runnable when preparation verifies the launcher", () => {
    expect(sandboxPreflight("D:/repo", prepared(0, "", "launcher: verified (reused)"))).toBeUndefined()
  })

  test.skipIf(process.platform !== "win32")("blocks the suite with the one reason preparation reported", () => {
    const reason = sandboxPreflight(
      "D:/repo",
      prepared(2, "launcher: blocked — integrity (hash_mismatch): rebuild with the documented command\n"),
    )
    expect(reason).toEqual({
      kind: "blocked",
      detail: "launcher: blocked — integrity (hash_mismatch): rebuild with the documented command",
    })
  })

  test.skipIf(process.platform !== "win32")("treats a preparation crash as a failure, not a blocked prerequisite", () => {
    // Only exit 2 is an explicit blocked verdict; anything else is the gate breaking.
    expect(sandboxPreflight("D:/repo", prepared(1, ""))?.kind).toBe("failed")
    expect(sandboxPreflight("D:/repo", prepared(3, ""))?.kind).toBe("failed")
    expect(sandboxPreflight("D:/repo", prepared(null))?.kind).toBe("failed")
  })

  test.skipIf(process.platform !== "win32")("blocks the suite when preparation cannot even report a reason", () => {
    expect(sandboxPreflight("D:/repo", prepared(null))?.detail).toContain("without a status")
  })

  test.skipIf(process.platform === "win32")("has no prerequisite on a platform without a launcher", () => {
    expect(sandboxPreflight("D:/repo", prepared(2))).toBeUndefined()
  })

  test("treats a missing launcher as a blocked suite, so the run cannot pass", () => {
    const blocked: SuiteResult = {
      id: "sandbox",
      title: "File-system and command sandbox",
      limitations: [],
      status: "blocked",
      notes: ["the AppContainer launcher is missing: C:/nope/openbots-sandbox.exe"],
      skipBudget: 0,
      counts: emptyCounts(),
      durationMs: 0,
      targets: [],
    }
    expect(reportStatus({ suites: [blocked], missing: [], guard: { blocked: [], overridden: [] } })).toBe("BLOCKED")
    expect(exitCodeFor("BLOCKED")).toBe(2)
  })
})
