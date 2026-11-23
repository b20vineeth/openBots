export * as BrowserDriver from "./driver.js"

import { Effect } from "effect"
import { createRequire } from "node:module"
import path from "node:path"
import { pathToFileURL } from "node:url"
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

export interface Tab {
  readonly index: number
  readonly url: string
  readonly title: string
  readonly active: boolean
}

/**
 * How one screenshot is framed: the whole page, the viewport, a region of it, or a single element.
 * Exactly one framing wins: an element is captured through its own locator, a region through a clip,
 * and otherwise the page is captured, full-page unless the caller asks for the viewport.
 */
export type ScreenshotInput = {
  readonly path: string
  readonly fullPage?: boolean
  readonly clip?: { readonly x: number; readonly y: number; readonly width: number; readonly height: number }
  readonly locator?: Playwright.Locator
}

/**
 * One live browser the manager owns.
 *
 * The manager never talks to Playwright directly: it dispatches to this handle, which is why the
 * lifecycle, ownership, limits and cleanup rules can be tested without launching a browser.
 */
export interface Handle {
  readonly goto: (url: string) => Effect.Effect<void, Error>
  readonly newTab: (url?: string) => Effect.Effect<void, Error>
  readonly tabs: () => Effect.Effect<readonly Tab[], Error>
  readonly selectTab: (index: number) => Effect.Effect<void, Error>
  readonly closeTab: (index: number) => Effect.Effect<void, Error>
  readonly click: (locator: Playwright.Locator) => Effect.Effect<void, Error>
  readonly fill: (locator: Playwright.Locator, value: string) => Effect.Effect<void, Error>
  readonly type: (locator: Playwright.Locator, value: string) => Effect.Effect<void, Error>
  readonly select: (locator: Playwright.Locator, value: string) => Effect.Effect<void, Error>
  readonly upload: (locator: Playwright.Locator, paths: readonly string[]) => Effect.Effect<void, Error>
  readonly download: (locator: Playwright.Locator, path: string) => Effect.Effect<void, Error>
  readonly press: (key: string) => Effect.Effect<void, Error>
  readonly scroll: (dy: number) => Effect.Effect<void, Error>
  readonly wait: (input: { locator?: Playwright.Locator; text?: string; timeoutMs: number }) => Effect.Effect<void, Error>
  readonly inspect: () => Effect.Effect<Snapshot, Error>
  readonly screenshot: (input: ScreenshotInput) => Effect.Effect<void, Error>
  readonly startTrace: () => Effect.Effect<void, Error>
  readonly stopTrace: (path: string) => Effect.Effect<void, Error>
  readonly console: () => readonly string[]
  readonly network: () => readonly string[]
  readonly alive: () => boolean
  readonly close: () => Effect.Effect<void>
}

export interface Driver {
  readonly available: (engine: Playwright.Engine, root: string) => Effect.Effect<boolean>
  readonly launch: (input: {
    readonly engine: Playwright.Engine
    readonly headless: boolean
    readonly root: string
  }) => Effect.Effect<Handle, Error>
  readonly connect: (endpoint: string, root: string) => Effect.Effect<Handle, Error>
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
  available: (engine, root) =>
    Effect.tryPromise({
      try: async () => (await load(root))[engine] !== undefined,
      catch: () => new Error("Playwright is not installed in this build."),
    }).pipe(Effect.orElseSucceed(() => false)),
  launch: (input) =>
    Effect.tryPromise({
      try: async () => {
        const module = await load(input.root)
        const browser = await module[input.engine].launch({ headless: input.headless })
        return handle(await browser.newContext({ serviceWorkers: "block", acceptDownloads: true }), true)
      },
      catch: (error) => new Error(message(error)),
    }),
  connect: (endpoint, root) =>
    Effect.tryPromise({
      try: async () => {
        const module = await load(root)
        const browser = await module.chromium.connectOverCDP(endpoint)
        return handle(browser.contexts()[0] ?? (await browser.newContext()), false)
      },
      catch: (error) => new Error(message(error)),
    }),
}

interface LocatorLike {
  readonly click: () => Promise<void>
  readonly fill: (value: string) => Promise<void>
  readonly pressSequentially: (value: string) => Promise<void>
  readonly setInputFiles: (paths: string | readonly string[]) => Promise<void>
  readonly screenshot: (options: { path: string }) => Promise<unknown>
  readonly selectOption: (value: string) => Promise<unknown>
  readonly waitFor: (options?: { timeout?: number }) => Promise<void>
  readonly innerText: () => Promise<string>
  readonly allInnerTexts: () => Promise<string[]>
  readonly evaluateAll: <R>(
    fn: (nodes: readonly { href?: string; name?: string }[], limit: number) => R,
    limit: number,
  ) => Promise<R>
}

interface DownloadLike {
  readonly saveAs: (path: string) => Promise<void>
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
  readonly screenshot: (options: {
    path: string
    fullPage?: boolean
    clip?: { x: number; y: number; width: number; height: number }
  }) => Promise<unknown>
  readonly waitForLoadState: (state: string, options?: { timeout?: number }) => Promise<void>
  readonly waitForEvent: (event: "download") => Promise<DownloadLike>
  readonly isClosed: () => boolean
  readonly close: () => Promise<void>
  readonly on: (event: string, handler: (value: unknown) => void) => void
}

interface ContextLike {
  readonly newPage: () => Promise<PageLike>
  readonly pages: () => readonly PageLike[]
  readonly tracing: {
    readonly start: (options: { screenshots: boolean; snapshots: boolean }) => Promise<void>
    readonly stop: (options: { path: string }) => Promise<void>
  }
  readonly browser: () => BrowserLike | null
  readonly on: (event: string, handler: (value: unknown) => void) => void
}

interface BrowserLike {
  readonly newContext: (options?: { serviceWorkers?: string; acceptDownloads?: boolean }) => Promise<ContextLike>
  readonly contexts: () => readonly ContextLike[]
  readonly close: () => Promise<void>
  readonly on: (event: string, handler: (value: unknown) => void) => void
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
async function load(root: string): Promise<Module> {
  // Resolve the project's own Playwright, exactly as the test runner does. Anchoring this to the
  // core package makes interactive browser tools unavailable in a build that does not ship a
  // browser runtime, even when the authorized project installed one.
  const required = createRequire(path.join(root, "__openbots_playwright__.cjs"))
  const specifier = required.resolve("@playwright/test")
  return (await import(pathToFileURL(specifier).href)) as Module
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

async function handle(context: ContextLike, ownsBrowser: boolean): Promise<Handle> {
  let page: PageLike = context.pages()[0] ?? (await context.newPage())
  let closed = false
  const watched = new WeakSet<PageLike>()
  const consoleErrors: string[] = []
  const networkFailures: string[] = []

  const watch = (target: PageLike) => {
    if (watched.has(target)) return
    watched.add(target)
    target.on("console", (entry) => {
      const value = entry as { type: () => string; text: () => string }
      if (value.type() === "error" && consoleErrors.length < MAX_ITEMS) consoleErrors.push(clip(value.text()))
    })
    target.on("requestfailed", (entry) => {
      const request = entry as {
        method: () => string
        url: () => string
        failure: () => { errorText?: string } | null
      }
      if (networkFailures.length < MAX_ITEMS)
        networkFailures.push(
          `${request.method()} ${redactUrl(request.url())} — ${request.failure()?.errorText ?? "failed"}`,
        )
    })
  }

  watch(page)
  context.on("page", (value) => {
    const next = value as PageLike
    watch(next)
    if (closed) return
    if (page.isClosed()) page = next
  })
  context.on("close", () => {
    closed = true
  })
  context.browser()?.on("disconnected", () => {
    closed = true
  })

  const current = () => {
    if (closed || page.isClosed()) throw new Error("The browser session has closed or crashed.")
    return page
  }

  const readTabs = async (): Promise<readonly Tab[]> =>
    Promise.all(
      context.pages().map(async (target, index) => ({
        index,
        url: redactUrl(target.url()),
        title: clip(await target.title().catch(() => "")),
        active: target === page,
      })),
    )

  return {
    goto: (url) =>
      Effect.tryPromise({
        try: async () => {
          await current().goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 })
        },
        catch: (error) => new Error(message(error)),
      }),
    newTab: (url) =>
      Effect.tryPromise({
        try: async () => {
          const next = await context.newPage()
          watch(next)
          page = next
          if (url !== undefined) await next.goto(url, { waitUntil: "domcontentloaded", timeout: 30_000 })
        },
        catch: (error) => new Error(message(error)),
      }),
    tabs: () =>
      Effect.tryPromise({
        try: readTabs,
        catch: (error) => new Error(message(error)),
      }),
    selectTab: (index) =>
      Effect.tryPromise({
        try: async () => {
          const target = context.pages()[index]
          if (target === undefined) throw new Error(`There is no browser tab at index ${index}.`)
          page = target
        },
        catch: (error) => new Error(message(error)),
      }),
    closeTab: (index) =>
      Effect.tryPromise({
        try: async () => {
          const pages = context.pages()
          if (pages.length <= 1) throw new Error("The last browser tab cannot be closed; close the session instead.")
          const target = pages[index]
          if (target === undefined) throw new Error(`There is no browser tab at index ${index}.`)
          await target.close()
          if (target === page) page = context.pages()[0] ?? target
        },
        catch: (error) => new Error(message(error)),
      }),
    click: (locator) =>
      Effect.tryPromise({ try: () => resolve(current(), locator).click(), catch: (error) => new Error(message(error)) }),
    fill: (locator, value) =>
      Effect.tryPromise({
        try: () => resolve(current(), locator).fill(value),
        catch: (error) => new Error(message(error)),
      }),
    type: (locator, value) =>
      Effect.tryPromise({
        try: () => resolve(current(), locator).pressSequentially(value),
        catch: (error) => new Error(message(error)),
      }),
    select: (locator, value) =>
      Effect.tryPromise({
        try: () => resolve(current(), locator).selectOption(value),
        catch: (error) => new Error(message(error)),
      }),
    upload: (locator, paths) =>
      Effect.tryPromise({
        try: () => resolve(current(), locator).setInputFiles(paths),
        catch: (error) => new Error(message(error)),
      }),
    download: (locator, path) =>
      Effect.tryPromise({
        try: async () => {
          const [download] = await Promise.all([current().waitForEvent("download"), resolve(current(), locator).click()])
          await download.saveAs(path)
        },
        catch: (error) => new Error(message(error)),
      }),
    press: (key) =>
      Effect.tryPromise({ try: () => current().keyboard.press(key), catch: (error) => new Error(message(error)) }),
    scroll: (dy) =>
      Effect.tryPromise({
        try: async () => {
          await current().mouse.wheel(0, dy)
        },
        catch: (error) => new Error(message(error)),
      }),
    wait: (input) =>
      Effect.tryPromise({
        try: async () => {
          if (input.locator) await resolve(current(), input.locator).waitFor({ timeout: input.timeoutMs })
          else if (input.text) await current().getByText(input.text).waitFor({ timeout: input.timeoutMs })
          else await current().waitForLoadState("domcontentloaded", { timeout: input.timeoutMs })
        },
        catch: (error) => new Error(message(error)),
      }),
    inspect: () =>
      Effect.tryPromise({
        try: async () => {
          const target = current()
          const links = await target
            .locator("a[href]")
            .evaluateAll((nodes, limit) => nodes.slice(0, limit).map((node) => String(node.href ?? "")), MAX_ITEMS)
          const fields = await target
            .locator("input,select,textarea")
            .evaluateAll(
              (nodes, limit) =>
                nodes.map((node) => String(node.name ?? "")).filter((name) => name.length > 0).slice(0, limit),
              MAX_ITEMS,
            )
          return {
            url: redactUrl(target.url()),
            title: clip(await target.title()),
            text: clip(await target.locator("body").innerText()),
            headings: (await target.locator("h1,h2,h3").allInnerTexts()).slice(0, MAX_ITEMS).map(clip),
            links: links.map((link) => redactUrl(link)),
            fields,
          }
        },
        catch: (error) => new Error(message(error)),
      }),
    screenshot: (input) =>
      Effect.tryPromise({
        try: async () => {
          if (input.locator !== undefined) {
            await resolve(current(), input.locator).screenshot({ path: input.path })
            return
          }
          if (input.clip !== undefined) {
            await current().screenshot({ path: input.path, clip: input.clip })
            return
          }
          await current().screenshot({ path: input.path, fullPage: input.fullPage ?? true })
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
    alive: () => !closed && !page.isClosed(),
    close: () =>
      Effect.tryPromise({
        try: async () => {
          if (!ownsBrowser) {
            closed = true
            return
          }
          await context.browser()?.close()
          closed = true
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
