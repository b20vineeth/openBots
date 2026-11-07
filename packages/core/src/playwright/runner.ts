export * as PlaywrightRunner from "./runner.js"

import { Effect, Schema } from "effect"
import { createRequire } from "node:module"
import { existsSync } from "node:fs"
import { mkdir, readdir, realpath, stat } from "node:fs/promises"
import path from "node:path"
import type { Playwright } from "@openbots/schema/playwright"
import type { TaskVerification } from "@openbots/schema/task-verification"
import { BrowserTests } from "./tests.js"

/**
 * Runs the Playwright CLI against tests that already exist inside one authorized project.
 *
 * The runner owns only what makes a run trustworthy: path containment, runtime and browser
 * resolution, a deterministic config, reporter parsing, bounded artifact collection and a
 * persisted result. It never spawns anything itself; the caller supplies the execution effect, so
 * the tool can route it through the sandboxed shell and tests can drive it deterministically.
 */

export const RunCode = Schema.Literals([
  "invalid_path",
  "missing_test",
  "unauthorized_path",
  "runtime_missing",
  "browser_missing",
  "duplicate",
  "report_missing",
  "report_invalid",
  "artifact_limit",
  "execution_failed",
])
export type RunCode = typeof RunCode.Type

export class RunError extends Schema.TaggedError<RunError>()("Playwright.RunError", {
  code: RunCode,
  message: Schema.String,
}) {}

export const DEFAULT_TIMEOUT_MS = 120_000
export const DEFAULT_TEST_TIMEOUT_MS = 30_000
export const DEFAULT_RETRIES = 0
export const MAX_RETRIES = 5
export const MAX_ARTIFACT_BYTES = 5 * 1024 * 1024
export const MAX_ARTIFACTS = 50

export interface PrepareInput {
  readonly root: string
  readonly projectID: string
  readonly sessionID: string
  /** Project-relative or absolute path to one spec file or a directory of specs. */
  readonly tests: string
  readonly engine?: Playwright.Engine
  readonly headless?: boolean
  readonly grep?: string
  readonly timeoutMs?: number
  readonly retries?: number
  readonly executionID?: string
  readonly planID?: string
  readonly taskID?: string
}

export interface Prepared {
  readonly executionID: string
  readonly testRunID: string
  readonly projectID: string
  readonly sessionID: string
  readonly planID?: string
  readonly taskID?: string
  readonly root: string
  readonly runDirectory: string
  readonly outputDirectory: string
  readonly reportPath: string
  readonly configPath: string
  readonly tests: string
  readonly engine: Playwright.Engine
  readonly headless: boolean
  readonly timeoutMs: number
  readonly retries: number
  readonly startedAt: number
  readonly command: string
}

export interface Outcome {
  readonly exitCode?: number
  readonly timedOut?: boolean
  readonly cancelled?: boolean
  readonly output?: string
}

export type Execute = (prepared: Prepared) => Effect.Effect<Outcome, Error>

/** One execution plus the OB-70 check it supports and the OB-74 failure identity. */
export interface Result {
  readonly execution: Playwright.Execution
  readonly verification?: TaskVerification.Check
  readonly signature?: string
}

const ID = /^[A-Za-z0-9_-]{8,64}$/
const SHELL_UNSAFE = /["$`%\r\n]/
const FAILURE_TESTS = 10

export function prepare(input: PrepareInput): Effect.Effect<Prepared, RunError> {
  return Effect.gen(function* () {
    const root = yield* attempt(() => realpath(input.root), "invalid_path", "The project directory could not be resolved.")
    const target = path.resolve(root, input.tests)
    const tests = yield* attempt(
      () => realpath(target),
      "missing_test",
      `The Playwright test path does not exist: ${input.tests}`,
    )
    if (tests !== root && !tests.startsWith(root + path.sep))
      return yield* Effect.fail(
        new RunError({ code: "unauthorized_path", message: "The test path must stay inside the project directory." }),
      )
    const testsStat = yield* attempt(() => stat(tests), "missing_test", `The Playwright test path is not readable: ${input.tests}`)
    if (!testsStat.isFile() && !testsStat.isDirectory())
      return yield* Effect.fail(
        new RunError({ code: "invalid_path", message: "The test path must be a Playwright spec or a directory." }),
      )

    const engine = input.engine ?? "chromium"
    const runtime = yield* resolveRuntime(testsStat.isDirectory() ? tests : path.dirname(tests), engine)

    const executionID = input.executionID ?? crypto.randomUUID()
    if (!ID.test(executionID))
      return yield* Effect.fail(
        new RunError({
          code: "invalid_path",
          message: "An execution ID may contain only letters, numbers, hyphens and underscores (8-64 characters).",
        }),
      )
    const runsDirectory = path.join(root, ".openbots", "playwright", "runs")
    yield* attempt(
      () => mkdir(runsDirectory, { recursive: true }).then(() => true),
      "invalid_path",
      "The Playwright run directory could not be created.",
    )
    const runDirectory = path.join(runsDirectory, executionID)
    yield* exclusiveDirectory(runDirectory, executionID)

    const configPath = path.join(runDirectory, "playwright.config.cjs")
    const reportPath = path.join(runDirectory, "report.json")
    const outputDirectory = path.join(runDirectory, "artifacts")
    const testDir = testsStat.isDirectory() ? tests : path.dirname(tests)
    const testMatch = testsStat.isDirectory() ? undefined : [path.basename(tests)]
    const timeoutMs = clamp(input.timeoutMs ?? DEFAULT_TIMEOUT_MS, 1_000, 30 * 60_000)
    const retries = clamp(input.retries ?? DEFAULT_RETRIES, 0, MAX_RETRIES)
    const grep = input.grep === undefined || input.grep.length === 0 ? undefined : input.grep
    if (grep !== undefined)
      yield* Effect.try({
        try: () => new RegExp(grep),
        catch: () => new RunError({ code: "invalid_path", message: "The test filter must be a valid regular expression." }),
      })

    const config = [
      "// Generated by OpenBots for one isolated Playwright execution.",
      "module.exports = {",
      `  testDir: ${JSON.stringify(testDir)},`,
      ...(testMatch === undefined ? [] : [`  testMatch: ${JSON.stringify(testMatch)},`]),
      `  outputDir: ${JSON.stringify(outputDirectory)},`,
      `  timeout: ${DEFAULT_TEST_TIMEOUT_MS},`,
      `  retries: ${retries},`,
      "  workers: 1,",
      "  forbidOnly: true,",
      `  reporter: [["json", { outputFile: ${JSON.stringify(reportPath)} }], ["line"]],`,
      "  use: {",
      `    browserName: ${JSON.stringify(engine)},`,
      `    headless: ${input.headless ?? true},`,
      '    trace: "retain-on-failure",',
      '    screenshot: "only-on-failure",',
      '    video: "off",',
      "  },",
      ...(grep === undefined ? [] : [`  grep: new RegExp(${JSON.stringify(grep)}),`]),
      "}",
      "",
    ].join("\n")
    yield* attempt(() => Bun.write(configPath, config), "invalid_path", "The Playwright config could not be written.")

    const node = Bun.which("node") ?? process.execPath
    const command = [node, runtime.cli, "test", "--config", configPath].map((value) => shellQuote(value)).join(" ")
    return {
      executionID,
      testRunID: crypto.randomUUID(),
      projectID: input.projectID,
      sessionID: input.sessionID,
      ...(input.planID === undefined ? {} : { planID: input.planID }),
      ...(input.taskID === undefined ? {} : { taskID: input.taskID }),
      root,
      runDirectory,
      outputDirectory,
      reportPath,
      configPath,
      tests: path.relative(root, tests) || ".",
      engine,
      headless: input.headless ?? true,
      timeoutMs,
      retries,
      startedAt: Date.now(),
      command,
    }
  })
}

export function finish(prepared: Prepared, outcome: Outcome): Effect.Effect<Playwright.Execution, RunError> {
  return Effect.gen(function* () {
    const read = yield* Effect.promise(() => readReport(prepared.reportPath))
    const assertions =
      read.valid && read.value !== undefined ? BrowserTests.parse(report(prepared, read.value, read.present)).assertions : []
    const totals = {
      total: assertions.length,
      passed: assertions.filter((assertion) => assertion.status === "passed").length,
      failed: assertions.filter((assertion) => assertion.status === "failed").length,
      skipped: assertions.filter((assertion) => assertion.status === "skipped").length,
      timedOut: assertions.filter((assertion) => assertion.status === "timed_out").length,
    }
    const failure = assertions.find((assertion) => assertion.status === "failed" || assertion.status === "timed_out")
    const status = decide(totals, outcome, read)
    const error = errorOf(status, outcome, read, totals, failure)
    const artifacts = yield* collectArtifacts(prepared)
    const completedAt = Date.now()
    const execution: Playwright.Execution = {
      executionID: prepared.executionID,
      testRunID: prepared.testRunID,
      projectID: prepared.projectID,
      sessionID: prepared.sessionID,
      ...(prepared.planID === undefined ? {} : { planID: prepared.planID }),
      ...(prepared.taskID === undefined ? {} : { taskID: prepared.taskID }),
      engine: prepared.engine,
      mode: prepared.headless ? "isolated" : "headed",
      headless: prepared.headless,
      tests: prepared.tests,
      status,
      ...(outcome.exitCode === undefined ? {} : { exitCode: outcome.exitCode }),
      totals,
      assertions,
      artifacts,
      diagnostics: assertions
        .filter((assertion) => assertion.status === "failed" || assertion.status === "timed_out")
        .slice(0, FAILURE_TESTS)
        .map((assertion) => ({
          test: assertion.name,
          message: assertion.error ?? assertion.actual ?? "The test did not pass.",
          engine: prepared.engine,
          ...(assertion.error === undefined ? {} : { stack: assertion.error }),
          ...(artifacts.find((artifact) => artifact.kind === "screenshot") === undefined
            ? {}
            : { screenshot: artifacts.find((artifact) => artifact.kind === "screenshot")!.path }),
          ...(artifacts.find((artifact) => artifact.kind === "trace") === undefined
            ? {}
            : { trace: artifacts.find((artifact) => artifact.kind === "trace")!.path }),
          console: [],
        })),
      ...(error === undefined ? {} : { error }),
      startedAt: prepared.startedAt,
      completedAt,
      durationMs: Math.max(0, completedAt - prepared.startedAt),
      runDirectory: prepared.runDirectory,
    }
    yield* attempt(
      () => Bun.write(path.join(prepared.runDirectory, "execution.json"), `${JSON.stringify(execution, null, 2)}\n`),
      "execution_failed",
      "The Playwright execution result could not be persisted.",
    )
    return execution
  })
}

/** Prepare, execute through the caller's sandboxed path, then persist the parsed result. */
export function run(input: PrepareInput, execute: Execute): Effect.Effect<Playwright.Execution, Error> {
  return Effect.gen(function* () {
    const prepared = yield* prepare(input)
    return yield* execute(prepared).pipe(
      Effect.flatMap((outcome) => finish(prepared, outcome)),
      Effect.onInterrupt(() => finish(prepared, { cancelled: true }).pipe(Effect.ignore)),
    )
  })
}

/** The OB-70 contract: a blocked or cancelled execution can never become `passed`. */
export function check(
  execution: Playwright.Execution,
  planID: string,
  requirementID?: string,
): TaskVerification.Check {
  const status: TaskVerification.Status =
    execution.status === "PASSED"
      ? "passed"
      : execution.status === "FAILED" || execution.status === "TIMED_OUT"
        ? "failed"
        : execution.status === "QUEUED" || execution.status === "RUNNING"
          ? "running"
          : "blocked"
  return {
    planID: planID as TaskVerification.Check["planID"],
    id: `playwright-${execution.executionID}`,
    method: "playwright",
    ...(requirementID === undefined ? {} : { requirementID }),
    ...(execution.taskID === undefined ? {} : { taskID: execution.taskID as TaskVerification.Check["taskID"] }),
    expected: "The Playwright tests ran and passed.",
    actual: `${execution.totals.passed}/${execution.totals.total} tests passed (${execution.status}).`,
    status,
    ...(execution.artifacts[0] === undefined ? {} : { evidence: execution.artifacts[0].path }),
    mandatory: true,
    at: execution.completedAt,
    ...(execution.diagnostics[0] === undefined ? {} : { error: execution.diagnostics[0].message }),
  }
}

/** A stable OB-74 identity: the failing test and its message, never a timestamp. */
export function signature(execution: Playwright.Execution): string | undefined {
  const failure = execution.assertions.find(
    (assertion) => assertion.status === "failed" || assertion.status === "timed_out",
  )
  if (failure === undefined) return undefined
  return [`browser:${execution.engine}`, failure.name, failure.error ?? "no error"].join("|")
}

interface Runtime {
  readonly cli: string
  readonly launcher: { readonly executablePath: () => string }
}

function resolveRuntime(directory: string, engine: Playwright.Engine): Effect.Effect<Runtime, RunError> {
  return Effect.gen(function* () {
    const required = createRequire(path.join(directory, "__openbots_playwright__.cjs"))
    const packagePath = yield* attempt(
      () => Promise.resolve(required.resolve("@playwright/test/package.json")),
      "runtime_missing",
      "Playwright is not installed for this project. Add @playwright/test to the project before running browser tests.",
    )
    const packageDirectory = path.dirname(packagePath)
    const cli = path.join(packageDirectory, "cli.js")
    const runtime = yield* attempt(
      () => Promise.resolve(required(packageDirectory) as Record<string, { executablePath: () => string }>),
      "runtime_missing",
      "The installed Playwright runtime could not be loaded.",
    )
    const launcher = runtime[engine]
    if (launcher === undefined)
      return yield* Effect.fail(new RunError({ code: "runtime_missing", message: `Playwright does not expose ${engine}.` }))
    const executable = yield* attempt(
      () => Promise.resolve(launcher.executablePath()),
      "browser_missing",
      `The ${engine} browser is not installed. Run: bunx playwright install ${engine}`,
    )
    if (!existsSync(executable))
      return yield* Effect.fail(
        new RunError({
          code: "browser_missing",
          message: `The ${engine} browser is not installed. Run: bunx playwright install ${engine}`,
        }),
      )
    return { cli, launcher }
  })
}

function report(prepared: Prepared, json: unknown, present: boolean): BrowserTests.ParseInput {
  return {
    json,
    projectID: prepared.projectID,
    sessionID: prepared.sessionID,
    ...(prepared.planID === undefined ? {} : { planID: prepared.planID }),
    ...(prepared.taskID === undefined ? {} : { taskID: prepared.taskID }),
    engine: prepared.engine,
    mode: prepared.headless ? "isolated" : "headed",
    headless: prepared.headless,
    command: prepared.command,
    startedAt: prepared.startedAt,
  }
}

function decide(
  totals: Playwright.Totals,
  outcome: Outcome,
  read: { readonly present: boolean },
): Playwright.RunStatus {
  if (outcome.cancelled === true) return "CANCELLED"
  if (outcome.timedOut === true) return "TIMED_OUT"
  if (!read.present) return "BLOCKED"
  if (totals.failed > 0 || totals.timedOut > 0) return "FAILED"
  if (outcome.exitCode !== undefined && outcome.exitCode !== 0) return "FAILED"
  if (totals.total === 0) return "BLOCKED"
  if (totals.passed === 0) return "BLOCKED"
  return "PASSED"
}

function errorOf(
  status: Playwright.RunStatus,
  outcome: Outcome,
  read: { readonly present: boolean; readonly valid: boolean },
  totals: Playwright.Totals,
  failure: Playwright.Assertion | undefined,
): string | undefined {
  if (status === "CANCELLED") return "The Playwright execution was cancelled."
  if (status === "TIMED_OUT") return "The Playwright execution exceeded its timeout."
  if (!read.present) return "The Playwright execution produced no JSON report."
  if (!read.valid) return "The Playwright JSON report could not be parsed."
  if (totals.total === 0) return "No Playwright test matched the requested path or filter."
  if (totals.passed === 0 && totals.failed === 0 && totals.timedOut === 0) return "No Playwright test executed."
  if (failure !== undefined) return failure.error ?? "A Playwright test did not pass."
  if (outcome.exitCode !== undefined && outcome.exitCode !== 0)
    return `The Playwright process exited with code ${outcome.exitCode}.`
  return undefined
}

async function readReport(
  file: string,
): Promise<{ present: boolean; valid: boolean; value?: unknown }> {
  if (!(await Bun.file(file).exists())) return { present: false, valid: false }
  try {
    return { present: true, valid: true, value: await Bun.file(file).json() }
  } catch {
    return { present: true, valid: false }
  }
}

function collectArtifacts(prepared: Prepared): Effect.Effect<Playwright.Artifact[], RunError> {
  return Effect.gen(function* () {
    const found: Playwright.Artifact[] = []
    const add = async (file: string, kind: Playwright.ArtifactKind) => {
      if (found.length >= MAX_ARTIFACTS) return
      if (/(storage[-_.]?state|auth)\.json$/i.test(file)) return
      const info = await stat(file).catch(() => undefined)
      if (info === undefined || !info.isFile() || info.size > MAX_ARTIFACT_BYTES) return
      found.push({ kind, path: file, bytes: info.size, at: Date.now() })
    }
    yield* attempt(
      async () => {
        if (await Bun.file(prepared.reportPath).exists()) await add(prepared.reportPath, "report")
        const walk = async (directory: string) => {
          const entries = await readdir(directory, { withFileTypes: true }).catch(() => [])
          for (const entry of entries) {
            if (found.length >= MAX_ARTIFACTS) return
            const file = path.join(directory, entry.name)
            if (entry.isDirectory()) await walk(file)
            else if (entry.isFile())
              await add(
                file,
                /\.png$/i.test(file)
                  ? "screenshot"
                  : /\.zip$/i.test(file)
                    ? "trace"
                    : /\.(log|txt)$/i.test(file)
                      ? "log"
                      : "attachment",
              )
          }
        }
        await walk(prepared.outputDirectory)
      },
      "artifact_limit",
      "The Playwright artifacts could not be collected.",
    )
    return found
  })
}

function exclusiveDirectory(directory: string, executionID: string): Effect.Effect<void, RunError> {
  return Effect.tryPromise({
    try: () => mkdir(directory).then(() => undefined),
    catch: (error) =>
      new RunError({
        code: (error as { code?: string }).code === "EEXIST" ? "duplicate" : "invalid_path",
        message:
          (error as { code?: string }).code === "EEXIST"
            ? `Playwright execution ${executionID} already exists; a result is never overwritten.`
            : "The Playwright run directory could not be created.",
      }),
  })
}

function clamp(value: number, minimum: number, maximum: number) {
  return Math.min(maximum, Math.max(minimum, Math.round(value)))
}

function shellQuote(value: string) {
  if (SHELL_UNSAFE.test(value))
    throw new RunError({
      code: "invalid_path",
      message: "The project path cannot be passed to the test runner because it contains a shell metacharacter.",
    })
  return `"${value}"`
}

function attempt<A>(run: () => Promise<A>, code: RunCode, message: string): Effect.Effect<A, RunError> {
  return Effect.tryPromise({
    try: run,
    catch: (error) =>
      new RunError({
        code,
        message: error instanceof Error && error.message ? `${message} ${error.message}` : message,
      }),
  })
}

