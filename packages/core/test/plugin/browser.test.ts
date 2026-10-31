import { describe, expect } from "bun:test"
import { Effect, Deferred, Exit, Fiber, Schema, Stream, Cause } from "effect"
import BrowserPlugin from "@openbots/plugin-browser"
import { Browser } from "@openbots/plugin-browser/rpc"
import { Location } from "@openbots/core/location"
import { Plugin } from "@openbots/core/plugin"
import { PluginHost } from "@openbots/core/plugin/host"
import { Rpc } from "@openbots/core/rpc"
import { Session } from "@openbots/core/session"
import { Tool } from "@openbots/core/tool"
import { execute } from "@openbots/core/tool/runtime"
import { CodeModeCatalog } from "@openbots/core/codemode/catalog"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { it } from "../lib/effect"
import { toolIdentity } from "../lib/tool"
import { PluginTestLayer } from "./fixture"

const tabID = Browser.TabID.make(`tab_${crypto.randomUUID()}`)

const page = (input: { url?: string; title?: string } = {}): Browser.Tab =>
  Schema.decodeUnknownSync(Browser.Tab)({
    id: tabID,
    url: input.url ?? "https://example.com/",
    title: input.title ?? "Example Domain",
    loading: false,
    canGoBack: false,
    canGoForward: false,
    generation: 1,
  })

/**
 * The desktop half of the production protocol: attach, answer the `control` commands the plugin
 * publishes, report the tab inventory the server resolves tab IDs against, then reply with a result.
 * This is the sequence the Electron pane runs, without a Chromium view behind it.
 */
const desktop = (sessionID: Session.ID, respond: (command: Browser.Command) => Browser.Result["value"]) =>
  Effect.gen(function* () {
    const rpc = yield* Rpc.Service
    const client = rpc.client(Browser.Definition)
    const attachment = { sessionID, connectionID: crypto.randomUUID() }
    const commands: Browser.Command[] = []
    const attached = yield* Deferred.make<void>()
    const pending = new Set<string>()
    let tabs = new Map<Browser.TabID, Browser.Tab>()

    yield* client.events.subscribe("control").pipe(
      Stream.runForEach((event) => {
        if (event.data.connectionID !== attachment.connectionID) return Effect.void
        if (event.data.type === "attached") return Deferred.succeed(attached, undefined).pipe(Effect.asVoid)
        if (event.data.type !== "command") return Effect.void
        const requestID = event.data.requestID
        return client.command({ ...attachment, requestID }).pipe(
          Effect.flatMap((command) => {
            commands.push(command)
            pending.add(requestID)
            const value = respond(command)
            const tab = value && typeof value === "object" && "id" in value ? (value as Browser.Tab) : undefined
            if (tab) tabs = new Map(tabs).set(tab.id, tab)
            return client
              .state({ ...attachment, state: { tabs: Array.from(tabs.values()), focusedTabID: tab?.id ?? null } })
              .pipe(
                Effect.andThen(
                  client.result({
                    ...attachment,
                    requestID,
                    outcome: { type: "success", result: { value, files: [] } },
                  }),
                ),
                Effect.ensuring(Effect.sync(() => pending.delete(requestID))),
              )
          }),
          // A failed reply is this test's own defect, not a transport condition to swallow.
          Effect.orDie,
        )
      }),
      Effect.forkScoped,
    )
    yield* Effect.forkScoped(client.attach({ ...attachment, version: 4 }))
    yield* Deferred.await(attached)

    return {
      attachment,
      commands,
      types: () => commands.map((command) => command.action.type),
      owner: (state: Browser.OwnershipState) => client.ownership({ ...attachment, state }),
      pending: Effect.sync(() => pending.size),
    }
  })

/**
 * A desktop whose page keeps a click running across a handoff, then reports that it ended. It is the
 * race the takeover has to survive: the user asks for control while the agent's action is still
 * inside Chromium, and the page will not stop on request.
 */
const gatedDesktop = (sessionID: Session.ID) =>
  Effect.gen(function* () {
    const rpc = yield* Rpc.Service
    const client = rpc.client(Browser.Definition)
    const attachment = { sessionID, connectionID: crypto.randomUUID() }
    const attached = yield* Deferred.make<void>()
    const running = yield* Deferred.make<void>()
    const stop = yield* Deferred.make<void>()
    let state: Browser.State = { tabs: [], focusedTabID: null }

    yield* client.events.subscribe("control").pipe(
      Stream.runForEach((event) => {
        if (event.data.connectionID !== attachment.connectionID) return Effect.void
        if (event.data.type === "attached") return Deferred.succeed(attached, undefined).pipe(Effect.asVoid)
        // This page cannot be interrupted, which is the case a handoff has to wait out: the command
        // ends when the test says so, as a slow CDP call would, and only then reports back.
        if (event.data.type === "cancel") return Effect.void

        const requestID = event.data.requestID
        return client.command({ ...attachment, requestID }).pipe(
          Effect.flatMap((command) =>
            command.action.type === "tabs.open"
              ? Effect.gen(function* () {
                  const tab = page()
                  state = { tabs: [tab], focusedTabID: tab.id }
                  yield* client.state({ ...attachment, state })
                  yield* client.result({
                    ...attachment,
                    requestID,
                    outcome: { type: "success", result: { value: tab, files: [] } },
                  })
                })
              : Effect.gen(function* () {
                  yield* Deferred.succeed(running, undefined)
                  yield* Deferred.await(stop)
                  yield* client.result({
                    ...attachment,
                    requestID,
                    outcome: { type: "failure", code: "cancelled", message: "Browser request was cancelled." },
                  })
                }),
          ),
          // Keep receiving while a command runs, as the pane does with one fiber per command.
          Effect.forkScoped,
        )
      }),
      Effect.forkScoped,
    )
    yield* Effect.forkScoped(client.attach({ ...attachment, version: 4 }))
    yield* Deferred.await(attached)

    return { attachment, client, running, stop }
  })

describe("browser plugin", () => {
  // A provider sees one `execute` tool and writes Code Mode against the catalog, so this is the call a
  // DeepSeek-compatible model actually makes. Nothing here is browser-specific on the provider side.
  it.live("runs the browser work a model's Code Mode call names", () =>
    Effect.gen(function* () {
      const plugins = yield* Plugin.Service
      const locations = yield* LocationServiceMap.Service
      const location = yield* Location.Service
      const ref = Location.Ref.make({ directory: location.directory })
      const host = yield* PluginHost.make(plugins).pipe(Effect.provide(locations.get(ref)))
      yield* BrowserPlugin.effect(host).pipe(Effect.provide(locations.get(ref)))
      const sessions = yield* Session.Service
      const session = yield* sessions.create({ location: ref })
      const pane = yield* desktop(session.id, (command) =>
        command.action.type === "snapshot"
          ? { tab: page(), content: 'heading "Example Domain"', truncated: false }
          : page({ url: command.action.type === "navigate" ? command.action.url : undefined }),
      ).pipe(Effect.provide(locations.get(ref)))
      const registry = yield* Tool.Service.pipe(Effect.provide(locations.get(ref)))
      // What the agent runtime hands a model's tool call: the one `execute` definition, and an
      // executor built from the session's current inventory.
      const snapshot = yield* registry.snapshot()
      expect(snapshot.definitions.map((definition) => definition.name)).toEqual(["execute"])
      const ran = yield* snapshot
        .execute({
          sessionID: session.id,
          agent: toolIdentity.agent,
          messageID: toolIdentity.messageID,
          call: {
            type: "tool-call",
            id: `call_${crypto.randomUUID()}`,
            name: "execute",
            input: {
              code: [
                'const page = await tools.browser.tabs.open({ url: "https://example.com" })',
                "const seen = await tools.browser.snapshot({ tabID: page.id })",
                'return `${page.id}|${seen.content}`',
              ].join("\n"),
            },
          },
        })
        .pipe(Effect.exit)

      expect(Exit.isSuccess(ran)).toBe(true)
      if (!Exit.isSuccess(ran)) return
      // The page's own tab and its observed content are what the model reads back.
      expect(ran.value.output.output).toContain(tabID)
      expect(ran.value.output.output).toContain("Example Domain")
      expect(ran.value.metadata?.toolCalls).toEqual([
        { tool: "browser.tabs.open", status: "completed", input: { url: "https://example.com" } },
        { tool: "browser.snapshot", status: "completed", input: { tabID } },
      ])
      expect(pane.types()).toEqual(["tabs.open", "snapshot"])
    }).pipe(Effect.provide(PluginTestLayer)),
  )

  it.live("does not hand control over until the page has stopped", () =>
    Effect.gen(function* () {
      const plugins = yield* Plugin.Service
      const locations = yield* LocationServiceMap.Service
      const location = yield* Location.Service
      const ref = Location.Ref.make({ directory: location.directory })
      const host = yield* PluginHost.make(plugins).pipe(Effect.provide(locations.get(ref)))
      yield* BrowserPlugin.effect(host).pipe(Effect.provide(locations.get(ref)))
      const sessions = yield* Session.Service
      const session = yield* sessions.create({ location: ref })
      const registry = yield* Tool.Service.pipe(Effect.provide(locations.get(ref)))
      const tools = yield* registry.list()
      const run = (name: string, input: Record<string, unknown>) => {
        const tool = tools.find((candidate) => candidate.id === name)
        if (!tool) throw new Error(`missing tool ${name}`)

        return execute(tool, input, {
          sessionID: session.id,
          agent: toolIdentity.agent,
          messageID: toolIdentity.messageID,
          id: Tool.CallID.make(`call_${crypto.randomUUID()}`),
          progress: () => Effect.void,
        }).pipe(Effect.exit)
      }

      const pane = yield* gatedDesktop(session.id).pipe(Effect.provide(locations.get(ref)))
      expect(Exit.isSuccess(yield* run("browser_tabs_open", { url: "https://example.com" }))).toBe(true)

      // The agent's click reaches the page and stays there, as one waiting on Chromium does.
      const click = yield* run("browser_click", { tabID, ref: "e1" }).pipe(Effect.forkScoped)
      yield* Deferred.await(pane.running)

      // The user asks for control while that click is still running.
      const answered = yield* Deferred.make<Browser.ControlState>()
      yield* pane.client
        .ownership({ ...pane.attachment, state: "USER_CONTROL" })
        .pipe(
          Effect.flatMap((control) => Deferred.succeed(answered, control)),
          Effect.forkScoped,
        )

      // New agent work stops at once, but ownership is not announced: the page has not answered yet.
      yield* Effect.sleep("50 millis")
      expect(yield* Deferred.isDone(answered)).toBe(false)
      const during = yield* run("browser_snapshot", { tabID })
      expect(Exit.isFailure(during) && Cause.squash(during.cause)).toMatchObject({
        message: expect.stringContaining("browser.transitioning"),
      })

      // The page reports that the command ended; only now is the user the owner.
      yield* Deferred.succeed(pane.stop, undefined)
      expect(yield* Deferred.await(answered)).toEqual({ ownership: "USER_CONTROL", generation: 2 })
      // The click was cancelled rather than left to land under the user's hand.
      const cancelled = yield* Fiber.join(click)
      expect(Exit.isFailure(cancelled) && Cause.squash(cancelled.cause)).toMatchObject({
        message: expect.stringContaining("browser.user_control"),
      })

      // A renderer cannot hand over a page this session's browser never showed.
      const foreign = yield* pane.client
        .ownership({
          ...pane.attachment,
          state: "USER_CONTROL",
          tabID: Browser.TabID.make(`tab_${crypto.randomUUID()}`),
        })
        .pipe(Effect.exit)
      expect(Exit.isFailure(foreign)).toBe(true)

      // Nor can another chat hand over this one's browser.
      const other = yield* sessions.create({ location: ref })
      const crossChat = yield* pane.client
        .ownership({ sessionID: other.id, connectionID: pane.attachment.connectionID, state: "USER_CONTROL" })
        .pipe(Effect.exit)
      expect(Exit.isFailure(crossChat)).toBe(true)
    }).pipe(Effect.provide(PluginTestLayer)),
  )

  it.live("drives one attached desktop from the agent tool path", () =>
    Effect.gen(function* () {
      const plugins = yield* Plugin.Service
      const locations = yield* LocationServiceMap.Service
      const location = yield* Location.Service
      const ref = Location.Ref.make({ directory: location.directory })
      const host = yield* PluginHost.make(plugins).pipe(Effect.provide(locations.get(ref)))
      yield* BrowserPlugin.effect(host).pipe(Effect.provide(locations.get(ref)))
      const sessions = yield* Session.Service
      const session = yield* sessions.create({ location: ref })
      const registry = yield* Tool.Service.pipe(Effect.provide(locations.get(ref)))
      const snapshot = yield* registry.snapshot()

      // 1. The agent reaches the browser through the Code Mode catalog, one entry per operation.
      const paths = (catalog: typeof snapshot.codeModeCatalog) =>
        catalog === undefined
          ? []
          : CodeModeCatalog.summarize(catalog, { budget: Infinity }).namespaces.flatMap((namespace) =>
              namespace.entries.flatMap((entry) => entry.path ?? []),
            )
      expect(paths(snapshot.codeModeCatalog)).toEqual(
        expect.arrayContaining([
          "browser.tabs.open",
          "browser.navigate",
          "browser.click",
          "browser.scroll",
          "browser.snapshot",
        ]),
      )
      // Code Mode is the only entry: the provider sees `execute`, not one schema per operation.
      expect(snapshot.definitions.map((definition) => definition.name)).toEqual(["execute"])

      // 2. Browser tools are denied to an agent that holds no browser permission.
      expect(
        paths((yield* registry.snapshot([{ action: "browser", resource: "*", effect: "deny" }])).codeModeCatalog),
      ).toEqual([])

      const registryTools = yield* Tool.Service.pipe(Effect.provide(locations.get(ref)))
      const tools = yield* registryTools.list()
      const tool = (name: string) => {
        const found = tools.find((candidate) => candidate.id === name)
        if (!found) throw new Error(`missing tool ${name}`)
        return found
      }
      const run = (name: string, input: Record<string, unknown>) =>
        execute(tool(name), input, {
          sessionID: session.id,
          agent: toolIdentity.agent,
          messageID: toolIdentity.messageID,
          id: Tool.CallID.make(`call_${crypto.randomUUID()}`),
          progress: () => Effect.void,
        }).pipe(Effect.exit)

      const pane = yield* desktop(session.id, (command) =>
        command.action.type === "snapshot"
          ? { tab: page(), content: 'heading "Example Domain"', truncated: false }
          : command.action.type === "navigate"
            ? page({ url: command.action.url })
            : page(),
      ).pipe(Effect.provide(locations.get(ref)))

      // 3. Opening a page returns the tab it used, so a chat card can lease presentation for it.
      const opened = yield* run("browser_tabs_open", { url: "https://example.com" })
      expect(Exit.isSuccess(opened) && opened.value.metadata).toEqual({ tabID })
      expect(pane.types()).toEqual(["tabs.open"])

      const navigated = yield* run("browser_navigate", { tabID, url: "https://example.com/docs" })
      expect(Exit.isSuccess(navigated) && navigated.value.metadata).toEqual({ tabID })
      // The second action targets the tab the first one opened, on the same attachment.
      expect(pane.commands[1]?.action).toEqual({ type: "navigate", tabID, url: "https://example.com/docs" })

      const observed = yield* run("browser_snapshot", { tabID })
      expect(Exit.isSuccess(observed) && observed.value.metadata).toEqual({ tabID })
      // An observation names its tab but presents nothing: no second viewport for a read.
      expect(pane.types()).toEqual(["tabs.open", "navigate", "snapshot"])

      // 4. The backend, not the UI, decides who may drive the page.
      expect(yield* pane.owner("USER_CONTROL")).toEqual({ ownership: "USER_CONTROL", generation: 2 })
      const blocked = yield* run("browser_click", { tabID, ref: "e1" })
      expect(Exit.isFailure(blocked) && Cause.squash(blocked.cause)).toMatchObject({
        message: expect.stringContaining("browser.user_control"),
      })
      expect(pane.types()).toEqual(["tabs.open", "navigate", "snapshot"])
      expect(yield* pane.pending).toBe(0)

      // 5. Returning control invalidates refs from before the takeover until the page is observed again.
      expect(yield* pane.owner("AI_CONTROL")).toEqual({ ownership: "AI_CONTROL", generation: 3 })
      const stale = yield* run("browser_click", { tabID, ref: "e1" })
      expect(Exit.isFailure(stale) && Cause.squash(stale.cause)).toMatchObject({
        message: expect.stringContaining("browser.stale_observation"),
      })
      expect(Exit.isSuccess(yield* run("browser_snapshot", { tabID }))).toBe(true)
      expect(Exit.isSuccess(yield* run("browser_click", { tabID, ref: "e1" }))).toBe(true)
      expect(pane.types()).toEqual(["tabs.open", "navigate", "snapshot", "snapshot", "click"])

      // 6. A chat with no desktop of its own cannot drive another chat's browser.
      const other = yield* sessions.create({ location: ref })
      const foreign = yield* execute(tool("browser_navigate"), { tabID, url: "https://example.com/" }, {
        sessionID: other.id,
        agent: toolIdentity.agent,
        messageID: toolIdentity.messageID,
        id: Tool.CallID.make("call_foreign"),
        progress: () => Effect.void,
      }).pipe(Effect.exit)
      expect(Exit.isFailure(foreign) && Cause.squash(foreign.cause)).toMatchObject({
        // The other chat has no attached browser at all, so its agent gets no target to dispatch to.
        message: expect.stringContaining("[browser.unavailable]"),
      })
      expect(pane.types()).toEqual(["tabs.open", "navigate", "snapshot", "snapshot", "click"])

      // 7. A tab this session's desktop does not list is refused before it is dispatched.
      const closed = Browser.TabID.make(`tab_${crypto.randomUUID()}`)
      const missing = yield* run("browser_navigate", { tabID: closed, url: "https://example.com/" })
      expect(Exit.isFailure(missing) && Cause.squash(missing.cause)).toMatchObject({
        message: expect.stringContaining("[browser.tab_unavailable]"),
      })

      // 8. Attaching grants exactly one browser permission, and a replacement keeps it that way.
      const granted = (yield* sessions.get(session.id)).permissions?.filter((rule) => rule.action === "browser")
      expect(granted).toEqual([{ action: "browser", resource: "*", effect: "allow" }])
      yield* desktop(session.id, () => page()).pipe(Effect.provide(locations.get(ref)))
      expect(
        (yield* sessions.get(session.id)).permissions?.filter((rule) => rule.action === "browser"),
      ).toEqual([{ action: "browser", resource: "*", effect: "allow" }])
    }).pipe(Effect.provide(PluginTestLayer)),
  )
})
