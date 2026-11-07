export * as BrowserDriver from "./driver.js"

import { Effect } from "effect"
import type { Playwright } from "@openbots/schema/playwright"

/** The bounded facts an action may read back from a page. */
export interface Snapshot {
  readonly url: string
  readonly title: string
  readonly text: string
  readonly headings: readonly string[]
  readonly links: readonly string[]
  readonly fields: readonly string[]
}

/**
 * One live browser the manager owns.
 *
 * The manager never talks to Playwright directly: it dispatches to this handle, which is why the
 * lifecycle, ownership, limits and cleanup rules can be tested without launching a browser.
 */
export interface Handle {
  readonly goto: (url: string) => Effect.Effect<void, Error>
  readonly click: (locator: Playwright.Locator) => Effect.Effect<void, Error>
  readonly fill: (locator: Playwright.Locator, value: string) => Effect.Effect<void, Error>
  readonly select: (locator: Playwright.Locator, value: string) => Effect.Effect<void, Error>
  readonly press: (key: string) => Effect.Effect<void, Error>
  readonly scroll: (dy: number) => Effect.Effect<void, Error>
  readonly wait: (input: { locator?: Playwright.Locator; text?: string; timeoutMs: number }) => Effect.Effect<void, Error>
  readonly inspect: () => Effect.Effect<Snapshot, Error>
  readonly screenshot: (path: string) => Effect.Effect<void, Error>
  readonly startTrace: () => Effect.Effect<void, Error>
  readonly stopTrace: (path: string) => Effect.Effect<void, Error>
  readonly console: () => readonly string[]
  readonly network: () => readonly string[]
  readonly close: () => Effect.Effect<void>
}

export interface Driver {
  readonly available: (engine: Playwright.Engine) => Effect.Effect<boolean>
  readonly launch: (input: {
    readonly engine: Playwright.Engine
    readonly headless: boolean
  }) => Effect.Effect<Handle, Error>
  readonly connect: (endpoint: string) => Effect.Effect<Handle, Error>
}

/** Bounded readbacks: a page cannot grow a tool result without limit. */
export const MAX_TEXT = 8_000
export const MAX_ITEMS = 20

const clip = (text: string) => (text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}…` : text)

/**
 * The real driver. The module is resolved at run time, so a build without browser runtimes still
 * typechecks and still answers every other tool; a launch then fails with a clear message.
 */
export const playwrightDriver: Driver = {
  available: (engine) =>
    Effect.tryPromise({
      try: async () => (await load())[engine] !== undefined,
      catch: () => new Error("Playwright is not installed in this build."),
    }).pipe(Effect.orElseSucceed(() => false)),
  launch: (input) =>
    Effect.tryPromise({
      try: async () => {
        const module = await load()
        const browser = await module[input.engine].launch({ headless: input.headless })
        return handle(await browser.newContext({ serviceWorkers: "block" }))
      },
      catch: (error) => new Error(message(error)),
    }),
  connect: (endpoint) =>
    Effect.tryPromise({
      try: async () => {
        const module = await load()
        const browser = await module.chromium.connectOverCDP(endpoint)
        return handle(browser.contexts()[0] ?? (await browser.newContext()))
      },
      catch: (error) => new Error(message(error)),
    }),
}

interface LocatorLike {
  readonly click: () => Promise<void>
  readonly fill: (value: string) => Promise<void>
  readonly selectOption: (value: string) => Promise<unknown>
  readonly waitFor: (options?: { timeout?: number }) => Promise<void>
  readonly innerText: () => Promise<string>
  readonly allInnerTexts: () => Promise<string[]>
  readonly evaluateAll: <R>(fn: (nodes: readonly { href?: string; name?: string }[]) => R) => Promise<R>
}

interface PageLike {
  readonly goto: (url: string, options?: { waitUntil?: string; timeout?: number }) => Promise<unknown>
  readonly getByRole: (role: string, options?: { name?: string; exact?: boolean }) => LocatorLike
  readonly getByLabel: (value: string, options?: { exact?: boolean }) => LocatorLike
  readonly getByTestId: (value: string) => LocatorLike
  readonly getByText: (value: string, options?: { exact?: boolean }) => LocatorLike
  readonly locator: (selector: string) => LocatorLike
  readonly title: () => Promise<string>
  readonly url: () => string
  readonly keyboard: { readonly press: (key: string) => Promise<void> }
  readonly mouse: { readonly wheel: (dx: number, dy: number) => Promise<void> }
  readonly screenshot: (options: { path: string; fullPage?: boolean }) => Promise<unknown>
  readonly waitForLoadState: (state: string, options?: { timeout?: number }) => Promise<void>
  readonly on: (event: string, handler: (value: never) => void) => void
}

interface ContextLike {
  readonly newPage: () => Promise<PageLike>
  readonly pages: () => readonly PageLike[]
  readonly tracing: {
    readonly start: (options: { screenshots: boolean; snapshots: boolean }) => Promise<void>
    readonly stop: (options: { path: string }) => Promise<void>
  }
  readonly browser: () => { readonly close: () => Promise<void> } | null
}

interface BrowserLike {
  readonly newContext: (options?: { serviceWorkers?: string }) => Promise<ContextLike>
  readonly contexts: () => readonly ContextLike[]
}

interface Launcher {
  readonly launch: (options: { headless: boolean }) => Promise<BrowserLike>
  readonly connectOverCDP: (endpoint: string) => Promise<BrowserLike>
}

interface Module {
  readonly chromium: Launcher
  readonly firefox: Launcher
  readonly webkit: Launcher
}

/** Resolved by name so TypeScript does not require Playwright in this package's dependencies. */
async function load(): Promise<Module> {
  const specifier = "@playwright/test"
  return (await import(specifier)) as Module
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function handle(context: ContextLike): Promise<Handle> {
  const page: PageLike = context.pages()[0] ?? (await context.newPage())
  const consoleErrors: string[] = []
  const networkFailures: string[] = []
  page.on("console", (entry) => {
    const value = entry as unknown as { type: () => string; text: () => string }
    if (value.type() === "error" && consoleErrors.length < MAX_ITEMS) consoleErrors.push(clip(value.text()))
  })
  page.on("requestfailed", (entry) => {
    const request = entry as unknown as {
      method: () => string
      url: () => string
      failure: () => { errorText?: string } | null
    }
    if (networkFailures.length < MAX_ITEMS)
      networkFailures.push(
        `${request.method()} ${redactUrl(request.url())} — ${request.failure()?.errorText ?? "failed"}`,
      )
  })
  return {
    goto: (url) =>
      Effect.tryPromise({
        try: async () => {
          await page.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 })
        },
        catch: (error) => new Error(message(error)),
      }),
    click: (locator) =>
      Effect.tryPromise({ try: () => resolve(page, locator).click(), catch: (error) => new Error(message(error)) }),
    fill: (locator, value) =>
      Effect.tryPromise({
        try: () => resolve(page, locator).fill(value),
        catch: (error) => new Error(message(error)),
      }),
    select: (locator, value) =>
      Effect.tryPromise({
        try: () => resolve(page, locator).selectOption(value),
        catch: (error) => new Error(message(error)),
      }),
    press: (key) =>
      Effect.tryPromise({ try: () => page.keyboard.press(key), catch: (error) => new Error(message(error)) }),
    scroll: (dy) =>
      Effect.tryPromise({
        try: async () => {
          await page.mouse.wheel(0, dy)
        },
        catch: (error) => new Error(message(error)),
      }),
    wait: (input) =>
      Effect.tryPromise({
        try: async () => {
          if (input.locator) await resolve(page, input.locator).waitFor({ timeout: input.timeoutMs })
          else if (input.text) await page.getByText(input.text).waitFor({ timeout: input.timeoutMs })
          else await page.waitForLoadState("domcontentloaded", { timeout: input.timeoutMs })
        },
        catch: (error) => new Error(message(error)),
      }),
    inspect: () =>
      Effect.tryPromise({
        try: async () => {
          const links = await page
            .locator("a[href]")
            .evaluateAll((nodes) => nodes.slice(0, MAX_ITEMS).map((node) => String(node.href ?? "")))
          const fields = await page
            .locator("input,select,textarea")
            .evaluateAll((nodes) =>
              nodes.map((node) => String(node.name ?? "")).filter((name) => name.length > 0).slice(0, MAX_ITEMS),
            )
          return {
            url: redactUrl(page.url()),
            title: clip(await page.title()),
            text: clip(await page.locator("body").innerText()),
            headings: (await page.locator("h1,h2,h3").allInnerTexts()).slice(0, MAX_ITEMS).map(clip),
            links: links.map((link) => redactUrl(link)),
            fields,
          }
        },
        catch: (error) => new Error(message(error)),
      }),
    screenshot: (path) =>
      Effect.tryPromise({
        try: async () => {
          await page.screenshot({ path, fullPage: true })
        },
        catch: (error) => new Error(message(error)),
      }),
    startTrace: () =>
      Effect.tryPromise({
        try: () => context.tracing.start({ screenshots: true, snapshots: true }),
        catch: (error) => new Error(message(error)),
      }),
    stopTrace: (path) =>
      Effect.tryPromise({
        try: () => context.tracing.stop({ path }),
        catch: (error) => new Error(message(error)),
      }),
    console: () => consoleErrors,
    network: () => networkFailures,
    close: () =>
      Effect.tryPromise({
        try: async () => {
          await context.browser()?.close()
        },
        catch: () => undefined,
      }).pipe(Effect.ignore, Effect.asVoid),
  }
}

function resolve(page: PageLike, locator: Playwright.Locator): LocatorLike {
  const options = locator.exact === undefined ? undefined : { exact: locator.exact }
  switch (locator.by) {
    case "role":
      return page.getByRole(locator.value, {
        ...(locator.name === undefined ? {} : { name: locator.name }),
        ...(locator.exact === undefined ? {} : { exact: locator.exact }),
      })
    case "label":
      return page.getByLabel(locator.value, options)
    case "testid":
      return page.getByTestId(locator.value)
    case "text":
      return page.getByText(locator.value, options)
    case "css":
      return page.locator(locator.value)
  }
}

/** Strips credentials, query strings and fragments before a URL reaches a tool result or evidence. */
export function redactUrl(value: string) {
  try {
    const url = new URL(value)
    url.username = ""
    url.password = ""
    url.search = ""
    url.hash = ""
    return url.toString()
  } catch {
    return value
  }
}
