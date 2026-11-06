import { describe, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { parseDocument, parseKnownFailures, parseTriage, renderMarkdown, summarize, writeReport } from "../src/baseline-report"
import { parseConsole, parseJunit } from "../src/baseline-report"
import type { BaselineDocument } from "../src/baseline-report"
import type { Result } from "../src/report-baseline"

describe("junit parsing", () => {
  test("reads case identity, location and duration", () => {
    const cases = parseJunit(
      '<testsuites><testsuite name="src/a.test.ts"><testcase name="adds" classname="math" file="src\\a.test.ts" line="12" time="0.004" /></testsuite></testsuites>',
    )
    expect(cases).toEqual([
      {
        name: "adds",
        suite: "math",
        file: "src/a.test.ts",
        line: 12,
        status: "pass",
        errored: false,
        durationMs: 4,
        message: undefined,
      },
    ])
  })

  test("ignores misleading suite attributes and counts cases only", () => {
    const cases = parseJunit(
      '<testsuites><testsuite tests="99" failures="9"><testcase name="a" file="src/a.test.ts"/><testcase name="b" file="src/a.test.ts"/></testsuite></testsuites>',
    )
    expect(cases).toHaveLength(2)
  })

  test("separates failures, errors and declared skips", () => {
    const cases = parseJunit(
      [
        "<testsuites><testsuite>",
        '<testcase name="fails" file="a.test.ts"><failure message="expected 1 to be 2"/></testcase>',
        '<testcase name="errors" file="a.test.ts"><error message="boom"/></testcase>',
        '<testcase name="skips" file="a.test.ts"><skipped message="needs a browser"/></testcase>',
        "</testsuite></testsuites>",
      ].join(""),
    )
    expect(cases.map((entry) => [entry.name, entry.status, entry.errored])).toEqual([
      ["errors", "fail", true],
      ["fails", "fail", false],
      ["skips", "skip", false],
    ])
    expect(cases.find((entry) => entry.name === "fails")?.message).toBe("expected 1 to be 2")
  })

  test("decodes entities in names and messages", () => {
    const cases = parseJunit(
      '<testcase name="a &amp; b" file="a.test.ts"><failure message="&quot;x&quot; &lt; y"/></testcase>',
    )
    expect(cases[0].name).toBe("a & b")
    expect(cases[0].message).toBe('"x" < y')
  })
})

describe("console cross-check", () => {
  test("reads the summary line Bun prints after a run", () => {
    expect(parseConsole(" 12 pass\n 1 fail\n 2 skip\n\nRan 15 tests across 3 files. [1.2s]\n")).toEqual({
      ran: 15,
      files: 3,
      pass: 12,
      fail: 1,
      skip: 2,
    })
  })

  test("returns undefined counts when the log has no summary", () => {
    expect(parseConsole("partial output")).toEqual({
      ran: undefined,
      files: undefined,
      pass: undefined,
      fail: undefined,
      skip: undefined,
    })
  })
})

describe("successful suite reporting", () => {
  test("reports a clean suite as passing with all of its cases", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test" })]),
      { junit: { "@openbots/a#test": xml({ passes: 3 }) }, logs: { "@openbots/a#test": "Ran 3 tests across 1 files." }, knownFailures: [] },
    )
    expect(summary.totals.targets).toEqual({ pass: 1, fail: 0, skip: 0, notRun: 0, executionError: 0 })
    expect(summary.totals.cases).toEqual({ total: 3, pass: 3, fail: 0, skip: 0, known: 0, newFailures: 0 })
    expect(summary.failures).toEqual([])
    expect(summary.warnings).toEqual([])
  })
})

describe("failed suite reporting", () => {
  test("keeps the failing case with its location and message, and counts it as new", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "fail", exitCode: 1 })]),
      {
        junit: { "@openbots/a#test": xml({ passes: 2, failures: [["breaks", "src/a.test.ts", 9, "expected 1 to be 2"]] }) },
        logs: {},
        knownFailures: [],
      },
    )
    expect(summary.totals.targets.fail).toBe(1)
    expect(summary.totals.cases.fail).toBe(1)
    expect(summary.totals.cases.newFailures).toBe(1)
    expect(summary.failures).toEqual([
      {
        target: "@openbots/a#test",
        package: "@openbots/a",
        suite: "group",
        file: "src/a.test.ts",
        line: 9,
        name: "breaks",
        status: "fail",
        errored: false,
        durationMs: 2,
        message: "expected 1 to be 2",
        known: false,
        ownerWP: undefined,
      },
    ])
  })
})

describe("skipped tests", () => {
  test("counts a declared skip as skip rather than as a pass or a failure", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test" })]),
      { junit: { "@openbots/a#test": xml({ passes: 2, skips: [["needs a display", "src/a.test.ts", 4]] }) }, logs: {}, knownFailures: [] },
    )
    expect(summary.totals.cases).toEqual({ total: 3, pass: 2, fail: 0, skip: 1, known: 0, newFailures: 0 })
    expect(summary.targets[0].cases.skip).toBe(1)
  })

  test("counts a suite skipped by policy as skip and lists it among the not-executed", () => {
    const summary = summarize(
      document([target({ id: "@openbots/app#test:e2e", status: "skip", reason: "Playwright suite excluded", exitCode: null })]),
      { junit: {}, logs: {}, knownFailures: [] },
    )
    expect(summary.totals.targets).toEqual({ pass: 0, fail: 0, skip: 1, notRun: 0, executionError: 0 })
    expect(summary.notRun).toEqual([
      { id: "@openbots/app#test:e2e", status: "skip", reason: "Playwright suite excluded" },
    ])
  })
})

describe("execution errors", () => {
  test("a non-zero exit with no junit is an execution error, never a pass", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "fail", exitCode: 3 })]),
      { junit: {}, logs: { "@openbots/a#test": "Error: Cannot find module './missing'" }, knownFailures: [] },
    )
    expect(summary.targets[0].status).toBe("execution-error")
    expect(summary.targets[0].reason).toBe("exited 3 without reporting a test verdict")
    expect(summary.totals.targets.executionError).toBe(1)
    expect(summary.totals.cases.total).toBe(0)
  })

  test("a suite that reports failures but exits 0 is inconsistent and reported as an execution error", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "pass", exitCode: 0 })]),
      { junit: { "@openbots/a#test": xml({ passes: 1, failures: [["breaks", "src/a.test.ts", 2, "no"]] }) }, logs: {}, knownFailures: [] },
    )
    expect(summary.targets[0].status).toBe("execution-error")
    expect(summary.targets[0].reason).toBe("reported 1 failing case(s) but exited 0")
  })

  test("a non-zero exit with no failing case is an execution error rather than a failure", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "fail", exitCode: 2 })]),
      { junit: { "@openbots/a#test": xml({ passes: 4 }) }, logs: {}, knownFailures: [] },
    )
    expect(summary.targets[0].status).toBe("execution-error")
    expect(summary.targets[0].reason).toBe("exited 2 without a failing test case")
  })
})

describe("missing or incomplete output", () => {
  test("a clean exit with no junit is not run, not a pass", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "pass", exitCode: 0 })]),
      { junit: {}, logs: {}, knownFailures: [] },
    )
    expect(summary.totals.targets).toEqual({ pass: 0, fail: 0, skip: 0, notRun: 1, executionError: 0 })
    expect(summary.targets[0].reason).toBe("reported no test cases")
  })

  test("a truncated junit file yields no cases instead of inventing results", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "pass", exitCode: 0 })]),
      { junit: { "@openbots/a#test": "<testsuites><testsuite><testcase name=\"partial\"" }, logs: {}, knownFailures: [] },
    )
    expect(summary.totals.cases.total).toBe(0)
    expect(summary.targets[0].status).toBe("not-run")
  })

  test("a missing log does not crash and produces no consistency warning", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test" })]),
      { junit: { "@openbots/a#test": xml({ passes: 1 }) }, logs: {}, knownFailures: [] },
    )
    expect(summary.warnings).toEqual([])
  })

  test("warns when junit and the console disagree on the case count", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test" })]),
      { junit: { "@openbots/a#test": xml({ passes: 2 }) }, logs: { "@openbots/a#test": "Ran 3 tests across 1 files." }, knownFailures: [] },
    )
    expect(summary.warnings).toEqual(["@openbots/a#test: junit holds 2 case(s) but the console ran 3"])
  })
})

describe("summary totals", () => {
  test("agree across targets, cases and statuses", () => {
    const summary = summarize(
      document([
        target({ id: "@openbots/a#test" }),
        target({ id: "@openbots/b#test", status: "fail", exitCode: 1 }),
        target({ id: "@openbots/c#test:e2e", shape: "playwright", status: "skip", reason: "browser" }),
        target({ id: "@openbots/d#test", status: "fail", exitCode: 7 }),
        target({ id: "@openbots/e#test", status: "not-run", timedOut: true, reason: "timed out after 1200s" }),
      ]),
      {
        junit: { "@openbots/a#test": xml({ passes: 2 }), "@openbots/b#test": xml({ passes: 1, failures: [["x", "src/b.test.ts", 1, "no"]] }) },
        logs: {},
        knownFailures: [],
      },
    )
    expect(summary.totals.targets).toEqual({ pass: 1, fail: 1, skip: 1, notRun: 1, executionError: 1 })
    expect(summary.totals.cases).toEqual({ total: 4, pass: 3, fail: 1, skip: 0, known: 0, newFailures: 1 })
    expect(summary.targets.reduce((sum, entry) => sum + entry.cases.total, 0)).toBe(summary.totals.cases.total)
  })
})

describe("known failures", () => {
  test("a documented allowlist entry marks the case known and keeps it out of new failures", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "fail", exitCode: 1 })]),
      {
        junit: { "@openbots/a#test": xml({ passes: 1, failures: [["flaky", "src/a.test.ts", 5, "timeout"]] }) },
        logs: {},
        knownFailures: [
          { package: "@openbots/a", test: "flaky", ownerWP: "WP-99", reason: "recorded flake", addedAt: "2026-10-28" },
        ],
      },
    )
    expect(summary.totals.cases).toEqual({ total: 2, pass: 1, fail: 1, skip: 0, known: 1, newFailures: 0 })
    expect(summary.failures).toEqual([])
    expect(summary.knownFailures[0].ownerWP).toBe("WP-99")
    expect(summary.warnings).toEqual([])
  })

  test("an allowlist entry that matches nothing is reported as a warning", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test" })]),
      {
        junit: { "@openbots/a#test": xml({ passes: 1 }) },
        logs: {},
        knownFailures: [
          { package: "@openbots/a", test: "gone", ownerWP: "WP-99", reason: "fixed", addedAt: "2026-10-01" },
        ],
      },
    )
    expect(summary.warnings).toEqual(["allowlist entry matched no test: @openbots/a#gone (WP-99)"])
  })
})

describe("failure ownership", () => {
  test("attributes a failing case to a defect and owner without turning it into a pass", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "fail", exitCode: 1 })]),
      {
        junit: { "@openbots/a#test": xml({ passes: 1, failures: [["breaks", "src/a.test.ts", 9, "no"]] }) },
        logs: {},
        knownFailures: [],
        triage: {
          failures: [
            {
              package: "@openbots/a",
              file: "src/a.test.ts",
              test: "breaks",
              defect: "OB-003/D01",
              owner: "WP-99",
              reason: "stale expectation",
              addedAt: "2026-11-06",
            },
          ],
          skips: [],
        },
      },
    )
    expect(summary.failures[0].owner).toBe("WP-99")
    expect(summary.failures[0].defect).toBe("OB-003/D01")
    expect(summary.totals.cases).toEqual({ total: 2, pass: 1, fail: 1, skip: 0, known: 0, newFailures: 1 })
    expect(summary.triage.failures).toEqual({ owned: 1, unowned: 0 })
    expect(summary.warnings).toEqual([])
  })

  test("a triage entry that matches nothing is a warning, and the failure stays unowned", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "fail", exitCode: 1 })]),
      {
        junit: { "@openbots/a#test": xml({ passes: 1, failures: [["breaks", "src/a.test.ts", 9, "no"]] }) },
        logs: {},
        knownFailures: [],
        triage: {
          failures: [
            {
              package: "@openbots/a",
              file: "src/a.test.ts",
              test: "gone",
              defect: "OB-003/D99",
              owner: "WP-99",
              reason: "fixed already",
              addedAt: "2026-11-06",
            },
          ],
          skips: [],
        },
      },
    )
    expect(summary.triage.failures).toEqual({ owned: 0, unowned: 1 })
    expect(summary.warnings).toEqual(["triage entry matched no failing test: @openbots/a#src/a.test.ts#gone (OB-003/D99)"])
  })
})

describe("skip reasons", () => {
  test("explains every skipped case in a file from its declared condition", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test" })]),
      {
        junit: {
          "@openbots/a#test": xml({
            passes: 1,
            skips: [
              ["one", "src/a.test.ts", 1],
              ["two", "src/a.test.ts", 2],
            ],
          }),
        },
        logs: {},
        knownFailures: [],
        triage: {
          failures: [],
          skips: [
            {
              package: "@openbots/a",
              file: "src/a.test.ts",
              reason: "the oracle only runs on unix shells",
              condition: 'describe.skipIf(process.platform === "win32")',
              addedAt: "2026-11-06",
            },
          ],
        },
      },
    )
    expect(summary.triage.skips).toEqual({ explained: 2, unexplained: 0 })
    expect(summary.skipReasons).toEqual([
      {
        package: "@openbots/a",
        file: "src/a.test.ts",
        reason: "the oracle only runs on unix shells",
        condition: 'describe.skipIf(process.platform === "win32")',
        addedAt: "2026-11-06",
        cases: 2,
      },
    ])
  })

  test("counts a skip whose file has no declared condition as unexplained", () => {
    const summary = summarize(document([target({ id: "@openbots/a#test" })]), {
      junit: {
        "@openbots/a#test":
          '<testsuite><testcase name="gone" classname="group" file="src/b.test.ts" line="1"><skipped/></testcase></testsuite>',
      },
      logs: {},
      knownFailures: [],
      triage: {
        failures: [],
        skips: [
          { package: "@openbots/a", file: "src/a.test.ts", reason: "unused", condition: "test.skip", addedAt: "2026-11-06" },
        ],
      },
    })
    expect(summary.triage.skips).toEqual({ explained: 0, unexplained: 1 })
    expect(summary.skipReasons[0].cases).toBe(0)
    expect(summary.warnings).toEqual(["triage skip entry matched no skipped test: @openbots/a#src/a.test.ts"])
  })

  test("renders ownership and skip reasons in the markdown", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test", status: "fail", exitCode: 1 })]),
      {
        junit: {
          "@openbots/a#test": xml({ failures: [["breaks", "src/a.test.ts", 9, "no"]], skips: [["later", "src/a.test.ts", 3]] }),
        },
        logs: {},
        knownFailures: [],
        triage: {
          failures: [
            {
              package: "@openbots/a",
              file: "src/a.test.ts",
              test: "breaks",
              defect: "OB-003/D01",
              owner: "WP-99",
              reason: "stale expectation",
              addedAt: "2026-11-06",
            },
          ],
          skips: [
            {
              package: "@openbots/a",
              file: "src/a.test.ts",
              reason: "needs a display",
              condition: "test.skipIf(!hasDisplay)",
              addedAt: "2026-11-06",
            },
          ],
        },
      },
    )
    const markdown = renderMarkdown(summary)
    expect(markdown).toContain("| OB-003/D01 | WP-99 | 1 | @openbots/a#test |")
    expect(markdown).toContain("| @openbots/a | src/a.test.ts | 1 | test.skipIf(!hasDisplay) | needs a display |")
    expect(markdown).toContain("owner WP-99")
    expect(renderMarkdown(summarize(document([target({ id: "@openbots/a#test" })]), { junit: {}, logs: {}, knownFailures: [], triage: { failures: [], skips: [] } }))).toContain(
      "Attribution: **0** of 0 new failures have an owner",
    )
  })
})

describe("triage boundary", () => {
  test("defaults to an empty triage when no file is present", () => {
    expect(parseTriage({})).toEqual({ failures: [], skips: [] })
  })

  test("refuses a failure entry without a defect, owner and reason", () => {
    expect(() => parseTriage({ failures: [{ package: "@openbots/a", file: "src/a.test.ts", test: "x" }], skips: [] })).toThrow(
      "needs package, file, test, defect, owner, reason and addedAt",
    )
  })

  test("refuses a skip entry without a condition", () => {
    expect(() => parseTriage({ failures: [], skips: [{ package: "@openbots/a", file: "src/a.test.ts", reason: "r" }] })).toThrow(
      "needs package, file, reason, condition and addedAt",
    )
  })

  test("reads triage.json from the run directory", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "wp03-triage-"))
    const entry = target({ id: "@openbots/a#test", status: "fail", exitCode: 1 })
    const baseline = {
      schemaVersion: 1,
      generatedAt: "2026-10-28T00:00:00.000Z",
      preflight: preflight("abcdef123456"),
      targets: [{ ...entry, junit: "raw/a.xml", log: "raw/a.log" }],
    }
    await Bun.write(path.join(directory, "baseline.json"), JSON.stringify(baseline))
    await Bun.write(
      path.join(directory, "raw", "a.xml"),
      xml({ passes: 1, failures: [["breaks", "src/a.test.ts", 9, "no"]], skips: [["later", "src/a.test.ts", 3]] }),
    )
    await Bun.write(path.join(directory, "raw", "a.log"), " 1 pass\n 1 fail\n 1 skip\nRan 3 tests across 1 files. [0.1s]\n")
    await Bun.write(
      path.join(directory, "triage.json"),
      JSON.stringify({
        failures: [
          {
            package: "@openbots/a",
            file: "src/a.test.ts",
            test: "breaks",
            defect: "OB-003/D01",
            owner: "WP-99",
            reason: "stale expectation",
            addedAt: "2026-11-06",
          },
        ],
        skips: [
          {
            package: "@openbots/a",
            file: "src/a.test.ts",
            reason: "needs a display",
            condition: "test.skipIf(!hasDisplay)",
            addedAt: "2026-11-06",
          },
        ],
      }),
    )

    const summary = await writeReport(".", directory)
    expect(summary.triage).toEqual({ failures: { owned: 1, unowned: 0 }, skips: { explained: 1, unexplained: 0 } })
    const stored = await Bun.file(path.join(directory, "summary.json")).json()
    expect(stored.triage).toEqual(summary.triage)
    await rm(directory, { recursive: true, force: true })
  })
})

describe("markdown and JSON consistency", () => {
  test("the markdown states the same totals and identities as the JSON", () => {
    const summary = summarize(
      document([target({ id: "@openbots/a#test" }), target({ id: "@openbots/b#test", status: "fail", exitCode: 1 })], "abcdef123456"),
      {
        junit: {
          "@openbots/a#test": xml({ passes: 2 }),
          "@openbots/b#test": xml({ passes: 1, failures: [["breaks", "src/b.test.ts", 3, "no"]] }),
        },
        logs: {},
        knownFailures: [],
      },
    )
    const markdown = renderMarkdown(summary)

    expect(summary.head).toBe("abcdef123456")
    expect(markdown).toContain("# Baseline summary — abcdef123456")
    expect(markdown).toContain(`| pass | ${summary.totals.targets.pass} |`)
    expect(markdown).toContain(`| fail | ${summary.totals.targets.fail} |`)
    expect(markdown).toContain(`Cases: **${summary.totals.cases.total}** total`)
    for (const entry of summary.targets) {
      expect(markdown).toContain(`| ${entry.package} |`)
    }
    expect(markdown).toContain("src/b.test.ts:3")
    expect(markdown).toContain("`@openbots/b#test`")
  })
})

describe("determinism", () => {
  test("the same document produces an identical summary and markdown, independent of input order", () => {
    const first = target({ id: "@openbots/a#test" })
    const second = target({ id: "@openbots/b#test", status: "fail", exitCode: 1 })
    const inputs = {
      junit: { "@openbots/a#test": xml({ passes: 1 }), "@openbots/b#test": xml({ failures: [["b", "src/b.test.ts", 1, "no"]] }) },
      logs: {},
      knownFailures: [],
    }
    const forward = summarize(document([first, second]), inputs)
    const reversed = summarize(document([second, first]), inputs)

    expect(forward).toEqual(reversed)
    expect(renderMarkdown(forward)).toBe(renderMarkdown(reversed))
    expect(forward.generatedAt).toBe("2026-10-28T00:00:00.000Z")
  })
})

describe("document boundary", () => {
  test("refuses a file that is not a baseline document", () => {
    expect(() => parseDocument({})).toThrow("has no targets array")
    expect(() => parseDocument(null)).toThrow("is not an object")
  })

  test("refuses an allowlist without documented evidence", () => {
    expect(() => parseKnownFailures([{ package: "@openbots/a", test: "x" }])).toThrow(
      "needs ownerWP, reason and addedAt",
    )
  })
})

describe("report writing", () => {
  test("writes summary.json and summary.md from a run directory", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "wp03-report-"))
    const entry = target({ id: "@openbots/a#test" })
    const document = {
      schemaVersion: 1,
      generatedAt: "2026-10-28T00:00:00.000Z",
      preflight: preflight("abcdef123456"),
      targets: [{ ...entry, junit: "raw/a.xml", log: "raw/a.log" }],
    }
    await Bun.write(path.join(directory, "baseline.json"), JSON.stringify(document))
    await Bun.write(path.join(directory, "raw", "a.xml"), xml({ passes: 2, skips: [["later", "src/a.test.ts", 3]] }))
    await Bun.write(path.join(directory, "raw", "a.log"), " 2 pass\n 0 fail\n 1 skip\nRan 3 tests across 1 files. [0.1s]\n")

    const summary = await writeReport(".", directory)
    const stored = await Bun.file(path.join(directory, "summary.json")).json()
    const markdown = await Bun.file(path.join(directory, "summary.md")).text()

    expect(summary.totals.cases).toEqual({ total: 3, pass: 2, fail: 0, skip: 1, known: 0, newFailures: 0 })
    expect(stored).toEqual(JSON.parse(JSON.stringify(summary)))
    expect(markdown).toBe(renderMarkdown(summary))
    expect(stored.targets[0].junit).toBe("raw/a.xml")
    await rm(directory, { recursive: true, force: true })
  })

  test("refuses a directory without a run", async () => {
    const directory = await mkdtemp(path.join(tmpdir(), "wp03-empty-"))
    expect(writeReport(".", directory)).rejects.toThrow("has no baseline.json")
    await rm(directory, { recursive: true, force: true })
  })
})

function target(overrides: Partial<Result> & { id: string }): Result {
  return {
    name: overrides.id.split("#")[0],
    script: overrides.id.split("#")[1] ?? "test",
    shape: "bun",
    status: "pass",
    exitCode: 0,
    durationMs: 10,
    timedOut: false,
    reused: false,
    ...overrides,
  }
}

function document(targets: Result[], head = "abcdef123456"): BaselineDocument {
  return {
    schemaVersion: 1,
    generatedAt: "2026-10-28T00:00:00.000Z",
    preflight: preflight(head),
    targets,
  }
}

function preflight(head: string) {
  return {
    head,
    branch: "main",
    bun: "1.4.4",
    typescript: "7.1.0",
    platform: "win32",
    arch: "x64",
    totalMemoryMiB: 16000,
    flags: { ci: false },
  }
}

function xml(input: { passes?: number; failures?: [string, string, number, string][]; skips?: [string, string, number][] }) {
  const cases = [
    ...Array.from({ length: input.passes ?? 0 }, (_, index) =>
      `<testcase name="passes ${index}" classname="group" file="src/a.test.ts" line="${index + 1}" time="0.001" />`,
    ),
    ...(input.failures ?? []).map(
      ([name, file, line, message]) =>
        `<testcase name="${name}" classname="group" file="${file}" line="${line}" time="0.002"><failure message="${message.replaceAll('"', "&quot;")}"/></testcase>`,
    ),
    ...(input.skips ?? []).map(
      ([name, file, line]) =>
        `<testcase name="${name}" classname="group" file="${file}" line="${line}" time="0"><skipped message="${name}"/></testcase>`,
    ),
  ]
  return `<testsuites><testsuite name="src/a.test.ts">${cases.join("")}</testsuite></testsuites>`
}
