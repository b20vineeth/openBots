import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import type { Playwright } from "@openbots/schema/playwright"
import type { Prepared } from "../src/playwright/runner.js"
import { check, finish, prepare, run, signature } from "../src/playwright/runner.js"

const APP = path.resolve(import.meta.dir, "../../app")
const temporary: string[] = []

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

async function project(directory = APP) {
  const root = await mkdtemp(path.join(directory, ".tmp-ob09-"))
  temporary.push(root)
  await Bun.write(path.join(root, "example.spec.ts"), 'import { test } from "@playwright/test"\ntest("example", () => {})\n')
  return root
}

function suite(title: string, specs: readonly { title: string; status: string; error?: string }[]) {
  return {
    suites: [
      {
        title,
        specs: specs.map((spec) => ({
          title: spec.title,
          ok: spec.status === "passed",
          tests: [
            {
              results: [
                {
                  status: spec.status,
                  duration: 7,
                  ...(spec.error === undefined ? {} : { error: { message: spec.error } }),
                },
              ],
            },
          ],
        })),
      },
    ],
  }
}

const outcome = (exitCode = 0) => ({ exitCode })

async function report(prepared: Prepared, value: unknown) {
  await Bun.write(prepared.reportPath, JSON.stringify(value))
}

const settle = <A, E>(effect: Effect.Effect<A, E>) =>
  Effect.runPromise(effect.pipe(Effect.catch((error) => Effect.succeed({ failure: error }))))

describe("playwright runner preparation", () => {
  test("accepts a spec file inside the project", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    expect(prepared.tests).toBe("example.spec.ts")
    expect(prepared.engine).toBe("chromium")
    expect(prepared.command).toContain("playwright.config.cjs")
    expect(path.dirname(prepared.runDirectory)).toBe(path.join(root, ".openbots", "playwright", "runs"))
  })

  test("refuses a path outside the project", async () => {
    const root = await project()
    const outside = path.join(APP, `outside-${crypto.randomUUID()}.spec.ts`)
    await Bun.write(outside, "test")
    temporary.push(outside)
    const result = await settle(prepare({ root, projectID: "p", sessionID: "s", tests: `../${path.basename(outside)}` }))
    expect("failure" in result && result.failure.code).toBe("unauthorized_path")
  })

  test("reports a missing test path instead of inventing one", async () => {
    const root = await project()
    const result = await settle(prepare({ root, projectID: "p", sessionID: "s", tests: "missing.spec.ts" }))
    expect("failure" in result && result.failure.code).toBe("missing_test")
  })

  test("reports an unavailable Playwright runtime with an actionable message", async () => {
    const root = await mkdtemp(path.join(os.tmpdir(), "ob09-"))
    temporary.push(root)
    await Bun.write(path.join(root, "example.spec.ts"), "test")
    const result = await settle(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    expect("failure" in result && result.failure.code).toBe("runtime_missing")
    if ("failure" in result) expect(result.failure.message).toContain("@playwright/test")
  })

  test("refuses to overwrite an execution with the same ID", async () => {
    const root = await project()
    const input = { root, projectID: "p", sessionID: "s", tests: "example.spec.ts", executionID: "execution-12345" }
    await Effect.runPromise(prepare(input))
    const result = await settle(prepare(input))
    expect("failure" in result && result.failure.code).toBe("duplicate")
  })

  test("clamps the retry limit to the supported maximum", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(
      prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts", retries: 99 }),
    )
    expect(prepared.retries).toBe(5)
    expect(await Bun.file(prepared.configPath).text()).toContain("retries: 5")
  })
})

describe("playwright runner results", () => {
  test("passes only when the report and process agree", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    await report(prepared, suite("login", [{ title: "signs in", status: "passed" }]))
    const execution = await Effect.runPromise(finish(prepared, outcome()))
    expect(execution.status).toBe("PASSED")
    expect(execution.totals).toEqual({ total: 1, passed: 1, failed: 0, skipped: 0, timedOut: 0 })
  })

  test("fails a run with a failed assertion even when the process exits zero", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    await report(
      prepared,
      suite("login", [{ title: "signs in", status: "failed", error: "Expected heading; token=supersecret" }]),
    )
    const execution = await Effect.runPromise(finish(prepared, outcome(0)))
    expect(execution.status).toBe("FAILED")
    expect(execution.totals.failed).toBe(1)
    expect(execution.diagnostics).toHaveLength(1)
    expect(execution.error).not.toContain("supersecret")
    expect(execution.error).toContain("[redacted]")
    expect(signature(execution)).toContain("browser:chromium|login › signs in")
  })

  test("fails a run whose process fails despite a passing report", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    await report(prepared, suite("login", [{ title: "signs in", status: "passed" }]))
    const execution = await Effect.runPromise(finish(prepared, outcome(2)))
    expect(execution.status).toBe("FAILED")
    expect(execution.error).toContain("exited with code 2")
  })

  test("reports a timeout and a cancellation as terminal, not passed", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    await report(prepared, suite("login", [{ title: "signs in", status: "passed" }]))
    expect((await Effect.runPromise(finish(prepared, { timedOut: true }))).status).toBe("TIMED_OUT")
    expect((await Effect.runPromise(finish(prepared, { cancelled: true }))).status).toBe("CANCELLED")
  })

  test("blocks a missing or malformed report", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    const missing = await Effect.runPromise(finish(prepared, outcome(0)))
    expect(missing.status).toBe("BLOCKED")
    expect(missing.error).toContain("no JSON report")
    await Bun.write(prepared.reportPath, "{not json")
    const malformed = await Effect.runPromise(finish(prepared, outcome(0)))
    expect(malformed.status).toBe("BLOCKED")
    expect(malformed.error).toContain("could not be parsed")
  })

  test("blocks a run where no test executed", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    await report(prepared, { suites: [] })
    const execution = await Effect.runPromise(finish(prepared, outcome(0)))
    expect(execution.status).toBe("BLOCKED")
    expect(execution.error).toContain("No Playwright test matched")
  })

  test("collects bounded artifacts and excludes browser storage state", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    await report(prepared, suite("login", [{ title: "signs in", status: "failed", error: "boom" }]))
    await mkdir(prepared.outputDirectory, { recursive: true })
    await Bun.write(path.join(prepared.outputDirectory, "failure.png"), "png")
    await Bun.write(path.join(prepared.outputDirectory, "trace.zip"), "zip")
    await Bun.write(path.join(prepared.outputDirectory, "storage-state.json"), "secret")
    const execution = await Effect.runPromise(finish(prepared, outcome(1)))
    expect(execution.artifacts.map((artifact) => artifact.kind).sort()).toEqual(["report", "screenshot", "trace"])
    expect(execution.artifacts.some((artifact) => artifact.path.includes("storage-state"))).toBe(false)
    expect(execution.diagnostics[0]?.screenshot).toContain("failure.png")
    expect(execution.diagnostics[0]?.trace).toContain("trace.zip")
  })

  test("persists the structured result next to its artifacts", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    await report(prepared, suite("login", [{ title: "signs in", status: "passed" }]))
    const execution = await Effect.runPromise(finish(prepared, outcome(0)))
    const stored = (await Bun.file(path.join(execution.runDirectory, "execution.json")).json()) as Playwright.Execution
    expect(stored.executionID).toBe(execution.executionID)
    expect(stored.status).toBe("PASSED")
    expect(stored.totals.passed).toBe(1)
  })

  test("maps a passing execution to a passing verification check", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    await report(prepared, suite("login", [{ title: "signs in", status: "passed" }]))
    const execution = await Effect.runPromise(finish(prepared, outcome(0)))
    const verification = check(execution, "plan-1", "req-1")
    expect(verification.status).toBe("passed")
    expect(verification.evidence).toContain("report.json")
    expect(verification.requirementID).toBe("req-1")
  })

  test("never returns a passing verification check for a blocked run", async () => {
    const root = await project()
    const prepared = await Effect.runPromise(prepare({ root, projectID: "p", sessionID: "s", tests: "example.spec.ts" }))
    const execution = await Effect.runPromise(finish(prepared, outcome(0)))
    const verification = check(execution, "plan-1")
    expect(verification.status).toBe("blocked")
    expect(verification.mandatory).toBe(true)
  })

  test("executes a real Playwright spec in Chromium", async () => {
    const root = await project()
    await Bun.write(
      path.join(root, "render.spec.ts"),
      [
        'import { expect, test } from "@playwright/test"',
        'test("renders a heading", async ({ page }) => {',
        '  await page.setContent("<h1>Hello OpenBots</h1>")',
        '  await expect(page.getByRole("heading", { name: "Hello OpenBots" })).toBeVisible()',
        "})",
        "",
      ].join("\n"),
    )
    const execution = await Effect.runPromise(
      run({ root, projectID: "p", sessionID: "s", tests: "render.spec.ts", timeoutMs: 90_000 }, (prepared) =>
        Effect.tryPromise({
          try: async () => {
            const process = Bun.spawn(["bash", "-lc", prepared.command], {
              cwd: prepared.root,
              stdout: "pipe",
              stderr: "pipe",
            })
            const [stdout, stderr, exitCode] = await Promise.all([
              new Response(process.stdout).text(),
              new Response(process.stderr).text(),
              process.exited,
            ])
            return { exitCode, output: `${stdout}\n${stderr}`.slice(-4_000) }
          },
          catch: (error) => new Error(String(error)),
        }),
      ),
    )
    expect(execution.status).toBe("PASSED")
    expect(execution.totals).toEqual({ total: 1, passed: 1, failed: 0, skipped: 0, timedOut: 0 })
    expect(execution.artifacts.some((artifact) => artifact.kind === "report")).toBe(true)
  }, 120_000)
})
