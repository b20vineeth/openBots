export * as PlaywrightTool from "./playwright.js"

import { ToolFailure } from "@openbots/ai"
import type { Context } from "@openbots/plugin/effect/plugin"
import { Playwright } from "@openbots/schema/playwright"
import { TaskVerification } from "@openbots/schema/task-verification"
import { Effect, Schema } from "effect"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { Location } from "../../location.js"
import { Permission } from "../../permission.js"
import { BrowserSession } from "../../playwright/manager.js"
import { PlaywrightRunner } from "../../playwright/runner.js"
import { manager } from "../../playwright/runtime.js"
import { BrowserTests } from "../../playwright/tests.js"
import { NonNegativeInt } from "../../schema.js"
import { Shell } from "../../shell.js"
import { ShellResult } from "../../shell/result.js"

/**
 * Authorized browser automation.
 *
 * Every tool asserts its own permission resource before it reaches the manager, so the backend
 * refuses an unapproved launch, navigation or mutation even when a client never showed a prompt.
 * Page content is returned as data; it is never treated as instructions.
 */
const Locator = Schema.Struct({
  by: Schema.Literals(["role", "label", "testid", "text", "css"]),
  value: Schema.String,
  name: Schema.optionalKey(Schema.String),
  exact: Schema.optionalKey(Schema.Boolean),
})

const Session = Schema.Struct({ session: Schema.String.annotate({ description: "Session ID from playwright.launch" }) })

const Result = Schema.Struct({
  executionID: Schema.String,
  session: Schema.String,
  ok: Schema.Boolean,
  status: Schema.Literals(["ok", "failed"]),
  url: Schema.optionalKey(Schema.String),
  output: Schema.optionalKey(Schema.String),
  console: Schema.Array(Schema.String),
  network: Schema.Array(Schema.String),
  evidence: Schema.Array(Schema.String),
  durationMs: Schema.Number,
  tabs: Schema.optionalKey(
    Schema.Array(
      Schema.Struct({
        index: Schema.Number,
        url: Schema.String,
        title: Schema.String,
        active: Schema.Boolean,
      }),
    ),
  ),
})

const SessionOutput = Schema.Struct({
  session: Schema.String,
  engine: Schema.Literals(["chromium", "firefox", "webkit"]),
  mode: Schema.Literals(["isolated", "headed", "cdp"]),
  headless: Schema.Boolean,
  url: Schema.optionalKey(Schema.String),
  artifactsDir: Schema.String,
})

function actInput(action: Playwright.ActionName, input: Record<string, unknown>): BrowserSession.ActInput {
  const locator = input.locator
  return {
    action,
    ...(isLocator(locator) ? { locator } : {}),
    ...(typeof input.value === "string" ? { value: input.value } : {}),
    ...(typeof input.key === "string" ? { key: input.key } : {}),
    ...(typeof input.url === "string" ? { url: input.url } : {}),
    ...(typeof input.text === "string" ? { text: input.text } : {}),
    ...(typeof input.path === "string" ? { path: input.path } : {}),
    ...(typeof input.dy === "number" ? { dy: input.dy } : {}),
    ...(typeof input.tab === "number" ? { tab: input.tab } : {}),
    ...(Array.isArray(input.paths)
      ? { paths: input.paths.filter((value): value is string => typeof value === "string") }
      : {}),
    ...(typeof input.timeoutMs === "number" ? { timeoutMs: input.timeoutMs } : {}),
  }
}

function isLocator(value: unknown): value is Playwright.Locator {
  if (typeof value !== "object" || value === null) return false
  const candidate = value as { by?: unknown; value?: unknown }
  return typeof candidate.by === "string" && typeof candidate.value === "string"
}

const RunOutput = Schema.Struct({
  execution: Playwright.Execution,
  runFile: Schema.String,
  verification: Schema.optionalKey(TaskVerification.Check),
  signature: Schema.optionalKey(Schema.String),
})

const describe = (name: string, action: Playwright.ActionName, detail: string) =>
  `${name}: ${detail}\n\nRuns in the browser session identified by \`session\`. A session is isolated and owned by this conversation; an action that needs a locator uses role, label or test ID where possible.`

const FAILURE_LINES = 10

export const Plugin = {
  id: "tool.playwright",
  effect: Effect.fn("PlaywrightTool.Plugin")(function* (ctx: Context) {
    const permission = yield* Permission.Service
    const location = yield* Location.Service
    const shell = yield* Shell.Service

    const scope = (context: { sessionID: string }) => ({
      projectID: location.project.id,
      sessionID: context.sessionID,
    })

    const call = <A, I>(
      name: string,
      context: { sessionID: string; agent: string; messageID: string; id: string },
      resources: readonly string[],
      run: () => Effect.Effect<A, BrowserSession.BrowserError | Error>,
    ) =>
      permission
        .assert({
          action: `playwright.${name}`,
          resources: [...resources],
          save: ["*"],
          sessionID: context.sessionID as Parameters<typeof permission.assert>[0]["sessionID"],
          agent: context.agent as Parameters<typeof permission.assert>[0]["agent"],
          source: { type: "tool", messageID: context.messageID as never, id: context.id as never },
        })
        .pipe(Effect.andThen(run()))

    const result = (value: Playwright.ActionResult) => ({
      output: {
        executionID: value.executionID,
        session: value.sessionID,
        ok: value.ok,
        status: value.status,
        ...(value.url === undefined ? {} : { url: value.url }),
        ...(value.output === undefined ? {} : { output: value.output }),
        console: value.console,
        network: value.network,
        evidence: value.evidence.map((item) => item.path),
        durationMs: value.durationMs,
        ...(value.tabs === undefined ? {} : { tabs: value.tabs }),
      },
      content: value.output ?? `${value.action} completed.`,
      metadata: { sessionID: value.sessionID, action: value.action },
    })

    const act =
      (action: Playwright.ActionName, name: string, resources: (input: Record<string, unknown>) => readonly string[] = (input) => [String(input.session)]) =>
      (input: { session: string } & Record<string, unknown>, context: Parameters<typeof call>[1]) =>
        call(name, context, resources(input), () =>
          manager()
            .act(input.session, scope(context), actInput(action, input))
            .pipe(Effect.map(result)),
        )

    yield* ctx.tool
      .transform((editor) => {
        editor.add({
          name: "launch",
          options: { namespace: "playwright", codemode: false },
          description: describe(
            "playwright.launch",
            "navigate",
            "Launch an isolated Chromium, Firefox or WebKit session and optionally open a URL.",
          ),
          input: Schema.Struct({
            url: Schema.optionalKey(Schema.String).annotate({ description: "URL to open after launch" }),
            engine: Schema.optionalKey(Schema.Literals(["chromium", "firefox", "webkit"])),
            mode: Schema.optionalKey(Schema.Literals(["isolated", "headed", "cdp"])),
            headless: Schema.optionalKey(Schema.Boolean),
            endpoint: Schema.optionalKey(Schema.String).annotate({
              description: "Loopback CDP endpoint such as http://127.0.0.1:9222; required for cdp mode",
            }),
          }),
          output: SessionOutput,
          execute: (input, context) =>
            Effect.gen(function* () {
              const artifactsDir = path.join(location.directory, ".openbots", "playwright")
              yield* Effect.tryPromise({
                try: () => mkdir(artifactsDir, { recursive: true }),
                catch: (error) => (error instanceof Error ? error : new Error(String(error))),
              })
              const session = yield* call(
                "launch",
                context,
                [input.url ?? input.engine ?? "chromium"],
                () =>
                  manager().create({
                    ...scope(context),
                    artifactsDir,
                    root: location.directory,
                    ...(input.url === undefined ? {} : { url: input.url }),
                    ...(input.engine === undefined ? {} : { engine: input.engine }),
                    ...(input.mode === undefined ? {} : { mode: input.mode }),
                    ...(input.headless === undefined ? {} : { headless: input.headless }),
                    ...(input.endpoint === undefined ? {} : { endpoint: input.endpoint }),
                  }),
              )
              return {
                output: {
                  session: session.id,
                  engine: session.engine,
                  mode: session.mode,
                  headless: session.headless,
                  ...(session.url === undefined ? {} : { url: session.url }),
                  artifactsDir,
                },
                content: `Browser session ${session.id} (${session.engine}, ${session.mode}) is ready.`,
                metadata: { sessionID: session.id },
              }
            }).pipe(Effect.mapError((error) => new ToolFailure({ message: error.message, error }))),
        })

        editor.add({
          name: "navigate",
          options: { namespace: "playwright", codemode: false },
          description: describe("playwright.navigate", "navigate", "Navigate the session to a URL."),
          input: Schema.Struct({ ...Session.fields, url: Schema.String }),
          output: Result,
          execute: (input, context) =>
            act("navigate", "navigate", (value) => [String(value.url ?? "*")])(input, context).pipe(
              Effect.mapError((error) => new ToolFailure({ message: error.message, error })),
            ),
        })

        for (const [name, action] of [
          ["click", "click"],
          ["fill", "fill"],
          ["type", "type"],
          ["select", "select"],
          ["press", "press"],
          ["scroll", "scroll"],
          ["wait", "wait"],
          ["inspect", "inspect"],
          ["assert", "assert"],
        ] as const) {
          const fields =
            action === "click" || action === "inspect"
              ? { ...Session.fields, ...(action === "click" ? { locator: Locator } : {}) }
              : action === "assert"
                ? { ...Session.fields, text: Schema.String }
                : action === "wait"
                  ? { ...Session.fields, locator: Schema.optionalKey(Locator), text: Schema.optionalKey(Schema.String) }
                  : action === "press"
                    ? { ...Session.fields, key: Schema.String }
                    : action === "scroll"
                      ? { ...Session.fields, dy: Schema.Number }
                      : { ...Session.fields, locator: Locator, value: Schema.String }
          editor.add({
            name,
            options: { namespace: "playwright", codemode: false },
            description: describe(`playwright.${name}`, action, `Perform ${name} in the session.`),
            input: Schema.Struct(fields),
            output: Result,
            execute: (input, context) =>
              act(action, name)(input, context).pipe(
                Effect.mapError((error) => new ToolFailure({ message: error.message, error })),
              ),
          })
        }

        editor.add({
          name: "screenshot",
          options: { namespace: "playwright", codemode: false },
          description: describe(
            "playwright.screenshot",
            "screenshot",
            "Capture the page, one element or a region into the project's evidence directory. The whole page is captured by default; set fullPage to false for the viewport, or pass a locator or region to narrow it.",
          ),
          input: Schema.Struct({
            ...Session.fields,
            path: Schema.optionalKey(Schema.String).annotate({
              description: "Project-relative name inside the session artifacts directory",
            }),
            locator: Schema.optionalKey(Locator).annotate({ description: "Capture only this element" }),
            region: Schema.optionalKey(
              Schema.Struct({
                x: Schema.Number,
                y: Schema.Number,
                width: Schema.Number,
                height: Schema.Number,
              }),
            ).annotate({ description: "Capture this rectangle of the page" }),
            fullPage: Schema.optionalKey(Schema.Boolean).annotate({
              description: "Capture the whole scrollable page (default) or only the viewport",
            }),
          }),
          output: Result,
          execute: (input, context) =>
            call("screenshot", context, [input.session], () =>
              manager()
                .act(input.session, scope(context), {
                  action: "screenshot",
                  ...(input.path === undefined ? {} : { text: input.path }),
                  ...(input.locator === undefined ? {} : { locator: input.locator }),
                  ...(input.region === undefined ? {} : { region: input.region }),
                  ...(input.fullPage === undefined ? {} : { fullPage: input.fullPage }),
                })
                .pipe(Effect.map(result)),
            ).pipe(Effect.mapError((error) => new ToolFailure({ message: error.message, error }))),
        })

        editor.add({
          name: "trace",
          options: { namespace: "playwright", codemode: false },
          description: describe(
            "playwright.trace",
            "trace",
            "Capture a trace of the current page into the project's evidence directory.",
          ),
          input: Schema.Struct({ ...Session.fields, path: Schema.optionalKey(Schema.String) }),
          output: Result,
          execute: (input, context) =>
            call("trace", context, [input.session], () =>
              manager()
                .act(input.session, scope(context), {
                  action: "trace",
                  ...(input.path === undefined ? {} : { text: input.path }),
                })
                .pipe(Effect.map(result)),
            ).pipe(Effect.mapError((error) => new ToolFailure({ message: error.message, error }))),
        })

        editor.add({
          name: "upload",
          options: { namespace: "playwright", codemode: false },
          description: describe(
            "playwright.upload",
            "upload",
            "Upload one or more project files into a file input. Paths outside the project are refused.",
          ),
          input: Schema.Struct({ ...Session.fields, locator: Locator, paths: Schema.Array(Schema.String) }),
          output: Result,
          execute: (input, context) =>
            act("upload", "upload", (value) => [
              String(value.session),
              ...(Array.isArray(value.paths) ? value.paths.map(String) : []),
            ])(input, context).pipe(Effect.mapError((error) => new ToolFailure({ message: error.message, error }))),
        })

        editor.add({
          name: "download",
          options: { namespace: "playwright", codemode: false },
          description: describe(
            "playwright.download",
            "download",
            "Click a locator and save the resulting download inside the session artifacts directory.",
          ),
          input: Schema.Struct({ ...Session.fields, locator: Locator, path: Schema.optionalKey(Schema.String) }),
          output: Result,
          execute: (input, context) =>
            act("download", "download", (value) => [
              String(value.session),
              String(value.path ?? "download"),
            ])(input, context).pipe(Effect.mapError((error) => new ToolFailure({ message: error.message, error }))),
        })

        editor.add({
          name: "tabs",
          options: { namespace: "playwright", codemode: false },
          description: describe("playwright.tabs", "tabs", "List the open tabs in the session."),
          input: Session,
          output: Result,
          execute: (input, context) =>
            act("tabs", "tabs")(input, context).pipe(
              Effect.mapError((error) => new ToolFailure({ message: error.message, error })),
            ),
        })

        editor.add({
          name: "new_tab",
          options: { namespace: "playwright", codemode: false },
          description: describe("playwright.new_tab", "new_tab", "Open and select a new tab in the session."),
          input: Schema.Struct({ ...Session.fields, url: Schema.optionalKey(Schema.String) }),
          output: Result,
          execute: (input, context) =>
            act("new_tab", "new_tab", (value) => [String(value.url ?? value.session)])(input, context).pipe(
              Effect.mapError((error) => new ToolFailure({ message: error.message, error })),
            ),
        })

        for (const name of ["select_tab", "close_tab"] as const) {
          editor.add({
            name,
            options: { namespace: "playwright", codemode: false },
            description: describe(`playwright.${name}`, name, `${name === "select_tab" ? "Select" : "Close"} a tab by index.`),
            input: Schema.Struct({ ...Session.fields, tab: Schema.Number }),
            output: Result,
            execute: (input, context) =>
              act(name, name, (value) => [String(value.session), String(value.tab)])(input, context).pipe(
                Effect.mapError((error) => new ToolFailure({ message: error.message, error })),
              ),
          })
        }

        editor.add({
          name: "close",
          options: { namespace: "playwright", codemode: false },
          description: describe("playwright.close", "navigate", "Close the session and release its browser process."),
          input: Session,
          output: Schema.Struct({ closed: Schema.Boolean }),
          execute: (input, context) =>
            call("close", context, [input.session], () =>
              manager()
                .close(input.session, scope(context))
                .pipe(Effect.map(() => ({ output: { closed: true } as const, content: "Session closed." }))),
            ).pipe(
              Effect.mapError((error) => new ToolFailure({ message: error.message, error })),
              Effect.map((value) => value),
            ),
        })

        editor.add({
          name: "generate_tests",
          options: { namespace: "playwright", codemode: false },
          description:
            "playwright.generate_tests: write a Playwright spec into the project from named scenarios. Generation does not run the tests; call playwright.run_tests when the request authorizes execution.",
          input: Schema.Struct({
            file: Schema.String.annotate({ description: "Project-relative path of the spec to write" }),
            title: Schema.String,
            scenarios: Schema.Array(BrowserTests.Scenario),
          }),
          output: Schema.Struct({ path: Schema.String, code: Schema.String }),
          execute: (input, context) =>
            Effect.gen(function* () {
              const target = path.resolve(location.directory, input.file)
              if (!target.startsWith(location.directory + path.sep) && target !== location.directory)
                return yield* Effect.fail(new Error("The spec path must stay inside the project directory."))
              const code = BrowserTests.generate({ title: input.title, scenarios: input.scenarios })
              yield* call("generate_tests", context, [input.file], () =>
                Effect.tryPromise({ try: () => Bun.write(target, code), catch: (error) => error as Error }),
              )
              return {
                output: { path: target, code },
                content: `Wrote ${input.scenarios.length} scenario(s) to ${path.relative(location.directory, target)}.`,
              }
            }).pipe(Effect.mapError((error) => new ToolFailure({ message: error.message, error }))),
        })

        editor.add({
          name: "run_tests",
          options: { namespace: "playwright", codemode: false },
          description:
            "playwright.run_tests: execute an existing Playwright spec file or test directory inside the project and return structured results. Runs through the project's sandboxed shell; required browsers must already be installed. Generation and execution stay separate so a caller without execution permission can still generate.",
          input: Schema.Struct({
            path: Schema.String.annotate({ description: "Project-relative spec file or test directory to execute" }),
            engine: Schema.optionalKey(Schema.Literals(["chromium", "firefox", "webkit"])),
            headless: Schema.optionalKey(Schema.Boolean),
            grep: Schema.optionalKey(Schema.String).annotate({ description: "Only run tests whose title matches this regex" }),
            timeout: Schema.optionalKey(NonNegativeInt).annotate({ description: "Overall execution timeout in milliseconds" }),
            retries: Schema.optionalKey(NonNegativeInt),
            executionID: Schema.optionalKey(Schema.String),
            plan: Schema.optionalKey(Schema.String).annotate({ description: "Plan ID this run supports, for OB-70" }),
            task: Schema.optionalKey(Schema.String).annotate({ description: "Task ID this run supports" }),
            requirement: Schema.optionalKey(Schema.String),
          }),
          output: RunOutput,
          execute: (input, context) =>
            call("run_tests", context, [input.path, input.engine ?? "chromium"], () =>
              Effect.gen(function* () {
                const prepared = yield* PlaywrightRunner.prepare({
                  root: location.directory,
                  projectID: location.project.id,
                  sessionID: context.sessionID,
                  tests: input.path,
                  ...(input.engine === undefined ? {} : { engine: input.engine }),
                  ...(input.headless === undefined ? {} : { headless: input.headless }),
                  ...(input.grep === undefined ? {} : { grep: input.grep }),
                  ...(input.timeout === undefined ? {} : { timeoutMs: input.timeout }),
                  ...(input.retries === undefined ? {} : { retries: input.retries }),
                  ...(input.executionID === undefined ? {} : { executionID: input.executionID }),
                  ...(input.plan === undefined ? {} : { planID: input.plan }),
                  ...(input.task === undefined ? {} : { taskID: input.task }),
                })
                yield* context.progress({
                  executionID: prepared.executionID,
                  status: "RUNNING" as const,
                  phase: "execute" as const,
                })
                // The command is launched by the existing shell service, so the project's sandbox
                // policy and resource limits apply; this tool only prepares and interprets the run.
                const info = yield* shell.create({
                  command: prepared.command,
                  cwd: prepared.root,
                  timeout: prepared.timeoutMs,
                  metadata: { sessionID: context.sessionID },
                })
                const settled = yield* shell.result(info).pipe(
                  Effect.onInterrupt(() =>
                    Effect.gen(function* () {
                      yield* shell.remove(info.id).pipe(Effect.ignore)
                      yield* PlaywrightRunner.finish(prepared, { cancelled: true }).pipe(Effect.ignore)
                    }),
                  ),
                )
                if (!settled.capture)
                  return yield* Effect.fail(new Error("The Playwright command produced no captured output."))
                const output = ShellResult.output(settled)
                const execution = yield* PlaywrightRunner.finish(prepared, {
                  ...(output.exit === undefined ? {} : { exitCode: output.exit }),
                  timedOut: output.timeout === true,
                  output: output.output,
                })
                const verification =
                  input.plan === undefined
                    ? undefined
                    : PlaywrightRunner.check(execution, input.plan, input.requirement)
                const signature = PlaywrightRunner.signature(execution)
                const failed = execution.assertions.filter((assertion) => assertion.status !== "passed")
                const runFile = path.join(execution.runDirectory, "execution.json")
                return {
                  output: {
                    execution,
                    runFile,
                    ...(verification === undefined ? {} : { verification }),
                    ...(signature === undefined ? {} : { signature }),
                  },
                  content: [
                    `Playwright ${execution.status}: ${execution.totals.passed}/${execution.totals.total} passed, ${execution.totals.failed} failed, ${execution.totals.timedOut} timed out, ${execution.totals.skipped} skipped (${execution.durationMs} ms).`,
                    ...(failed.slice(0, FAILURE_LINES).map((assertion) => `- ${assertion.name}: ${assertion.status}`)),
                    ...(execution.error === undefined ? [] : [execution.error]),
                    `Result: ${runFile}`,
                  ].join("\n"),
                  // The task's durable evidence is built from this metadata after the run, so
                  // it carries the persisted result path and totals rather than the live run.
                  metadata: {
                    executionID: execution.executionID,
                    status: execution.status,
                    passed: execution.totals.passed,
                    failed: execution.totals.failed,
                    skipped: execution.totals.skipped,
                    total: execution.totals.total,
                    timedOut: execution.totals.timedOut,
                    artifacts: execution.artifacts.length,
                    runFile,
                  },
                }
              }),
            ).pipe(Effect.mapError((error) => new ToolFailure({ message: error.message, error }))),
        })
      })
      .pipe(Effect.orDie)
  }),
}
