export * as BrowserSession from "./manager.js"

import { Effect, Schema } from "effect"
import type { Driver, Handle } from "./driver.js"
import { redactUrl } from "./driver.js"
import type { Playwright } from "@openbots/schema/playwright"

/**
 * Owns every live browser of this process.
 *
 * Admission, ownership, limits, timeouts and cleanup are decided here once, so a tool cannot launch
 * an unowned browser or reach another conversation's session. It never interprets page content and
 * never runs a shell command: a session only exists because an authorized tool asked for it.
 */
export class BrowserError extends Schema.TaggedError<BrowserError>()("Playwright.BrowserError", {
  code: Schema.Literals([
    "unavailable",
    "limit",
    "not_found",
    "forbidden",
    "cdp_denied",
    "timeout",
    "action_failed",
    "invalid",
  ]),
  message: Schema.String,
}) {}

export interface Scope {
  readonly projectID: string
  readonly sessionID: string
}

export interface CreateInput extends Scope {
  readonly artifactsDir: string
  readonly engine?: Playwright.Engine
  readonly mode?: Playwright.Mode
  readonly headless?: boolean
  readonly url?: string
  readonly endpoint?: string
  readonly timeoutMs?: number
}

export interface ActInput {
  readonly action: Playwright.ActionName
  readonly locator?: Playwright.Locator
  readonly value?: string
  readonly key?: string
  readonly dy?: number
  readonly text?: string
  readonly url?: string
  readonly timeoutMs?: number
}

export interface Options {
  readonly driver: Driver
  readonly maxSessions?: number
  readonly timeoutMs?: number
  readonly now?: () => number
  readonly id?: () => string
}

export interface Manager {
  readonly create: (input: CreateInput) => Effect.Effect<Playwright.Session, BrowserError>
  readonly act: (id: string, scope: Scope, input: ActInput) => Effect.Effect<Playwright.ActionResult, BrowserError>
  readonly get: (id: string, scope: Scope) => Effect.Effect<Playwright.Session, BrowserError>
  readonly list: (scope: Scope) => Effect.Effect<readonly Playwright.Session[]>
  readonly cancel: (id: string, scope: Scope) => Effect.Effect<void, BrowserError>
  readonly close: (id: string, scope: Scope) => Effect.Effect<void, BrowserError>
  readonly closeAll: () => Effect.Effect<void>
}

export const DEFAULT_TIMEOUT_MS = 30_000
export const DEFAULT_MAX_SESSIONS = 4

/** A CDP endpoint must be a loopback debugging port, never a remote one. */
const LOOPBACK = /^(ws|http):\/\/(127\.0\.0\.1|localhost|\[::1\])(:\d+)?(\/.*)?$/

const invalid = (message: string) => new BrowserError({ code: "invalid", message })
const failed = (message: string) => new BrowserError({ code: "action_failed", message })
const notFound = (id: string) => new BrowserError({ code: "not_found", message: `Unknown browser session: ${id}` })
const forbidden = () =>
  new BrowserError({ code: "forbidden", message: "This browser session belongs to another project or conversation." })

interface Entry {
  readonly session: Playwright.Session
  readonly handle: Handle
  readonly artifactsDir: string
}

interface Outcome {
  readonly output?: string
  readonly url?: string
  readonly evidence: readonly Playwright.Evidence[]
}

export function create(options: Options): Manager {
  const now = options.now ?? Date.now
  const id = options.id ?? (() => crypto.randomUUID())
  const timeout = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maximum = options.maxSessions ?? DEFAULT_MAX_SESSIONS
  const entries = new Map<string, Entry>()
  let pending = 0

  const bounded = <A>(effect: Effect.Effect<A, Error>, ms: number, message: string) =>
    effect.pipe(
      Effect.timeoutOrElse({
        duration: ms,
        orElse: () => Effect.fail(new BrowserError({ code: "timeout", message }) as Error),
      }),
    )

  const owned = (sessionID: string, scope: Scope): Effect.Effect<Entry, BrowserError> => {
    const entry = entries.get(sessionID)
    if (entry === undefined) return Effect.fail(notFound(sessionID))
    if (entry.session.projectID !== scope.projectID || entry.session.sessionID !== scope.sessionID)
      return Effect.fail(forbidden())
    return Effect.succeed(entry)
  }

  const update = (entry: Entry, change: Partial<Playwright.Session>) => {
    const session = { ...entry.session, ...change }
    entries.set(session.id, { ...entry, session })
    return session
  }

  const createSession = (input: CreateInput) =>
    Effect.gen(function* () {
      const mode = input.mode ?? "isolated"
      const engine = input.engine ?? "chromium"
      if (mode === "cdp") {
        if (engine !== "chromium") return yield* Effect.fail(invalid("CDP attachment only supports Chromium."))
        if (input.endpoint === undefined)
          return yield* Effect.fail(
            new BrowserError({ code: "cdp_denied", message: "CDP mode requires an authorized loopback endpoint." }),
          )
        if (!LOOPBACK.test(input.endpoint))
          return yield* Effect.fail(
            new BrowserError({
              code: "cdp_denied",
              message: "CDP endpoints must be loopback addresses such as http://127.0.0.1:9222.",
            }),
          )
      }
      if (mode === "headed" && input.headless === true)
        return yield* Effect.fail(invalid("Headed mode cannot request a headless browser."))

      if (entries.size + pending >= maximum)
        return yield* Effect.fail(
          new BrowserError({
            code: "limit",
            message: `At most ${maximum} browser sessions may run at once; close one before launching another.`,
          }),
        )

      if (!(yield* options.driver.available(engine)))
        return yield* Effect.fail(
          new BrowserError({ code: "unavailable", message: `The ${engine} runtime is not available in this build.` }),
        )

      pending++
      const launched = yield* (mode === "cdp"
        ? options.driver.connect(input.endpoint ?? "")
        : options.driver.launch({ engine, headless: mode === "headed" ? false : (input.headless ?? true) })
      ).pipe(
        Effect.mapError((error) => failed(error.message)),
        Effect.ensuring(Effect.sync(() => pending--)),
      )

      if (input.url !== undefined)
        yield* launched.goto(input.url).pipe(
          Effect.mapError((error) => failed(error.message)),
          Effect.catch((error) =>
            Effect.gen(function* () {
              yield* launched.close()
              return yield* Effect.fail(error)
            }),
          ),
        )

      const timestamp = now()
      const session: Playwright.Session = {
        id: id(),
        projectID: input.projectID,
        sessionID: input.sessionID,
        engine,
        mode,
        headless: mode === "headed" ? false : (input.headless ?? true),
        status: "ready",
        ...(input.url === undefined ? {} : { url: redactUrl(input.url) }),
        createdAt: timestamp,
        lastUsedAt: timestamp,
        actions: 0,
        timeoutMs: input.timeoutMs ?? timeout,
      }
      entries.set(session.id, { session, handle: launched, artifactsDir: input.artifactsDir })
      return session
    })

  const dispatch = (handle: Handle, input: ActInput): Effect.Effect<Outcome, Error> =>
    Effect.gen(function* () {
      switch (input.action) {
        case "navigate": {
          if (input.url === undefined) return yield* Effect.fail(invalid("Navigation requires a URL."))
          yield* handle.goto(input.url)
          return { url: redactUrl(input.url), output: `Navigated to ${redactUrl(input.url)}`, evidence: [] }
        }
        case "click":
          yield* handle.click(requireLocator(input))
          return { output: `Clicked ${requireLocator(input).value}`, evidence: [] }
        case "fill":
          yield* handle.fill(requireLocator(input), requireValue(input, "text to enter"))
          return { output: `Filled ${requireLocator(input).value}`, evidence: [] }
        case "select":
          yield* handle.select(requireLocator(input), requireValue(input, "value to select"))
          return { output: `Selected ${input.value ?? ""}`, evidence: [] }
        case "press":
          yield* handle.press(requireValue(input, "key"))
          return { output: `Pressed ${input.value ?? ""}`, evidence: [] }
        case "scroll":
          yield* handle.scroll(input.dy ?? 0)
          return { output: `Scrolled ${input.dy ?? 0}px`, evidence: [] }
        case "wait":
          yield* handle.wait({
            ...(input.locator === undefined ? {} : { locator: input.locator }),
            ...(input.text === undefined ? {} : { text: input.text }),
            timeoutMs: input.timeoutMs ?? timeout,
          })
          return { output: "Condition satisfied.", evidence: [] }
        case "inspect": {
          const snapshot = yield* handle.inspect()
          return {
            url: snapshot.url,
            evidence: [],
            output: [
              `URL: ${snapshot.url}`,
              `Title: ${snapshot.title}`,
              ...(snapshot.headings.length === 0 ? [] : ["Headings:", ...snapshot.headings.map((item) => `- ${item}`)]),
              ...(snapshot.links.length === 0 ? [] : [`Links: ${snapshot.links.join(", ")}`]),
              ...(snapshot.fields.length === 0 ? [] : [`Fields: ${snapshot.fields.join(", ")}`]),
              "",
              snapshot.text,
            ].join("\n"),
          }
        }
        case "assert": {
          const snapshot = yield* handle.inspect()
          const expected = requireValue(input, "expected text")
          if (!snapshot.text.includes(expected) && !snapshot.title.includes(expected))
            return yield* Effect.fail(failed(`Expected the page to contain ${JSON.stringify(expected)}.`))
          return { url: snapshot.url, output: `Page contains ${JSON.stringify(expected)}.`, evidence: [] }
        }
        case "screenshot":
        case "trace":
          return { output: `${input.action} captured.`, evidence: [] }
      }
    })

  const capture = (entry: Entry, first: number, input: ActInput): Effect.Effect<Outcome, Error> =>
    Effect.gen(function* () {
      const timestamp = now()
      if (input.action === "screenshot") {
        const path = input.text ?? `${entry.artifactsDir}/${entry.session.id}-${first}.png`
        yield* entry.handle.screenshot(path)
        return { output: `Screenshot saved to ${path}`, evidence: [{ kind: "screenshot", path, at: timestamp }] }
      }
      const path = input.text ?? `${entry.artifactsDir}/${entry.session.id}-${first}.zip`
      yield* entry.handle.startTrace()
      yield* entry.handle.stopTrace(path)
      return { output: `Trace saved to ${path}`, evidence: [{ kind: "trace", path, at: timestamp }] }
    })

  const act = (sessionID: string, scope: Scope, input: ActInput) =>
    Effect.gen(function* () {
      const entry = yield* owned(sessionID, scope)
      const at = now()
      const first = entry.session.actions + 1
      const effect =
        input.action === "screenshot" || input.action === "trace"
          ? capture(entry, first, input)
          : dispatch(entry.handle, input)

      const outcome = yield* bounded(
        effect,
        input.timeoutMs ?? entry.session.timeoutMs,
        `The ${input.action} action timed out.`,
      ).pipe(
        Effect.mapError((error) =>
          error instanceof BrowserError ? error : failed(`The ${input.action} action failed: ${error.message}`),
        ),
        Effect.catch((error) =>
          Effect.gen(function* () {
            update(entry, { lastUsedAt: at, error: error.message })
            return yield* Effect.fail(error)
          }),
        ),
      )

      update(entry, {
        lastUsedAt: at,
        actions: first,
        status: "ready",
        ...(outcome.url === undefined ? {} : { url: outcome.url }),
      })
      return {
        sessionID,
        action: input.action,
        ok: true,
        ...(outcome.url === undefined ? {} : { url: outcome.url }),
        ...(outcome.output === undefined ? {} : { output: outcome.output }),
        console: [...entry.handle.console()],
        network: [...entry.handle.network()],
        evidence: [...outcome.evidence],
        at,
      }
    })

  return {
    create: Effect.fn("Playwright.create")(createSession),
    act: Effect.fn("Playwright.act")(act),
    get: Effect.fn("Playwright.get")((sessionID, scope) =>
      owned(sessionID, scope).pipe(Effect.map((entry) => entry.session)),
    ),
    list: Effect.fn("Playwright.list")((scope) =>
      Effect.sync(() =>
        Array.from(entries.values())
          .map((entry) => entry.session)
          .filter((session) => session.projectID === scope.projectID && session.sessionID === scope.sessionID),
      ),
    ),
    cancel: Effect.fn("Playwright.cancel")(function* (sessionID, scope) {
      const entry = yield* owned(sessionID, scope)
      update(entry, { status: "cancelled", lastUsedAt: now() })
      yield* entry.handle.close()
      entries.delete(sessionID)
    }),
    close: Effect.fn("Playwright.close")(function* (sessionID, scope) {
      const entry = yield* owned(sessionID, scope)
      update(entry, { status: "closed", lastUsedAt: now() })
      yield* entry.handle.close()
      entries.delete(sessionID)
    }),
    closeAll: Effect.fn("Playwright.closeAll")(function* () {
      const live = Array.from(entries.values())
      entries.clear()
      yield* Effect.forEach(live, (entry) => entry.handle.close(), { discard: true })
    }),
  }
}

function requireLocator(input: ActInput): Playwright.Locator {
  if (input.locator === undefined) throw invalid("This action requires a locator.")
  return input.locator
}

function requireValue(input: ActInput, what: string): string {
  if (input.value === undefined || input.value.length === 0) throw invalid(`This action requires ${what}.`)
  return input.value
}
