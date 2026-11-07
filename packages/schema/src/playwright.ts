export * as Playwright from "./playwright.js"

import { Schema } from "effect"
import { optional, NonNegativeInt } from "./schema.js"

/**
 * The contract one authorized browser session and its recorded runs satisfy.
 *
 * A session is always owned by one project and one conversation, and every field a reader sees is
 * something the automation actually did: an action that ran, a screenshot that was written, a
 * reporter result that was parsed. No status here is inferred from a model's opinion.
 */
export const Engine = Schema.Literals(["chromium", "firefox", "webkit"]).annotate({
  identifier: "Playwright.Engine",
})
export type Engine = typeof Engine.Type

/** Isolated launches a fresh browser; headed makes it visible; cdp attaches to an authorized endpoint. */
export const Mode = Schema.Literals(["isolated", "headed", "cdp"]).annotate({
  identifier: "Playwright.Mode",
})
export type Mode = typeof Mode.Type

export const SessionStatus = Schema.Literals(["launching", "ready", "closed", "failed", "cancelled"]).annotate({
  identifier: "Playwright.SessionStatus",
})
export type SessionStatus = typeof SessionStatus.Type

export const ActionName = Schema.Literals([
  "navigate",
  "new_tab",
  "tabs",
  "select_tab",
  "close_tab",
  "click",
  "fill",
  "type",
  "select",
  "upload",
  "download",
  "press",
  "scroll",
  "wait",
  "inspect",
  "assert",
  "screenshot",
  "trace",
]).annotate({ identifier: "Playwright.ActionName" })
export type ActionName = typeof ActionName.Type

/**
 * A resilient locator. Role, label and test ID survive markup changes; CSS is allowed but reported
 * as the least stable choice so a generated test can prefer the others.
 */
export const Locator = Schema.Struct({
  by: Schema.Literals(["role", "label", "testid", "text", "css"]),
  value: Schema.String,
  name: optional(Schema.String),
  exact: optional(Schema.Boolean),
}).annotate({ identifier: "Playwright.Locator" })
export type Locator = typeof Locator.Type

export const Session = Schema.Struct({
  id: Schema.String,
  projectID: Schema.String,
  sessionID: Schema.String,
  engine: Engine,
  mode: Mode,
  headless: Schema.Boolean,
  status: SessionStatus,
  url: optional(Schema.String),
  createdAt: NonNegativeInt,
  lastUsedAt: NonNegativeInt,
  actions: NonNegativeInt,
  timeoutMs: NonNegativeInt,
  error: optional(Schema.String),
}).annotate({ identifier: "Playwright.Session" })
export type Session = typeof Session.Type

export const Evidence = Schema.Struct({
  kind: Schema.Literals(["screenshot", "trace", "report", "attachment"]),
  path: Schema.String,
  at: NonNegativeInt,
}).annotate({ identifier: "Playwright.Evidence" })
export type Evidence = typeof Evidence.Type

export const ActionResult = Schema.Struct({
  executionID: Schema.String,
  projectID: Schema.String,
  sessionID: Schema.String,
  tool: Schema.String,
  traceID: Schema.String,
  action: ActionName,
  ok: Schema.Boolean,
  status: Schema.Literals(["ok", "failed"]),
  url: optional(Schema.String),
  output: optional(Schema.String),
  error: optional(Schema.String),
  console: Schema.Array(Schema.String),
  network: Schema.Array(Schema.String),
  evidence: Schema.Array(Evidence),
  tabs: optional(Schema.Array(Schema.Struct({ index: NonNegativeInt, url: Schema.String, title: Schema.String, active: Schema.Boolean }))),
  startedAt: NonNegativeInt,
  completedAt: NonNegativeInt,
  durationMs: NonNegativeInt,
  at: NonNegativeInt,
}).annotate({ identifier: "Playwright.ActionResult" })
export type ActionResult = typeof ActionResult.Type

export const Assertion = Schema.Struct({
  name: Schema.String,
  status: Schema.Literals(["passed", "failed", "skipped", "timed_out"]),
  expected: optional(Schema.String),
  actual: optional(Schema.String),
  error: optional(Schema.String),
  durationMs: optional(NonNegativeInt),
}).annotate({ identifier: "Playwright.Assertion" })
export type Assertion = typeof Assertion.Type

export const TestStatus = Schema.Literals([
  "not_run",
  "running",
  "passed",
  "failed",
  "blocked",
  "skipped",
  "timed_out",
  "cancelled",
]).annotate({ identifier: "Playwright.TestStatus" })
export type TestStatus = typeof TestStatus.Type

/** The lifecycle of one invocation of the Playwright runner, not of one test inside it. */
export const RunStatus = Schema.Literals([
  "QUEUED",
  "RUNNING",
  "PASSED",
  "FAILED",
  "CANCELLED",
  "TIMED_OUT",
  "BLOCKED",
]).annotate({ identifier: "Playwright.RunStatus" })
export type RunStatus = typeof RunStatus.Type

export const ArtifactKind = Schema.Literals(["report", "screenshot", "trace", "log", "attachment"]).annotate({
  identifier: "Playwright.ArtifactKind",
})
export type ArtifactKind = typeof ArtifactKind.Type

export const Artifact = Schema.Struct({
  kind: ArtifactKind,
  path: Schema.String,
  bytes: NonNegativeInt,
  at: NonNegativeInt,
}).annotate({ identifier: "Playwright.Artifact" })
export type Artifact = typeof Artifact.Type

export const Totals = Schema.Struct({
  total: NonNegativeInt,
  passed: NonNegativeInt,
  failed: NonNegativeInt,
  skipped: NonNegativeInt,
  timedOut: NonNegativeInt,
}).annotate({ identifier: "Playwright.Totals" })
export type Totals = typeof Totals.Type

/** Everything a failure needs for OB-74, bounded and stripped of credentials. */
export const Diagnostic = Schema.Struct({
  test: Schema.String,
  message: Schema.String,
  engine: Engine,
  stack: optional(Schema.String),
  screenshot: optional(Schema.String),
  trace: optional(Schema.String),
  console: Schema.Array(Schema.String),
}).annotate({ identifier: "Playwright.Diagnostic" })
export type Diagnostic = typeof Diagnostic.Type

/**
 * One persisted test execution. `status` is decided from the reporter result and the process
 * outcome together; neither a zero exit code nor a present report can turn a failed test green.
 */
export const Execution = Schema.Struct({
  executionID: Schema.String,
  testRunID: Schema.String,
  projectID: Schema.String,
  sessionID: Schema.String,
  planID: optional(Schema.String),
  taskID: optional(Schema.String),
  engine: Engine,
  mode: Mode,
  headless: Schema.Boolean,
  tests: Schema.String,
  status: RunStatus,
  exitCode: optional(Schema.Int),
  totals: Totals,
  assertions: Schema.Array(Assertion),
  artifacts: Schema.Array(Artifact),
  diagnostics: Schema.Array(Diagnostic),
  error: optional(Schema.String),
  startedAt: NonNegativeInt,
  completedAt: NonNegativeInt,
  durationMs: NonNegativeInt,
  runDirectory: Schema.String,
}).annotate({ identifier: "Playwright.Execution" })
export type Execution = typeof Execution.Type

export const TestRun = Schema.Struct({
  id: Schema.String,
  projectID: Schema.String,
  sessionID: Schema.String,
  planID: optional(Schema.String),
  taskID: optional(Schema.String),
  engine: Engine,
  mode: Mode,
  headless: Schema.Boolean,
  command: optional(Schema.String),
  status: TestStatus,
  assertions: Schema.Array(Assertion),
  evidence: Schema.Array(Evidence),
  console: Schema.Array(Schema.String),
  network: Schema.Array(Schema.String),
  startedAt: NonNegativeInt,
  completedAt: optional(NonNegativeInt),
  error: optional(Schema.String),
}).annotate({ identifier: "Playwright.TestRun" })
export type TestRun = typeof TestRun.Type

export const Report = Schema.Struct({
  projectID: Schema.String,
  sessionID: Schema.String,
  sessions: Schema.Array(Session),
  runs: Schema.Array(TestRun),
}).annotate({ identifier: "Playwright.Report" })
export type Report = typeof Report.Type
