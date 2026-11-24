import { NodeHttpClient } from "@effect/platform-node"
import { Browser } from "@openbots/plugin-browser/rpc"
import { OpenCode } from "@openbots/client/effect"
import { Desktop } from "@openbots/schema/desktop"
import { SessionID } from "@openbots/schema/session-id"
import electron, { type BrowserWindow } from "electron"
import { Deferred, Effect, ManagedRuntime, Queue, Schedule, Schema, Stream } from "effect"
import { HttpClient, HttpClientRequest } from "effect/http"
import type { Embeds, Persisted, ServerEndpoints, Storage, Windows } from "../sdk/main"
import { createBrowserPage, type BrowserPage, type Shared } from "./chromium"
import { browserFailure } from "./errors"
import { createBrowserPopups, type BrowserPopups } from "./popup"
import { createBrowserNetwork, type BrowserNetwork } from "./network"
import { resolveEmbed } from "./pane-embed"
import { destinationOrigin, fileURLWithin, refusal } from "./policy"
import { createRefs } from "./refs"
import type { PaneEvent } from "./ipc"
import { createBrowserRestoreStore } from "./restore"
import { createBrowserZoomStore } from "./zoom-store"
import type { ZoomAction } from "./zoom"
import { browserPartition } from "./auth"

/**
 * The most tabs one chat's browser keeps alive at once.
 *
 * Each tab is a live Chromium view with its own renderer and session, so an agent or a page that keeps
 * opening windows can otherwise grow the app without limit; twelve stays well inside the app's 4 GB
 * floor for the tabs a person actually uses, and a tab that is closed frees its view immediately.
 * Restored tabs count against the same budget.
 */
const MAX_TABS = 12

/**
 * Hosts whose authentication pages are allowed to open as a native window. Google and Microsoft
 * sign-in can refuse an embedded document or depend on opener window features, and OpenBots keeps
 * that behavior instead of silently breaking an existing sign-in flow.
 */
const AUTHENTICATION_HOST = /^https:\/\/(?:accounts\.google\.com|login\.microsoftonline\.com|login\.live\.com|appleid\.apple\.com)\//i

type Target = {
  readonly server: string
  readonly session: string
  readonly authentication: { readonly persistent: boolean; readonly profile: string }
  readonly restore?: Browser.State
}

type Entry = {
  binding: string
  window: number
  sessionID: string
  /** Hands control of one of this session's pages, or of the session itself, through the server's controller. */
  control?: (state: Browser.OwnershipState, tabID?: Browser.TabID) => Promise<Browser.ControlState>
  win: BrowserWindow
  abort: AbortController
  registered: ReturnType<typeof Promise.withResolvers<void>>
  requests: Map<string, { abort: AbortController; tabID?: Browser.TabID }>
  report?: (event: PaneEvent) => void
  cleanup?: () => void
  pages: Map<Browser.TabID, BrowserPage>
  /**
   * Native windows reserved for authentication that Chromium requires to stay a separate window.
   * Ordinary popups are managed tabs in `pages`/`tabs` instead.
   */
  popups?: BrowserPopups
  /** WebContents adopted from a window.open request, so the same target is never adopted twice. */
  adopted?: Set<number>
  tabs: Map<Browser.TabID, Browser.Tab>
  focusedTabID: Browser.TabID | null
  partition: string
  authentication: Target["authentication"]
  lastState?: string
  network?: BrowserNetwork
  storageKey: string
  /**
   * Workspace directories whose files may load as file:// documents. Set only for the desktop's
   * own sidecar: a forwarded or explicit loopback server does not share this machine's disk.
   */
  fileRoots: string[]
}

export type Pane = ReturnType<typeof createBrowserPane>

export function createBrowserPane(input: {
  readonly windows: Windows
  readonly serverEndpoints: ServerEndpoints
  readonly storage: Storage
  /** The declared store of reserved element refs. */
  readonly refs: Persisted<number, number>
  readonly embeds: Embeds
  readonly emit: (window: number, value: { readonly binding: string; readonly event: PaneEvent }) => void
}) {
  const entries = new Map<string, Entry>()
  const restore = createBrowserRestoreStore(input.storage)
  const zooms = createBrowserZoomStore(input.storage)
  const shared: Shared = { ref: createRefs(input.refs) }
  // Page disposals in flight. Finishing a trace or CPU profile can hold a page open, and the pane's own disposal waits
  // for them so a replacement never starts beside old pages still recording.
  const releasing = new Set<Promise<void>>()
  // Keep long-lived RPC requests off Chromium's shared HTTP connection pool.
  const runtime = ManagedRuntime.make(NodeHttpClient.layerNodeHttp)
  let disposed = false

  return {
    async register(window: number, binding: string, target: Target) {
      const server = input.serverEndpoints.get(target.server)

      if (disposed || !server || !destinationOrigin(server.url)) throw new Error("browser.pane.registration.invalid")

      if (server.username && !server.password) throw new Error("browser.pane.endpoint.invalid")
      const win = input.windows.get(window)

      if (!win || entries.has(binding)) throw new Error("browser.pane.owner.invalid")

      if (win.isDestroyed() || win.webContents.isDestroyed()) throw new Error("browser.pane.owner.unavailable")
      const sessionID = SessionID.make(target.session)
      const storageKey = `${target.server}\n${sessionID}`
      const saved = restore.load(storageKey)

      const previous = target.restore ?? {
        tabs: saved.tabs.map((tab) => ({
          ...tab,
          title: "",
          generation: 0,
        })),
        focusedTabID: saved.focusedTabID,
      }

      // A restored session keeps the tabs it had, under the same budget as live ones.
      const restored = previous.tabs.slice(0, MAX_TABS)
      const focusedTabID = restored.some((tab) => tab.id === previous.focusedTabID)
        ? previous.focusedTabID
        : (restored[0]?.id ?? null)

      const entry: Entry = {
        binding,
        window,
        sessionID,
        win,
        abort: new AbortController(),
        registered: Promise.withResolvers(),
        requests: new Map(),
        pages: new Map(),
        tabs: new Map(
          restored.map((tab) => [
            tab.id,
            {
              ...tab,
              loading: false,
              canGoBack: false,
              canGoForward: false,
              generation: tab.generation + 1,
            },
          ]),
        ),
        focusedTabID,
        partition: browserPartition(target.authentication),
        authentication: target.authentication,
        storageKey,
        fileRoots: [],
      }

      // Popups belong to the pane, not to the tab inventory: closing the pane closes them, and closing
      // a tab closes the popups it opened.
      entry.adopted = new Set()
      entry.popups = createBrowserPopups({
        partition: entry.partition,
        network: () => entry.network ?? null,
        fileRoots: () => entry.fileRoots,
        shared,
        focusParent: () => {
          if (!entry.win.isDestroyed()) entry.win.webContents.focus()
        },
      })
      // Navigation guards cover documents; subresources (img, script, fetch) also must not read
      // file: URLs outside the roots. One listener per partition covers every page in this attachment.
      electron.session
        .fromPartition(entry.partition)
        .webRequest.onBeforeRequest({ urls: ["file://*/*"] }, (details, callback) =>
          callback({ cancel: !fileURLWithin(details.url, entry.fileRoots) }),
        )
      // "unsupported" means the server has no browser plugin; the renderer stops retrying.
      let reason: "browser.pane.unsupported" | "browser.pane.replaced" | "browser.pane.suspended" | undefined
      let attached = false
      const stop = () => close(entry, reason)

      const navigate = (event: Electron.Event<{ isMainFrame: boolean; isSameDocument: boolean }>) => {
        if (event.isMainFrame && !event.isSameDocument) stop()
      }

      win.webContents.once("destroyed", stop)
      win.webContents.on("did-start-navigation", navigate)
      entry.cleanup = () => {
        if (win.isDestroyed()) return
        win.webContents.off("destroyed", stop)
        win.webContents.off("did-start-navigation", navigate)
      }

      entries.set(binding, entry)
      void runtime
        .runPromise(
          Effect.gen(function* () {
            const http = yield* HttpClient.HttpClient

            // The renderer never holds the managed sidecar's password; Node requests bypass
            // the webRequest header injection, so the host resolves the credential here in main.
            const client = yield* OpenCode.make({ baseUrl: server.url }).pipe(
              Effect.provideService(
                HttpClient.HttpClient,
                Object.keys(server.headers).length
                  ? HttpClient.mapRequest(http, HttpClientRequest.setHeaders(server.headers))
                  : http,
              ),
            )

            const session = yield* client.session.get({ sessionID })

            // The agent can already read this workspace, so showing its files adds no access.
            if (server.local) entry.fileRoots = [session.location.directory]

            const options = {
              location: { directory: session.location.directory, workspace: session.location.workspaceID },
            }

            const attachment = { sessionID, connectionID: crypto.randomUUID() }
            const rpc = client.rpc(Browser.Definition)
            // The application-capture bridge is attached with the pane: it is the only process that
            // owns this window, and a capture request can only ever reach a window this attachment
            // already authorized. Without it a tool would be offered with no desktop to answer.
            const desktopAttachment = { sessionID, connectionID: crypto.randomUUID() }
            const desktopRpc = client.rpc(Desktop.Definition)

            const captureWindow = (requestID: string) =>
              desktopRpc.request({ ...desktopAttachment, requestID }, options).pipe(
                Effect.flatMap((capture) => Effect.promise(() => captureApplication(entry.win, capture))),
                Effect.flatMap((outcome) =>
                  desktopRpc.result(
                    {
                      ...desktopAttachment,
                      requestID,
                      outcome: Schema.encodeSync(Desktop.Outcome)(outcome),
                    },
                    options,
                  ),
                ),
                Effect.catchCause((cause) => Effect.logWarning("Desktop capture failed", cause)),
              )

            yield* Effect.forkScoped(
              desktopRpc.attach({ ...desktopAttachment, version: 1 }, options).pipe(
                Effect.catchCause((cause) => Effect.logWarning("Desktop capture attachment failed", cause)),
              ),
            )
            entry.control = (state, tabID) =>
              runtime.runPromise(rpc.ownership({ ...attachment, state, ...(tabID ? { tabID } : {}) }))
            entry.network = yield* createBrowserNetwork({
              rpc,
              attachment,
              location: options.location,
              partition: entry.partition,
              localServer: server.local,
            })
            const connected = yield* Deferred.make<void>()
            const outbound = yield* Queue.unbounded<Effect.Effect<void>>()

            // A send that fails because the server already replaced or closed this attachment must
            // not decide the close reason; only the attach call's outcome does.
            const send = (effect: Effect.Effect<unknown, unknown>) =>
              Queue.offerUnsafe(
                outbound,
                effect.pipe(Effect.catchCause((cause) => Effect.logWarning("Browser send failed", cause))),
              )

            const reply = (requestID: string, outcome: Browser.Outcome) =>
              send(
                rpc.result({ ...attachment, requestID, outcome: Schema.encodeSync(Browser.Outcome)(outcome) }, options),
              )

            // Report state before publishing it locally or completing a command. The server's copy of
            // the inventory resolves every tab ID, so a state is retried until it arrives or the
            // attachment ends; the results queued behind it then never name a tab the server lacks.
            // "unavailable" means the server already dropped this attachment, which attach reports.
            entry.report = (event) => {
              const local = Effect.sync(() => publish(entry, event))

              if (event.type !== "state") return send(local)
              send(
                rpc.state({ ...attachment, state: event.state ?? { tabs: [], focusedTabID: null } }, options).pipe(
                  Effect.retry({
                    while: (error) => !("type" in error && error.type === "unavailable"),
                    schedule: Schedule.min([Schedule.exponential("250 millis"), Schedule.spaced("10 seconds")]),
                  }),
                  Effect.ensuring(local),
                ),
              )
            }

            const receive = client.event.subscribe().pipe(
              Stream.runForEach((event) =>
                Effect.gen(function* () {
                  if (event.type === "server.connected") {
                    yield* Deferred.succeed(connected, undefined)

                    return
                  }

                  if (
                    event.type === "rpc.experimental.desktop.control" &&
                    event.data.connectionID === desktopAttachment.connectionID
                  ) {
                    const message = yield* Schema.decodeUnknownEffect(Desktop.Control)(event.data).pipe(
                      Effect.catchCause(() => Effect.succeed({ type: "attached" as const, connectionID: desktopAttachment.connectionID })),
                    )

                    if (message.type === "request")
                      yield* captureWindow(message.requestID).pipe(Effect.forkScoped)

                    return
                  }

                  if (
                    event.type !== "rpc.experimental.browser.control" ||
                    event.data.connectionID !== attachment.connectionID
                  )
                    return

                  const message = yield* Schema.decodeUnknownEffect(Browser.Control)(event.data).pipe(
                    Effect.tapError(() =>
                      Effect.sync(() => {
                        reason = "browser.pane.unsupported"
                      }),
                    ),
                  )

                  if (message.type === "attached") {
                    attached = true

                    return entry.registered.resolve()
                  }

                  if (message.type === "cancel") return entry.requests.get(message.requestID)?.abort.abort()
                  const abort = new AbortController()
                  entry.requests.set(message.requestID, { abort })
                  yield* rpc.command({ ...attachment, requestID: message.requestID }, options).pipe(
                    Effect.flatMap((command) =>
                      Effect.promise(async () => {
                        entry.requests.set(
                          message.requestID,
                          "tabID" in command.action ? { abort, tabID: command.action.tabID } : { abort },
                        )
                        reply(
                          message.requestID,
                          await execute(entry, command, abort.signal).then(
                            (result) => ({ type: "success" as const, result }),
                            (cause: unknown) => browserFailure(command.action, cause, entry.network?.route),
                          ),
                        )
                      }),
                    ),
                    Effect.ensuring(Effect.sync(() => entry.requests.delete(message.requestID))),
                    // An operation this desktop cannot decode comes from a newer plugin; answer it so
                    // the agent does not wait out the server's timeout.
                    Effect.tapError((error) =>
                      Effect.sync(() => {
                        if (!Schema.isSchemaError(error)) return
                        reply(message.requestID, {
                          type: "failure",
                          code: "unsupported",
                          message:
                            "This desktop app does not support the requested browser operation. Ask the user to update the desktop app, or use another operation.",
                        })
                      }),
                    ),
                    // A request that vanished (cancelled before retrieval) fails only that request.
                    // Transport loss surfaces through the event stream and attach call instead.
                    Effect.catchCause((cause) =>
                      abort.signal.aborted ? Effect.void : Effect.logWarning("Browser command failed", cause),
                    ),
                    Effect.forkScoped,
                  )
                }),
              ),
            )

            yield* Effect.raceAllFirst([
              receive,
              Stream.fromQueue(outbound).pipe(Stream.runForEach((send) => send)),
              Deferred.await(connected).pipe(
                Effect.andThen(rpc.attach({ ...attachment, version: 4 }, options)),
                Effect.tap((result) =>
                  Effect.sync(() => {
                    if (result === "replaced") reason = "browser.pane.replaced"
                  }),
                ),
              ),
            ])
          }).pipe(
            Effect.scoped,
            Effect.tapError((error) =>
              Effect.sync(() => {
                const type = error instanceof Object && "type" in error ? error.type : undefined

                if (type === "rpc.unavailable" && attached) {
                  reason = "browser.pane.suspended"

                  return
                }

                if (type === "rpc.unavailable" || type === "rpc.method_not_found" || type === "rpc.invalid_input")
                  reason = "browser.pane.unsupported"
              }),
            ),
            Effect.ensuring(Effect.sync(stop)),
          ),
          { signal: entry.abort.signal },
        )
        .catch(stop)
      const timeout = setTimeout(stop, 15_000)
      await entry.registered.promise.finally(() => clearTimeout(timeout))

      if (entries.get(binding) !== entry) throw new Error("browser.pane.registration.closed")
      publishState(entry)
    },
    load(window: number, binding: string, tabID: Browser.TabID) {
      load(owned(window, binding), tabID)
    },
    async inspect(window: number, binding: string, tabID: Browser.TabID, enabled: boolean) {
      await owned(window, binding).pages.get(tabID)?.inspect(enabled)
    },
    async highlight(window: number, binding: string, tabID: Browser.TabID, ref?: Browser.Ref) {
      await owned(window, binding).pages.get(tabID)?.highlight(ref)
    },
    zoom(window: number, binding: string, tabID: Browser.TabID, direction: "in" | "out" | "reset") {
      owned(window, binding).pages.get(tabID)?.zoom(direction)
    },
    /**
     * Zooms one of a session's pages for the chat card, or hands it back to the automatic fit.
     *
     * Addressed by session like `history`, because a chat card holds no binding of its own. The pane's
     * own tab inventory authorizes the target, so a card can move only a page it may show.
     */
    async zoomTab(window: number, input: { session: string; tabID?: Browser.TabID; action: ZoomAction }) {
      const page = resolveEmbed(entries.values(), window, input.session, input.tabID)
      const entry = Array.from(entries.values()).find(
        (candidate) => candidate.window === window && candidate.sessionID === input.session,
      )
      // The lookup authorized the tab, so the decoded ID names a page this session owns.
      const tabID = Schema.decodeUnknownSync(Browser.TabID)(page.tabID)
      const target = entry?.pages.get(tabID)

      if (!target) throw new Error("browser.pane.unavailable")

      const zoom = input.action === "auto" ? await target.autofit() : target.zoom(input.action)

      return { tabID, zoom, auto: target.automatic() }
    },
    async site(window: number, binding: string, tabID: Browser.TabID) {
      return (await owned(window, binding).pages.get(tabID)?.site()) ?? { cookies: 0 }
    },
    async clearSite(window: number, binding: string, tabID: Browser.TabID) {
      await owned(window, binding).pages.get(tabID)?.clearSite()
    },
    async command(window: number, binding: string, command: Browser.Action) {
      const entry = owned(window, binding)
      const url = command.type === "navigate" || command.type === "tabs.open" ? command.url : undefined
      // The window explains a refused address by its code; the agent's commands get main's own message instead.
      const reason = url === undefined ? undefined : refusal(url, { fileRoots: entry.fileRoots })

      if (reason) throw new Error(reason)
      await execute(entry, { action: command, files: [] }, new AbortController().signal)
    },
    embed(window: number, session: string, tabID?: Browser.TabID, loadPage = false) {
      return resolveEmbed(
        entries.values(),
        window,
        session,
        tabID,
        // A chat card shows the tab its conversation names, including one restored after a restart that
        // the browser panel has never opened, so asking about it is what creates its page.
        loadPage ? (entry, id) => load(entry, Schema.decodeUnknownSync(Browser.TabID)(id)) : undefined,
      )
    },
    /**
     * Moves through one of a session's pages, or reloads it, on the user's behalf.
     *
     * The session's own tab inventory authorizes the target exactly as an embed lookup does, so a
     * card can drive only a page it is allowed to show. The page keeps its state: this is the same
     * back/forward/reload path the agent's tools take, without the agent's ownership check, because
     * the user is the one asking.
     */
    async history(
      window: number,
      input: { session: string; tabID?: Browser.TabID; action: "back" | "forward" | "reload" },
    ) {
      const page = resolveEmbed(entries.values(), window, input.session, input.tabID)

      const entry = Array.from(entries.values()).find(
        (candidate) => candidate.window === window && candidate.sessionID === input.session,
      )
      // The pane's own inventory authorized the tab, so the decoded ID names a page this session owns.
      const tabID = Schema.decodeUnknownSync(Browser.TabID)(page.tabID)

      const target = entry?.pages.get(tabID)

      if (!target) throw new Error("browser.pane.unavailable")

      await target.execute(
        { action: { type: input.action, tabID }, files: [] },
        new AbortController().signal,
      )
      const tab = target.state()

      return { tabID, url: tab.url, canGoBack: tab.canGoBack, canGoForward: tab.canGoForward }
    },
    async ownership(window: number, session: string, state: Browser.OwnershipState, tabID?: Browser.TabID) {
      const entry = Array.from(entries.values()).find(
        (entry) => entry.window === window && entry.sessionID === session,
      )

      if (!entry?.control) throw new Error("browser.pane.unavailable")
      // The server authorizes the tab against this attachment's own inventory; this only rejects a tab
      // this window never showed.
      if (tabID && !entry.tabs.has(tabID)) throw new Error("browser.pane.tab.invalid")

      return entry.control(state, tabID)
    },
    async close(window: number, binding: string, preserveAuthentication: boolean) {
      const entry = owned(window, binding)
      restore.remove(entry.storageKey)
      close(entry, undefined, preserveAuthentication)
    },
    async clearAuthentication(window: number, binding: string) {
      const entry = owned(window, binding)

      entry.popups?.closeAll()
      await Promise.all(Array.from(entry.pages.values(), (page) => release(page).catch(() => undefined)))
      entry.pages.clear()
      await electron.session.fromPartition(entry.partition).clearStorageData()
    },
    /**
     * The extension is going away (reload, disable, or quit). Windows keep each pane's tabs as a
     * suspended attachment, like an idle server eviction, and register again once the pane is back.
     */
    async dispose() {
      disposed = true
      entries.forEach((entry) => close(entry, "browser.pane.suspended"))
      await Promise.all(releasing)
      await runtime.dispose()
    },
  }

  function owned(window: number, binding: string) {
    const entry = entries.get(binding)

    if (!entry || entry.window !== window) throw new Error("browser.pane.unavailable")

    return entry
  }

  function publish(entry: Entry, event: PaneEvent) {
    if (!entries.has(entry.binding) || entry.win.isDestroyed() || entry.win.webContents.isDestroyed()) return
    input.emit(entry.window, { binding: entry.binding, event })
  }

  function close(
    entry: Entry,
    reason = "browser.pane.registration.closed",
    preserveAuthentication = true,
  ) {
    if (entries.get(entry.binding) !== entry) return
    entry.report = undefined
    entry.requests.forEach((request) => request.abort.abort())
    entry.requests.clear()
    const suspended = reason === "browser.pane.suspended"

    if (suspended) publishState(entry, reason)
    entry.popups?.dispose()
    entry.popups = undefined
    const pages = Array.from(entry.pages.values(), (page) => release(page).catch(() => undefined))
    entry.pages.clear()
    entry.tabs.clear()
    entry.focusedTabID = null

    if (!suspended) publishState(entry, reason)
    entries.delete(entry.binding)
    entry.registered.reject(new Error("browser.pane.registration.closed"))
    entry.cleanup?.()
    entry.abort.abort()

    if (!preserveAuthentication || entry.authentication.persistent) {
      const cleanup = Promise.all(pages).then(() => {
        const partition = electron.session.fromPartition(entry.partition)

        if (entry.authentication.persistent) return partition.flushStorageData()
        return partition.clearStorageData()
      })
      releasing.add(cleanup)
      void cleanup.finally(() => releasing.delete(cleanup))
    }
  }

  async function closePage(entry: Entry, tabID: Browser.TabID, error?: string) {
    const page = entry.pages.get(tabID)

    if (!entry.tabs.has(tabID))
      throw new Error(
        "This tab is no longer available. Call browser.tabs.list({}) and use an existing tabID from this session.",
      )
    const focused = entry.focusedTabID === tabID
    entry.requests.forEach((request) => {
      if (request.tabID === tabID) request.abort.abort()
    })
    entry.pages.delete(tabID)
    entry.tabs.delete(tabID)
    entry.popups?.closeOwnedBy(tabID)

    if (focused) entry.focusedTabID = entry.tabs.keys().next().value ?? null

    if (page) await release(page)
    publishState(entry, error)
  }

  function release(page: BrowserPage) {
    const done = page.dispose()
    const settled = done.catch(() => undefined)
    releasing.add(settled)
    void settled.finally(() => releasing.delete(settled))

    return done
  }

  function publishState(entry: Entry, error?: string) {
    const current = { type: "state" as const, state: inventory(entry) }
    const event = error === undefined ? current : { ...current, error }

    // Teardown publishes an empty inventory to the renderer, but the saved URLs survive app exit.
    if (entry.report)
      restore.save(entry.storageKey, {
        tabs: event.state.tabs.map((tab) => ({
          id: tab.id,
          // A restored page can publish before Chromium assigns its URL.
          url: tab.url || entry.tabs.get(tab.id)?.url || "about:blank",
        })),
        focusedTabID: entry.focusedTabID,
      })
    const next = JSON.stringify(event)

    if (entry.lastState === next) return
    entry.lastState = next
    report(entry, event)
  }

  function report(entry: Entry, event: PaneEvent) {
    if (entry.report) return entry.report(event)
    publish(entry, event)
  }

  function inventory(entry: Entry): Browser.State {
    return {
      tabs: Array.from(entry.tabs, ([id, tab]) => entry.pages.get(id)?.state() ?? tab),
      focusedTabID: entry.focusedTabID,
    }
  }

  function load(entry: Entry, tabID: Browser.TabID) {
    const page = entry.pages.get(tabID)

    if (page) return page
    const tab = entry.tabs.get(tabID)

    return tab ? create(entry, true, tab) : undefined
  }

  function create(
    entry: Entry,
    initialize = true,
    restore?: Browser.Tab,
    adopted?: Electron.WebContentsView,
  ) {
    if (!entry.network) throw new Error("Browser network is not ready; no tab was opened.")
    const id = restore?.id ?? Browser.TabID.make(`tab_${crypto.randomUUID()}`)

    const fail = () => {
      if (entry.pages.has(id)) void closePage(entry, id, "page_crashed").catch(() => undefined)
    }

    const page = createBrowserPage(entry.win, {
      id,
      partition: entry.partition,
      network: entry.network,
      initialize,
      restore,
      ...(adopted === undefined ? {} : { view: adopted }),
      fileRoots: () => entry.fileRoots,
      shared,
      embeds: input.embeds,
      fail,
      // A page that keeps calling window.open cannot grow past the same budget the agent has.
      allowWindow: () => entry.tabs.size < MAX_TABS,
      publish: (error) => {
        if (entry.pages.has(id)) publishState(entry, error)
      },
      inspect: (event) => {
        if (entry.pages.has(id)) report(entry, { type: "inspect", tabID: id, ...event })
      },
      // Icons and zoom are local to this desktop, but wait behind the states reported before them, so the window files
      // a new page's icon under that page's URL.
      detail: (value) => {
        if (entry.pages.has(id)) report(entry, { type: "page", tabID: id, ...value })
      },
      zoomed: () => entry.pages.forEach((page) => page.detail()),
      manualZoom: {
        get: (site) => zooms.get(entry.partition, site),
        set: (site, zoom) => zooms.set(entry.partition, site, zoom),
        remove: (site) => zooms.remove(entry.partition, site),
      },
      address: () => {
        if (!entry.pages.has(id) || entry.win.isDestroyed()) return
        // The page held keyboard focus; the app's address field needs it back.
        entry.win.webContents.focus()
        publish(entry, { type: "address", tabID: id })
      },
      popup: (popupOptions, background, request) => {
        const target = (
          popupOptions as Electron.BrowserWindowConstructorOptions & { webContents?: Electron.WebContents }
        ).webContents

        // Only hosts whose sign-in refuses an embedded document keep a native window. Everything
        // else - a foreground window.open, target=_blank, a nested popup - becomes a tab of this
        // pane, so it shares the authorized partition and stays in the tab inventory.
        if (AUTHENTICATION_HOST.test(request.url)) {
          if (!entry.popups) throw new Error("browser.pane.unavailable")

          return entry.popups.open(id, { window: entry.win, contents: page.contents }, popupOptions, background)
        }
        if (!target) throw new Error("This window request cannot open as a managed tab.")
        // Electron hands createWindow the WebContents it already made. That exact target has to be
        // returned, so the page adopts its view instead of creating a second document.
        if (entry.adopted?.has(target.id)) return target
        if (entry.tabs.size >= MAX_TABS)
          throw new Error("This chat's browser already has the maximum number of tabs open.")
        entry.adopted?.add(target.id)
        const tab = create(entry, false, undefined, new electron.WebContentsView({ webContents: target }))
        target.once("destroyed", () => entry.adopted?.delete(target.id))
        if (!background) focus(entry, tab.state().id)

        return tab.contents
      },
    })

    entry.pages.set(id, page)
    entry.tabs.set(id, restore ?? page.state())
    // A page that closes itself (window.close) or crashes leaves the inventory at the same moment its
    // WebContents is gone, so a stale target is never listed or driven by automation.
    page.contents.once("destroyed", () => {
      if (entry.pages.get(id) !== page) return
      void closePage(entry, id).catch(() => undefined)
    })
    // Straight to the window, not through the server report: the embed is local to this desktop.
    publish(entry, { type: "embed", tabID: id, embed: page.embed })
    void page.ready
      .then(() => {
        if (entry.pages.get(id) === page) publishState(entry)
      })
      .catch(fail)

    return page
  }

  /**
   * Answers one application-capture request with the window this pane owns.
   *
   * The window compositor includes this window's native browser views; a bare `webContents` capture
   * would leave their region blank. Only this window's source is returned, so the request cannot reach
   * another application or the desktop.
   */
  async function captureApplication(win: BrowserWindow, capture: Desktop.Capture): Promise<Desktop.Outcome> {
    if (win.isDestroyed() || win.webContents.isDestroyed())
      return {
        type: "failure",
        code: "window.destroyed",
        message: "The application window was closed before it could be captured.",
      }

    if (capture.windowID !== undefined && capture.windowID !== win.id)
      return {
        type: "failure",
        code: "window.invalid",
        message: "That window does not belong to this conversation's desktop attachment.",
      }

    try {
      const image = await captureWindow(win)
      const png = new Uint8Array(image.toPNG())
      const size = pngSize(png)

      if (!size)
        return { type: "failure", code: "capture.invalid", message: "The application window returned no PNG image." }

      return {
        type: "success",
        png,
        width: size.width,
        height: size.height,
        capturedAt: Date.now(),
        presented: win.isVisible() && !win.isMinimized(),
      }
    } catch (error) {
      return {
        type: "failure",
        code: "window.capture_failed",
        message: `The application window could not be captured: ${error instanceof Error ? error.message : String(error)}`,
      }
    }
  }

  /** This window's composited image, including native child views, or its own renderer as a fallback. */
  async function captureWindow(win: BrowserWindow) {
    const [width = 0, height = 0] = win.getContentSize()

    if (width > 0 && height > 0) {
      const sources = await electron.desktopCapturer.getSources({
        types: ["window"],
        thumbnailSize: { width, height },
        fetchWindowIcons: false,
      })
      const source = sources.find((item) => item.id === win.getMediaSourceId())

      if (source?.thumbnail && !source.thumbnail.isEmpty()) return source.thumbnail
    }

    return win.webContents.capturePage(undefined, { stayHidden: true, stayAwake: true })
  }

  async function execute(entry: Entry, command: Browser.Command, signal: AbortSignal) {
    const action = command.action

    if (signal.aborted)
      throw new Error(
        "Browser request was cancelled. Do not repeat a mutating action until you have inspected its outcome.",
      )

    if (action.type === "tabs.list") return { value: inventory(entry), files: [] }

    if (action.type === "preview") {
      // The renderer owns file tabs; it resolves the path against the session's workspace.
      report(entry, { type: "preview", path: action.path })

      return { value: { path: action.path }, files: [] }
    }

    if (action.type === "tabs.open") {
      if (entry.tabs.size >= MAX_TABS)
        throw new Error(
          `This chat's browser already has ${MAX_TABS} tabs open, so no new tab was created. Close one with browser.tabs.close({ tabID }) and open the page in it.`,
        )
      const page = create(entry)

      if (action.focus !== false) focus(entry, page.state().id)
      await page.ready
      await page.execute(
        { action: { type: "navigate", tabID: page.state().id, url: action.url ?? "about:blank" }, files: [] },
        signal,
      )
      publishState(entry)

      return { value: page.state(), files: [] }
    }

    const tab = inventory(entry).tabs.find((tab) => tab.id === action.tabID)

    if (!tab)
      throw new Error(
        "Browser tab is unavailable. Call browser.tabs.list({}) and use an existing tabID from this session; a closed tab is not replaced automatically.",
      )

    if (action.type === "tabs.focus") {
      focus(entry, action.tabID)

      return { value: tab, files: [] }
    }

    if (action.type === "tabs.close") {
      await closePage(entry, action.tabID)

      return { value: inventory(entry), files: [] }
    }

    const page = entry.pages.get(action.tabID) ?? create(entry, true, tab)
    await page.ready
    const result = await page.execute(command, signal)
    publishState(entry)

    return result
  }

  function focus(entry: Entry, tabID: Browser.TabID) {
    entry.focusedTabID = tabID
    publishState(entry)
    report(entry, { type: "focus", tabID })
  }
}

/** Dimensions from a PNG's IHDR chunk, matching the bytes the tool will validate. */
function pngSize(bytes: Uint8Array) {
  const signature = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]

  if (bytes.byteLength < 24 || signature.some((value, index) => bytes[index] !== value)) return
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength)

  return { width: view.getUint32(16), height: view.getUint32(20) }
}
