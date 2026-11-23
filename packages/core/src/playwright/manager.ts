export * as BrowserSession from "./manager.js"

import { Effect, Schema } from "effect"
import { appendFile, mkdir, realpath, stat } from "node:fs/promises"
import path from "node:path"
import type { Driver, Handle, Tab } from "./driver.js"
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
    "crashed",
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
  /** Authorized project root; uploads may only name files inside it. */
  readonly root?: string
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
  readonly path?: string
  readonly url?: string
  readonly paths?: readonly string[]
  readonly tab?: number
  readonly timeoutMs?: number
  /** Screenshot framing: an element, a region, the viewport, or the full page (the default). */
  readonly region?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  readonly fullPage?: boolean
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
const ARTIFACT_LOG = "actions.ndjson"

const invalid = (message: string) => new BrowserError({ code: "invalid", message })
const failed = (message: string) => new BrowserError({ code: "action_failed", message })
const crashed = () =>
  new BrowserError({ code: "crashed", message: "The browser session closed or crashed before the action ran." })
const notFound = (id: string) => new BrowserError({ code: "not_found", message: `Unknown browser session: ${id}` })
const forbidden = () =>
  new BrowserError({ code: "forbidden", message: "This browser session belongs to another project or conversation." })

interface Entry {
  readonly session: Playwright.Session
  readonly handle: Handle
  readonly artifactsDir: string
  readonly root: string
}

interface Outcome {
  readonly output?: string
  readonly url?: string
  readonly evidence: readonly Playwright.Evidence[]
  readonly tabs?: readonly Tab[]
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
      const root = path.resolve(input.root ?? process.cwd())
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

      if (!(yield* options.driver.available(engine, root)))
        return yield* Effect.fail(
          new BrowserError({ code: "unavailable", message: `The ${engine} runtime is not available in this build.` }),
        )

      const url = input.url === undefined ? undefined : yield* checkUrl(input.url)
      pending++
      const launched = yield* (mode === "cdp"
        ? options.driver.connect(input.endpoint ?? "", root)
        : options.driver.launch({ engine, headless: mode === "headed" ? false : (input.headless ?? true), root })
      ).pipe(
        Effect.mapError((error) => failed(error.message)),
        Effect.ensuring(Effect.sync(() => pending--)),
      )

      if (url !== undefined)
        yield* launched.goto(url).pipe(
          Effect.mapError((error) => failed(error.message)),
          Effect.catch((error) =>
            Effect.gen(function* () {
              yield* launched.close()
              return yield* Effect.fail(error)
            }),
          ),
        )

      yield* Effect.tryPromise({
        try: () => mkdir(input.artifactsDir, { recursive: true }),
        catch: () => invalid("The Playwright artifacts directory could not be created."),
      })

      const timestamp = now()
      const session: Playwright.Session = {
        id: id(),
        projectID: input.projectID,
        sessionID: input.sessionID,
        engine,
        mode,
        headless: mode === "headed" ? false : (input.headless ?? true),
        status: "ready",
        ...(url === undefined ? {} : { url: redactUrl(url) }),
        createdAt: timestamp,
        lastUsedAt: timestamp,
        actions: 0,
        timeoutMs: input.timeoutMs ?? timeout,
      }
      entries.set(session.id, {
        session,
        handle: launched,
        artifactsDir: input.artifactsDir,
        root: path.resolve(input.root ?? process.cwd()),
      })
      return session
    })

  const actionRecord = (
    entry: Entry,
    input: ActInput,
    result: {
      readonly id: string
      readonly status: "ok" | "failed"
      readonly startedAt: number
      readonly completedAt: number
      readonly output?: string
      readonly error?: string
      readonly url?: string
      readonly evidence?: readonly Playwright.Evidence[]
      readonly tabs?: readonly Tab[]
    },
  ): Playwright.ActionResult => ({
    executionID: result.id,
    projectID: entry.session.projectID,
    sessionID: entry.session.id,
    tool: `playwright.${input.action}`,
    traceID: entry.session.sessionID,
    action: input.action,
    ok: result.status === "ok",
    status: result.status,
    ...(result.url === undefined ? {} : { url: result.url }),
    ...(result.output === undefined ? {} : { output: result.output }),
    ...(result.error === undefined ? {} : { error: result.error }),
    console: [...entry.handle.console()],
    network: [...entry.handle.network()],
    evidence: [...(result.evidence ?? [])],
    ...(result.tabs === undefined ? {} : { tabs: result.tabs }),
    startedAt: result.startedAt,
    completedAt: result.completedAt,
    durationMs: Math.max(0, result.completedAt - result.startedAt),
    at: result.startedAt,
  })

  // Interactive actions are evidence too. The append-only file survives the browser process and
  // uses the same project/session identity as a generated test run; it never contains form values.
  const record = (entry: Entry, result: Playwright.ActionResult): Effect.Effect<void> =>
    Effect.tryPromise({
      try: () => appendFile(path.join(entry.artifactsDir, ARTIFACT_LOG), `${JSON.stringify(result)}\n`),
      catch: (error) => error as Error,
    }).pipe(
      Effect.catch((error) =>
        Effect.logWarning("playwright action evidence was not persisted", {
          sessionID: entry.session.id,
          action: result.action,
          error: error.message,
        }),
      ),
      Effect.asVoid,
    )

  const dispatch = (entry: Entry, input: ActInput): Effect.Effect<Outcome, BrowserError> =>
    Effect.gen(function* () {
      const handle = entry.handle
      switch (input.action) {
        case "navigate": {
          if (input.url === undefined) return yield* Effect.fail(invalid("Navigation requires a URL."))
          const url = yield* checkUrl(input.url)
          yield* handle.goto(url).pipe(Effect.mapError((error) => failed(error.message)))
          return { url: redactUrl(url), output: `Navigated to ${redactUrl(url)}`, evidence: [] }
        }
        case "new_tab": {
          const url = input.url === undefined ? undefined : yield* checkUrl(input.url)
          yield* handle.newTab(url).pipe(Effect.mapError((error) => failed(error.message)))
          const tabs = yield* handle.tabs().pipe(Effect.mapError((error) => failed(error.message)))
          return { ...(url === undefined ? {} : { url: redactUrl(url) }), output: "Opened a browser tab.", evidence: [], tabs }
        }
        case "tabs": {
          const tabs = yield* handle.tabs().pipe(Effect.mapError((error) => failed(error.message)))
          return {
            output: tabs.map((tab) => `${tab.index}: ${tab.title} (${tab.url})${tab.active ? " [active]" : ""}`).join("\n"),
            evidence: [],
            tabs,
          }
        }
        case "select_tab": {
          yield* handle.selectTab(input.tab ?? 0).pipe(Effect.mapError((error) => failed(error.message)))
          const tabs = yield* handle.tabs().pipe(Effect.mapError((error) => failed(error.message)))
          return { output: `Selected tab ${input.tab ?? 0}.`, evidence: [], tabs }
        }
        case "close_tab": {
          yield* handle.closeTab(input.tab ?? 0).pipe(Effect.mapError((error) => failed(error.message)))
          const tabs = yield* handle.tabs().pipe(Effect.mapError((error) => failed(error.message)))
          return { output: `Closed tab ${input.tab ?? 0}.`, evidence: [], tabs }
        }
        case "click":
          yield* handle.click(requireLocator(input)).pipe(Effect.mapError((error) => failed(error.message)))
          return { output: `Clicked ${requireLocator(input).value}`, evidence: [] }
        case "fill":
          yield* handle
            .fill(requireLocator(input), requireValue(input, "text to enter"))
            .pipe(Effect.mapError((error) => failed(error.message)))
          return { output: `Filled ${requireLocator(input).value}`, evidence: [] }
        case "type":
          yield* handle
            .type(requireLocator(input), requireValue(input, "text to type"))
            .pipe(Effect.mapError((error) => failed(error.message)))
          return { output: `Typed into ${requireLocator(input).value}`, evidence: [] }
        case "select":
          yield* handle
            .select(requireLocator(input), requireValue(input, "value to select"))
            .pipe(Effect.mapError((error) => failed(error.message)))
          return { output: `Selected ${input.value ?? ""}`, evidence: [] }
        case "upload": {
          const paths = yield* uploadPaths(entry, input.paths)
          yield* handle
            .upload(requireLocator(input), paths)
            .pipe(Effect.mapError((error) => failed(error.message)))
          return { output: `Uploaded ${paths.length} file(s) to ${requireLocator(input).value}.`, evidence: [] }
        }
        case "download": {
          const file = yield* artifactPath(entry, input.path ?? input.text, "download")
          yield* handle
            .download(requireLocator(input), file)
            .pipe(Effect.mapError((error) => failed(error.message)))
          return {
            output: `Download saved to ${file}`,
            evidence: [{ kind: "attachment", path: file, at: now() }],
          }
        }
        case "press":
          yield* handle
            .press(requireValue(input, "key"))
            .pipe(Effect.mapError((error) => failed(error.message)))
          return { output: `Pressed ${input.key ?? input.value ?? ""}`, evidence: [] }
        case "scroll":
          yield* handle.scroll(input.dy ?? 0).pipe(Effect.mapError((error) => failed(error.message)))
          return { output: `Scrolled ${input.dy ?? 0}px`, evidence: [] }
        case "wait":
          yield* handle
            .wait({
              ...(input.locator === undefined ? {} : { locator: input.locator }),
              ...(input.text === undefined ? {} : { text: input.text }),
              timeoutMs: input.timeoutMs ?? timeout,
            })
            .pipe(Effect.mapError((error) => failed(error.message)))
          return { output: "Condition satisfied.", evidence: [] }
        case "inspect": {
          const snapshot = yield* handle.inspect().pipe(Effect.mapError((error) => failed(error.message)))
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
          const snapshot = yield* handle.inspect().pipe(Effect.mapError((error) => failed(error.message)))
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

  const capture = (entry: Entry, first: number, input: ActInput): Effect.Effect<Outcome, BrowserError> =>
    Effect.gen(function* () {
      const timestamp = now()
      if (input.action === "screenshot") {
        const file = yield* artifactPath(entry, input.text, "png", first)
        const region = yield* checkedRegion(input.region)
        yield* entry.handle
          .screenshot({
            path: file,
            ...(input.locator === undefined ? {} : { locator: input.locator }),
            ...(region === undefined ? {} : { clip: region }),
            ...(input.fullPage === undefined ? {} : { fullPage: input.fullPage }),
          })
          .pipe(Effect.mapError((error) => failed(error.message)))
        // The size is read back from the written file, so a capture that produced nothing is not
        // reported as a dimension. It is metadata only: a header this build cannot parse does not
        // turn a successful capture into a failure.
        const size = yield* pngSize(file)
        return {
          output: `Screenshot saved to ${file}${size === undefined ? "" : ` (${size.width}×${size.height})`}`,
          evidence: [{ kind: "screenshot", path: file, at: timestamp }],
        }
      }
      const file = yield* artifactPath(entry, input.text, "zip", first)
      yield* entry.handle.startTrace().pipe(Effect.mapError((error) => failed(error.message)))
      yield* entry.handle.stopTrace(file).pipe(Effect.mapError((error) => failed(error.message)))
      return { output: `Trace saved to ${file}`, evidence: [{ kind: "trace", path: file, at: timestamp }] }
    })

  const act = (sessionID: string, scope: Scope, input: ActInput) =>
    Effect.gen(function* () {
      const entry = yield* owned(sessionID, scope)
      const startedAt = now()
      const actionID = crypto.randomUUID()
      const first = entry.session.actions + 1
      // A crashed browser is a terminal condition for this session. Report it as a recorded failure
      // instead of letting the next Playwright call surface as an opaque protocol error.
      if (!entry.handle.alive()) {
        const completedAt = now()
        update(entry, { lastUsedAt: completedAt, error: crashed().message, status: "failed" })
        yield* record(
          entry,
          actionRecord(entry, input, {
            id: actionID,
            status: "failed",
            startedAt,
            completedAt,
            error: crashed().message,
          }),
        )
        return yield* Effect.fail(crashed())
      }
      const effect =
        input.action === "screenshot" || input.action === "trace"
          ? capture(entry, first, input)
          : dispatch(entry, input)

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
            const completedAt = now()
            update(entry, { lastUsedAt: completedAt, error: error.message })
            yield* record(
              entry,
              actionRecord(entry, input, {
                id: actionID,
                status: "failed",
                startedAt,
                completedAt,
                error: error.message,
              }),
            )
            return yield* Effect.fail(error)
          }),
        ),
      )

      const completedAt = now()
      update(entry, {
        lastUsedAt: completedAt,
        actions: first,
        status: "ready",
        ...(outcome.url === undefined ? {} : { url: outcome.url }),
      })
      const result = actionRecord(entry, input, {
        id: actionID,
        status: "ok",
        startedAt,
        completedAt,
        ...(outcome.output === undefined ? {} : { output: outcome.output }),
        ...(outcome.url === undefined ? {} : { url: outcome.url }),
        ...(outcome.evidence.length === 0 ? {} : { evidence: outcome.evidence }),
        ...(outcome.tabs === undefined ? {} : { tabs: outcome.tabs }),
      })
      yield* record(entry, result)
      return result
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

function checkUrl(value: string): Effect.Effect<string, BrowserError> {
  if (!URL.canParse(value)) return Effect.fail(invalid("The URL is not valid."))
  const url = new URL(value)
  if (url.protocol !== "http:" && url.protocol !== "https:")
    return Effect.fail(invalid("Browser navigation only supports http and https URLs."))
  if (url.username !== "" || url.password !== "")
    return Effect.fail(invalid("Browser navigation must not contain URL credentials."))
  return Effect.succeed(value)
}

function within(base: string, value: string) {
  const root = path.resolve(base)
  const target = path.resolve(value)
  return target === root || target.startsWith(root + path.sep)
}

function artifactPath(
  entry: Entry,
  value: string | undefined,
  extension: string,
  sequence = entry.session.actions + 1,
): Effect.Effect<string, BrowserError> {
  if (value !== undefined && !within(entry.artifactsDir, path.resolve(entry.artifactsDir, value)))
    return Effect.fail(invalid("Screenshots, traces and downloads must stay inside the session artifacts directory."))
  return Effect.succeed(
    value === undefined
      ? path.join(entry.artifactsDir, `${entry.session.id}-${sequence}.${extension}`)
      : path.resolve(entry.artifactsDir, value),
  )
}

function uploadPaths(entry: Entry, values: readonly string[] | undefined): Effect.Effect<readonly string[], BrowserError> {
  return Effect.gen(function* () {
    if (values === undefined || values.length === 0)
      return yield* Effect.fail(invalid("Upload requires at least one project-relative file path."))
    return yield* Effect.forEach(values, (value) =>
      Effect.gen(function* () {
        const resolved = yield* Effect.tryPromise({
          try: () => realpath(value),
          catch: () => invalid(`The upload file does not exist: ${value}`),
        })
        const info = yield* Effect.tryPromise({
          try: () => stat(resolved),
          catch: () => invalid(`The upload file is not readable: ${value}`),
        })
        if (!info.isFile()) return yield* Effect.fail(invalid(`Uploads must be files: ${value}`))
        if (!within(entry.root, resolved))
          return yield* Effect.fail(invalid("Uploads must stay inside the project directory."))
        return resolved
      }),
    )
  })
}

function requireLocator(input: ActInput): Playwright.Locator {
  if (input.locator === undefined) throw invalid("This action requires a locator.")
  return input.locator
}

/** A clip larger than this is a typo or an attack, not a capture. */
const REGION_LIMIT = 20_000

function checkedRegion(region: ActInput["region"]): Effect.Effect<ActInput["region"], BrowserError> {
  if (region === undefined) return Effect.succeed(undefined)
  const values = [region.x, region.y, region.width, region.height]

  if (!values.every((value) => Number.isFinite(value) && value >= 0) || region.width === 0 || region.height === 0)
    return Effect.fail(
      invalid("A screenshot region needs non-negative coordinates and a positive width and height."),
    )
  if (values.some((value) => value > REGION_LIMIT))
    return Effect.fail(invalid(`A screenshot region may not exceed ${REGION_LIMIT} pixels on any edge.`))
  return Effect.succeed(region)
}

/** The PNG's own IHDR dimensions, or nothing when the file is absent or not a PNG. */
const pngSize = (file: string): Effect.Effect<{ readonly width: number; readonly height: number } | undefined> =>
  Effect.promise(async () => {
    try {
      const header = new Uint8Array(await Bun.file(file).slice(0, 24).arrayBuffer())
      if (header.length < 24 || header[0] !== 0x89 || header[1] !== 0x50 || header[2] !== 0x4e || header[3] !== 0x47)
        return undefined

      const view = new DataView(header.buffer, header.byteOffset, header.byteLength)
      return { width: view.getUint32(16), height: view.getUint32(20) }
    } catch {
      return undefined
    }
  })

function requireValue(input: ActInput, what: string): string {
  if (input.value === undefined || input.value.length === 0) throw invalid(`This action requires ${what}.`)
  return input.value
}
