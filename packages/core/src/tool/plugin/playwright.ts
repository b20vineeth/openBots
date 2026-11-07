export * as PlaywrightTool from "./playwright.js"

import { ToolFailure } from "@openbots/ai"
import type { Context } from "@openbots/plugin/effect/plugin"
import type { Playwright } from "@openbots/schema/playwright"
import { Effect, Schema } from "effect"
import { mkdir } from "node:fs/promises"
import path from "node:path"
import { Location } from "../../location.js"
import { Permission } from "../../permission.js"
import { BrowserSession } from "../../playwright/manager.js"
import { manager } from "../../playwright/runtime.js"
import { BrowserTests } from "../../playwright/tests.js"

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
  session: Schema.String,
  ok: Schema.Boolean,
  url: Schema.optionalKey(Schema.String),
  output: Schema.optionalKey(Schema.String),
  console: Schema.Array(Schema.String),
  network: Schema.Array(Schema.String),
  evidence: Schema.Array(Schema.String),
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
    ...(typeof input.dy === "number" ? { dy: input.dy } : {}),
    ...(typeof input.timeoutMs === "number" ? { timeoutMs: input.timeoutMs } : {}),
  }
}

function isLocator(value: unknown): value is Playwright.Locator {
  if (typeof value !== "object" || value === null) return false
  const candidate = value as { by?: unknown; value?: unknown }
  return typeof candidate.by === "string" && typeof candidate.value === "string"
}

const describe = (name: string, action: Playwright.ActionName, detail: string) =>
  `${name}: ${detail}\n\nRuns in the browser session identified by \`session\`. A session is isolated and owned by this conversation; an action that needs a locator uses role, label or test ID where possible.`

export const Plugin = {
  id: "tool.playwright",
  effect: Effect.fn("PlaywrightTool.Plugin")(function* (ctx: Context) {
    const permission = yield* Permission.Service
    const location = yield* Location.Service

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
        session: value.sessionID,
        ok: value.ok,
        ...(value.url === undefined ? {} : { url: value.url }),
        ...(value.output === undefined ? {} : { output: value.output }),
        console: value.console,
        network: value.network,
        evidence: value.evidence.map((item) => item.path),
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

        for (const name of ["screenshot", "trace"] as const) {
          editor.add({
            name,
            options: { namespace: "playwright", codemode: false },
            description: describe(
              `playwright.${name}`,
              name,
              `Capture a ${name} of the current page into the project's evidence directory.`,
            ),
            input: Schema.Struct({ ...Session.fields, path: Schema.optionalKey(Schema.String) }),
            output: Result,
            execute: (input, context) =>
              call(name, context, [input.session], () =>
                manager()
                  .act(input.session, scope(context), {
                    action: name,
                    ...(input.path === undefined ? {} : { text: input.path }),
                  })
                  .pipe(Effect.map(result)),
              ).pipe(Effect.mapError((error) => new ToolFailure({ message: error.message, error }))),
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
            "playwright.generate_tests: write a Playwright spec into the project from named scenarios. Generation does not run the tests; use the shell tool to execute the file when the request authorizes it.",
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
      })
      .pipe(Effect.orDie)
  }),
}
