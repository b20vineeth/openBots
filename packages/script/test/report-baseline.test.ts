import { describe, expect, test } from "bun:test"
import {
  buildTargets,
  classifyShape,
  executeCommand,
  leaves,
  parseArgs,
  parseCounts,
  readCapped,
  safeName,
  totals,
  workspacePatterns,
} from "../src/report-baseline"
import type { Result } from "../src/report-baseline"

describe("workspace patterns", () => {
  test("reads the package patterns from the root manifest", () => {
    expect(workspacePatterns({ workspaces: { packages: ["packages/*", "services/*"] } })).toEqual([
      "packages/*",
      "services/*",
    ])
  })

  test("returns nothing for a manifest without workspaces", () => {
    expect(workspacePatterns({ name: "root" })).toEqual([])
  })

  test("rejects a workspaces field that is not an object", () => {
    expect(workspacePatterns({ workspaces: ["packages/*"] })).toEqual([])
    expect(workspacePatterns(null)).toEqual([])
  })
})

describe("leaf expansion", () => {
  test("expands a composite script into its named leaves", () => {
    const scripts = {
      test: "bun run test:unit && bun run test:browser",
      "test:unit": "bun test src",
      "test:browser": "bun test test-browser",
    }
    expect(leaves(scripts, "test")).toEqual([
      { script: "test:unit", command: "bun test src" },
      { script: "test:browser", command: "bun test test-browser" },
    ])
  })

  test("keeps a custom runner as one leaf because it forwards arguments itself", () => {
    expect(leaves({ test: "bun run script/test.ts" }, "test")).toEqual([
      { script: "test", command: "bun run script/test.ts" },
    ])
  })

  test("stops on a script that calls itself", () => {
    expect(leaves({ test: "bun run test" }, "test")).toEqual([])
  })

  test("returns nothing when the package has no test script", () => {
    expect(leaves({ build: "bun run script/build.ts" }, "test")).toEqual([])
  })

  test("splits a chain of three scripts", () => {
    const scripts = { test: "bun run a && bun run b && bun run c", a: "bun test a", b: "bun test b", c: "bun test c" }
    expect(leaves(scripts, "test").map((leaf) => leaf.script)).toEqual(["a", "b", "c"])
  })
})

describe("shape classification", () => {
  test("recognises a bun suite", () => {
    expect(classifyShape("bun test --only-failures")).toBe("bun")
    expect(classifyShape("bun test src --only-failures")).toBe("bun")
  })

  test("recognises a playwright suite", () => {
    expect(classifyShape("playwright test --config playwright.components.config.ts")).toBe("playwright")
  })

  test("treats everything else as a custom runner", () => {
    expect(classifyShape("bun run script/test.ts")).toBe("custom")
    expect(classifyShape("bunx tsx run-tests.ts")).toBe("custom")
  })

  test("does not match a longer word that merely starts with test", () => {
    expect(classifyShape("bun testing")).toBe("custom")
  })
})

describe("target building", () => {
  test("builds one id per leaf, sorted, and skips packages without a test script", () => {
    const targets = buildTargets([
      {
        name: "@openbots/app",
        dir: "packages/app",
        scripts: {
          test: "bun run test:unit && bun run test:browser",
          "test:unit": "bun test src",
          "test:browser": "bun test browser",
        },
      },
      { name: "@openbots/core", dir: "packages/core", scripts: { test: "bun run script/test.ts" } },
      { name: "@openbots/lint", dir: "packages/lint", scripts: { build: "bun build" } },
    ])
    expect(targets.map((target) => target.id)).toEqual([
      "@openbots/app#test:browser",
      "@openbots/app#test:unit",
      "@openbots/core#test",
    ])
    expect(targets.map((target) => target.shape)).toEqual(["bun", "bun", "custom"])
  })
})

describe("argument parsing", () => {
  test("defaults to discovery only, so nothing runs unless asked", () => {
    expect(parseArgs([])).toEqual({ mode: "list", resume: false, includeBrowser: false, timeoutMs: 1_200_000 })
  })

  test("reads execution options", () => {
    const options = parseArgs(["--run", "--only", "@openbots/util", "--resume", "--include-browser", "--out", ".tmp/x"])
    expect(options).toEqual({
      mode: "run",
      only: "@openbots/util",
      resume: true,
      includeBrowser: true,
      out: ".tmp/x",
      timeoutMs: 1_200_000,
    })
  })

  test("converts the timeout from seconds to milliseconds", () => {
    expect(parseArgs(["--run", "--timeout", "30"]).timeoutMs).toBe(30_000)
  })

  test("refuses an unknown flag instead of ignoring it", () => {
    expect(() => parseArgs(["--runs"])).toThrow("unknown argument --runs")
  })

  test("refuses a flag without its value", () => {
    expect(() => parseArgs(["--only"])).toThrow("--only needs a value")
  })

  test("refuses a timeout that is not a positive number", () => {
    expect(() => parseArgs(["--timeout", "0"])).toThrow("positive number of seconds")
    expect(() => parseArgs(["--timeout", "abc"])).toThrow("positive number of seconds")
  })
})

describe("result totals", () => {
  test("counts each status separately", () => {
    const results = [result("pass"), result("pass"), result("fail"), result("skip"), result("not-run")]
    expect(totals(results)).toEqual({ pass: 2, fail: 1, skip: 1, notRun: 1 })
  })

  test("counts an empty run as empty rather than zero-filled garbage", () => {
    expect(totals([])).toEqual({ pass: 0, fail: 0, skip: 0, notRun: 0 })
  })
})

describe("artifact names", () => {
  test("maps a target id to a portable file name", () => {
    expect(safeName("@openbots/app#test:unit")).toBe("_openbots_app_test_unit")
  })
})

describe("junit counts", () => {
  test("counts cases once when a describe suite is nested inside the file suite", () => {
    const xml = [
      '<testsuites><testsuite name="src/a.test.ts" tests="2" failures="1" skipped="0">',
      '<testsuite name="group" tests="2" failures="1">',
      '<testcase name="passes" file="src/a.test.ts"/>',
      '<testcase name="fails" file="src/a.test.ts"><failure message="boom"/></testcase>',
      "</testsuite></testsuite></testsuites>",
    ].join("")
    expect(parseCounts(xml)).toEqual({ tests: 2, failures: 1, errors: 0, skipped: 0 })
  })

  test("separates skipped, errored and failed cases", () => {
    const xml = [
      '<testsuites><testsuite name="src/b.test.ts">',
      "<testcase name=\"a\"/>",
      "<testcase name=\"b\"><skipped message=\"needs a browser\"/></testcase>",
      "<testcase name=\"c\"><error message=\"threw\"/></testcase>",
      "<testcase name=\"d\"><failure message=\"assert\"/></testcase>",
      "</testsuite></testsuites>",
    ].join("")
    expect(parseCounts(xml)).toEqual({ tests: 4, failures: 1, errors: 1, skipped: 1 })
  })

  test("counts nothing for an empty report", () => {
    expect(parseCounts("<testsuites></testsuites>")).toEqual({ tests: 0, failures: 0, errors: 0, skipped: 0 })
  })
})

describe("log capping", () => {
  test("keeps the head of the stream and reports truncation", async () => {
    const stream = new Blob(["0123456789"]).stream()
    expect(await readCapped(stream, 4)).toEqual({ text: "0123", truncated: true })
  })

  test("keeps a short stream whole", async () => {
    const stream = new Blob(["abc"]).stream()
    expect(await readCapped(stream, 100)).toEqual({ text: "abc", truncated: false })
  })

  test("treats a missing stream as empty output", async () => {
    expect(await readCapped(undefined, 100)).toEqual({ text: "", truncated: false })
  })
})

describe("command execution", () => {
  test("records a clean exit", async () => {
    const execution = await executeCommand({
      cmd: [process.execPath, "-e", "process.exit(0)"],
      cwd: process.cwd(),
      env: process.env,
      timeoutMs: 30_000,
    })
    expect(execution.exitCode).toBe(0)
    expect(execution.timedOut).toBe(false)
  })

  test("keeps the exit code and stderr of a failing command", async () => {
    const execution = await executeCommand({
      cmd: [process.execPath, "-e", "console.error('boom'); process.exit(3)"],
      cwd: process.cwd(),
      env: process.env,
      timeoutMs: 30_000,
    })
    expect(execution.exitCode).toBe(3)
    expect(execution.timedOut).toBe(false)
    expect(execution.stderr.text).toContain("boom")
  })

  test("kills a command that exceeds its timeout and reports it as timed out", async () => {
    const execution = await executeCommand({
      cmd: [process.execPath, "-e", "setTimeout(() => {}, 30000)"],
      cwd: process.cwd(),
      env: process.env,
      timeoutMs: 300,
    })
    expect(execution.timedOut).toBe(true)
    expect(execution.durationMs).toBeLessThan(20_000)
  })
})

function result(status: Result["status"]): Result {
  return {
    id: `@openbots/x#test-${status}`,
    name: "@openbots/x",
    script: `test-${status}`,
    shape: "bun",
    status,
    exitCode: status === "pass" ? 0 : 1,
    durationMs: 1,
    timedOut: status === "not-run",
    reused: false,
  }
}
