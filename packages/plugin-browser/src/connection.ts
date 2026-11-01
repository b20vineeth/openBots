export * as BrowserConnection from "./connection.js"

import type { Context } from "@openbots/plugin/effect/plugin"
import type { RpcRegistration } from "@openbots/plugin/effect/rpc"
import type { Session } from "@openbots/schema/session"
import { Tool } from "@openbots/schema/tool"
import { Deferred, Duration, Effect, Option, Schema, Stream } from "effect"
import { createActionQueue } from "./queue.js"
import { Browser } from "./rpc.js"
import { blockedRequest, defaultSecurityController } from "./security.js"
import { BrowserTunnel } from "./tunnel.js"

/** A command the page was asked to run, and the moment it answers — or the attachment closes. */
type Inflight = { readonly tabID?: Browser.TabID; readonly settled: Deferred.Deferred<void> }

type Attachment = {
  readonly sessionID: Session.ID
  connectionID: string
  state: Browser.State
  closed: Deferred.Deferred<"closed" | "replaced">
  pending: Map<string, { command: Browser.Command; result: Deferred.Deferred<Browser.Result, Tool.Error> }>
  /**
   * Commands the page has not answered yet. A handoff waits on these, so the user is never told they
   * own a page an agent command may still be changing.
   */
  inflight: Map<string, Inflight>
  tunnels: BrowserTunnel.Tunnels
}

/** Completes every command still owed an answer, so a handoff or a close never waits on a dead attachment. */
const settleAll = (browser: Attachment) =>
  Effect.forEach(Array.from(browser.inflight.values()), (inflight) => Deferred.succeed(inflight.settled, undefined), {
    discard: true,
  }).pipe(Effect.andThen(Effect.sync(() => browser.inflight.clear())))

/**
 * Waits until the page has answered every command a handoff stopped. False means the page did not
 * settle in time, which is reported instead of an owner the backend cannot vouch for.
 */
export function settleInflight(
  inflight: ReadonlyMap<string, Inflight>,
  tabID: Browser.TabID | undefined,
  duration: Duration.Input = "5 seconds",
): Effect.Effect<boolean> {
  // A session handoff stops everything; a tab's handoff stops only that tab's commands.
  const waiting = Array.from(inflight.values()).filter((entry) => tabID === undefined || entry.tabID === tabID)
  if (waiting.length === 0) return Effect.succeed(true)

  return Effect.forEach(waiting, (entry) => Deferred.await(entry.settled), { discard: true }).pipe(
    Effect.timeoutOption(duration),
    Effect.map(Option.isSome),
  )
}

export type Connection = Effect.Success<ReturnType<typeof make>>

export const make = Effect.fn("BrowserConnection.make")(function* (
  ctx: Pick<Context, "agent" | "rpc" | "session" | "location" | "event">,
) {
  const browsers = new Map<Session.ID, Attachment>()
  // One page action at a time per tab, so a click cannot overtake the fill it depends on.
  const actions = createActionQueue()
  // Appended after config, so every agent hides the browser until an attachment allows it.
  yield* ctx.agent.transform((editor) =>
    editor.list().forEach((agent) => agent.permissions.push({ action: "browser", resource: "*", effect: "deny" })),
  )
  // Each attachment adds and removes its own allow, so a replaced attachment keeps the new one's.
  const grant = (sessionID: Session.ID) =>
    Effect.acquireRelease(
      ctx.session.get({ sessionID }).pipe(
        Effect.flatMap((session) =>
          ctx.session.update({
            sessionID,
            permissions: [...(session.permissions ?? []), { action: "browser", resource: "*", effect: "allow" }],
          }),
        ),
        Effect.orDie,
      ),
      () =>
        ctx.session.get({ sessionID }).pipe(
          Effect.flatMap((session) => {
            const permissions = session.permissions ?? []
            const index = permissions.findIndex(
              (rule) => rule.action === "browser" && rule.resource === "*" && rule.effect === "allow",
            )
            if (index === -1) return Effect.void
            return ctx.session.update({ sessionID, permissions: permissions.toSpliced(index, 1) })
          }),
          Effect.ignore,
        ),
    )
  let active = true
  const close = (sessionID: Session.ID, reason: "closed" | "replaced" = "closed") =>
    Effect.gen(function* () {
      const browser = browsers.get(sessionID)
      if (!browser) return
      browsers.delete(sessionID)
      defaultSecurityController.dispose(sessionID)
      browser.tunnels.dispose()
      yield* settleAll(browser)
      yield* Deferred.succeed(browser.closed, reason)
    })
  yield* Effect.addFinalizer(() => {
    active = false
    return Effect.forEach(browsers.keys(), (id) => close(id), { discard: true })
  })
  const tunnels = (input: {
    sessionID: Session.ID
    connectionID: string
  }): Effect.Effect<BrowserTunnel.Tunnels, Error> => {
    const browser = browsers.get(input.sessionID)
    return browser?.connectionID === input.connectionID
      ? Effect.succeed(browser.tunnels)
      : Effect.fail(new Error("Browser attachment is unavailable; its network connections were closed."))
  }
  const rpc: RpcRegistration<typeof Browser.Definition> = yield* ctx.rpc
    .register(Browser.Definition, {
      attach: (input, call) =>
        Effect.gen(function* () {
          const session = yield* ctx.session
            .get({ sessionID: input.sessionID })
            .pipe(Effect.mapError(() => call.error("unavailable", "Session not found.", {})))
          if (session.location.directory !== ctx.location.directory)
            return yield* Effect.fail(call.error("unavailable", "Session belongs to another location.", {}))
          const browser = yield* Effect.acquireRelease(
            Effect.gen(function* () {
              if (!active) return yield* Effect.fail(call.error("unavailable", "Browser is unavailable.", {}))
              yield* close(input.sessionID, "replaced")
              defaultSecurityController.getOrCreate(input.sessionID, session.projectID)
              const browser: Attachment = {
                sessionID: input.sessionID,
                connectionID: input.connectionID,
                state: { tabs: [], focusedTabID: null },
                closed: yield* Deferred.make<"closed" | "replaced">(),
                pending: new Map(),
                inflight: new Map(),
                tunnels: BrowserTunnel.make(),
              }
              browsers.set(input.sessionID, browser)
              return browser
            }),
            (browser) => (browsers.get(input.sessionID) === browser ? close(input.sessionID) : Effect.void),
          )
          yield* grant(input.sessionID)
          yield* rpc.events
            .emit("control", { type: "attached", connectionID: input.connectionID, version: 4 })
            .pipe(Effect.orDie)
          return yield* Deferred.await(browser.closed)
        }).pipe(Effect.scoped),
      state: (input, call) =>
        Effect.gen(function* () {
          const browser = browsers.get(input.sessionID)
          if (!browser || browser.connectionID !== input.connectionID)
            return yield* Effect.fail(call.error("unavailable", "Browser is unavailable.", {}))
          browser.state = input.state
          // A tab this pane no longer reports cannot be controlled, and its refs die with it.
          defaultSecurityController.pruneTabs(
            input.sessionID,
            input.state.tabs.map((tab) => tab.id),
          )
        }),
      // Only the attached desktop may hand control over; it is the surface the user is looking at.
      ownership: (input, call) =>
        Effect.gen(function* () {
          const browser = browsers.get(input.sessionID)
          if (!browser || browser.connectionID !== input.connectionID)
            return yield* Effect.fail(call.error("unavailable", "Browser is unavailable.", {}))
          // The tab must be one this session's pane reports, so a renderer cannot name another chat's tab.
          if (input.tabID && !browser.state.tabs.some((tab) => tab.id === input.tabID))
            return yield* Effect.fail(
              call.error("unavailable", "That tab does not belong to this session's browser.", {}),
            )
          const handoff = yield* defaultSecurityController
            .beginTransition({ sessionID: input.sessionID, tabID: input.tabID, to: input.state })
            .pipe(Effect.mapError((error) => call.error("unavailable", error.message, {})))
          if (!handoff.changed)
            return {
              ownership: handoff.control.ownership,
              generation: handoff.control.generation,
              ...(input.tabID ? { tabID: input.tabID } : {}),
            }
          // The barrier is up: nothing new reaches this page, and what already did is told to stop.
          yield* Effect.forEach(handoff.cancelled, (requestID) =>
            rpc.events
              .emit("control", { type: "cancel", connectionID: browser.connectionID, requestID })
              .pipe(Effect.ignore),
          )
          if (!(yield* settleInflight(browser.inflight, input.tabID))) {
            yield* defaultSecurityController.abortTransition(input.sessionID, input.tabID)
            return yield* Effect.fail(
              call.error(
                "unavailable",
                "The page did not stop for the handover, so control was not handed over and the agent still owns it. The action it was running was cancelled; try again.",
                {},
              ),
            )
          }
          const control = yield* defaultSecurityController
            .finishTransition(input.sessionID, input.tabID, input.state)
            .pipe(Effect.mapError((error) => call.error("unavailable", error.message, {})))
          return {
            ownership: control.ownership,
            generation: control.generation,
            ...(input.tabID ? { tabID: input.tabID } : {}),
          }
        }),
      command: (input, call) =>
        Effect.gen(function* () {
          const browser = browsers.get(input.sessionID)
          const pending =
            browser?.connectionID === input.connectionID ? browser.pending.get(input.requestID) : undefined
          if (!pending)
            return yield* Effect.fail(call.error("unavailable", "Browser request is no longer available.", {}))
          return pending.command
        }),
      result: (input, call) =>
        Effect.gen(function* () {
          const browser = browsers.get(input.sessionID)
          if (!browser || browser.connectionID !== input.connectionID)
            return yield* Effect.fail(call.error("unavailable", "Browser is unavailable.", {}))
          // The page answered, so a handoff waiting on this command may settle even though the tool
          // call that dispatched it already ended when it was cancelled.
          const inflight = browser.inflight.get(input.requestID)
          if (inflight) {
            browser.inflight.delete(input.requestID)
            yield* Deferred.succeed(inflight.settled, undefined)
          }
          const pending = browser.pending.get(input.requestID)
          if (!pending) return
          browser.pending.delete(input.requestID)
          if (input.outcome.type === "failure")
            return yield* Deferred.fail(
              pending.result,
              new Tool.Error({ message: `[browser.${input.outcome.code}] ${input.outcome.message}` }),
            ).pipe(Effect.asVoid)
          yield* Deferred.succeed(pending.result, input.outcome.result)
        }).pipe(Effect.asVoid),
      "tunnel.open": (input, call) =>
        tunnels(input).pipe(
          Effect.flatMap((network) => network.open(input.target)),
          Effect.mapError((error) => call.error("unavailable", error.message, {})),
        ),
      "tunnel.read": (input, call) =>
        tunnels(input).pipe(
          Effect.flatMap((network) => network.read(input.tunnelID)),
          Effect.mapError((error) => call.error("unavailable", error.message, {})),
        ),
      "tunnel.write": (input, call) =>
        tunnels(input).pipe(
          Effect.flatMap((network) => network.write(input.tunnelID, input.data, input.end)),
          Effect.mapError((error) => call.error("unavailable", error.message, {})),
        ),
      "tunnel.close": (input, call) =>
        tunnels(input).pipe(
          Effect.flatMap((network) => network.close(input.tunnelID)),
          Effect.mapError((error) => call.error("unavailable", error.message, {})),
        ),
    })
    .pipe(Effect.orDie)
  yield* ctx.event.subscribe().pipe(
    Stream.filter((event) => event.type === "session.deleted" || event.type === "session.moved"),
    Stream.runForEach((event) => close(event.data.sessionID)),
    Effect.forkScoped({ startImmediately: true }),
  )

  return {
    target: Effect.fn("BrowserConnection.target")(function* (
      sessionID: Session.ID,
      action: Browser.Action,
      generation?: number,
    ) {
      const browser = browsers.get(sessionID)
      if (!browser)
        return yield* new Tool.Error({
          message:
            "[browser.disconnected] No desktop browser is connected to this session. Open this session in the desktop app and wait for it to connect. Then call browser.tabs.list({}). Repeating browser actions while disconnected will not help.",
        })
      const tab = "tabID" in action ? browser.state.tabs.find((tab) => tab.id === action.tabID) : undefined
      if ("tabID" in action && !tab)
        return yield* new Tool.Error({
          message:
            "[browser.tab_unavailable] This tab is closed or does not belong to the connected session. Call browser.tabs.list({}) and use an exact returned tabID. If no tabs exist, use browser.tabs.open({}). Never substitute a request ID, file ID, or element ref for tabID.",
        })
      // Keep the selected attachment and document, even while permissions or file IO wait.
      return {
        tab,
        inspect: () =>
          request(rpc, browser, action, tab, [], { inspect: true }).pipe(
            Effect.flatMap((result) => Schema.decodeUnknownEffect(Browser.Target)(result.value)),
            Effect.mapError(
              (error) =>
                new Tool.Error({
                  message:
                    error instanceof Tool.Error
                      ? error.message
                      : "Browser returned invalid target metadata. Check desktop/plugin versions; no action was authorized.",
                  error,
                }),
            ),
          ),
        request: (files: readonly Browser.File[], target?: Browser.Target) =>
          actions.run(
            queueKey(browser, action),
            Effect.gen(function* () {
              // The action may have waited while the user took control, the tab closed, or the page
              // navigated. The URL is the one the agent authorized, so a different document drops it.
              const blocked = blockedRequest(
                defaultSecurityController.get(browser.sessionID),
                browser.state.tabs,
                action,
                generation,
                tab?.url,
              )
              if (blocked) return yield* blocked

              return yield* request(rpc, browser, action, tab, files, { target })
            }),
          ),
      }
    }),
  }
})

/** Actions on one tab share its order; tabs without one, such as opening or listing, share the session's. */
const queueKey = (browser: Attachment, action: Browser.Action) =>
  "tabID" in action && action.tabID ? `${browser.sessionID}/${action.tabID}` : browser.sessionID

const request = Effect.fn("BrowserConnection.request")(function* (
  rpc: RpcRegistration<typeof Browser.Definition>,
  browser: Attachment,
  action: Browser.Action,
  tab: Browser.Tab | undefined,
  files: readonly Browser.File[],
  inspection: Pick<Browser.Command, "inspect" | "target">,
) {
  const requestID = crypto.randomUUID()
  const pending = yield* Deferred.make<Browser.Result, Tool.Error>()
  // A takeover cancels this request, so a click queued under the AI cannot land in the user's session.
  const cancelled = new AbortController()
  defaultSecurityController.registerPending(browser.sessionID, requestID, cancelled, tab?.id)
  // Kept until the page answers, not until this call ends: a cancelled call may still be running.
  browser.inflight.set(requestID, {
    ...(tab ? { tabID: tab.id } : {}),
    settled: yield* Deferred.make<void>(),
  })
  const command =
    (action.type === "files.upload" || action.type === "files.drop") && !inspection.inspect
      ? { ...action, paths: files.map((file) => file.name) }
      : action
  browser.pending.set(requestID, {
    command: { action: command, ...(tab ? { generation: tab.generation } : {}), files, ...inspection },
    result: pending,
  })
  return yield* rpc.events.emit("control", { type: "command", connectionID: browser.connectionID, requestID }).pipe(
    Effect.mapError(
      (error) =>
        new Tool.Error({
          message: `Could not dispatch browser.${action.type}. Check the desktop connection and call browser.tabs.list({}) before deciding whether to retry.`,
          error,
        }),
    ),
    Effect.andThen(Deferred.await(pending)),
    Effect.raceFirst(
      Deferred.await(browser.closed).pipe(
        Effect.andThen(
          new Tool.Error({
            message:
              "[browser.disconnected] Browser connection closed; the action may already have run. Reconnect this session in the desktop app, call browser.tabs.list({}), and inspect the target tab with browser.snapshot({tabID}). Do not repeat clicks, submissions, uploads, or evaluations until their outcome is known.",
          }),
        ),
      ),
    ),
    Effect.onInterrupt(() =>
      rpc.events.emit("control", { type: "cancel", connectionID: browser.connectionID, requestID }).pipe(Effect.ignore),
    ),
    // Aborting the pane's work matters as much as failing here: the page keeps whatever the user did,
    // and the abandoned command must not continue behind their back.
    Effect.ensuring(
      Effect.suspend(() =>
        cancelled.signal.aborted
          ? rpc.events
              .emit("control", { type: "cancel", connectionID: browser.connectionID, requestID })
              .pipe(Effect.ignore)
          : Effect.void,
      ),
    ),
    Effect.timeoutOrElse({
      duration: "60 seconds",
      orElse: () =>
        new Tool.Error({
          message: `[browser.timeout] browser.${action.type} did not finish within 60 seconds; its outcome is unknown. Check the desktop connection, call browser.tabs.list({}), and inspect the tab or browser.files.list({tabID}) for completed work. Do not blindly repeat a mutating action or start another recording.`,
        }),
    }),
    // The command stays addressable until the page answers: a takeover cancels this call, and the
    // desktop still has to fetch the command it was told to stop so it can report that it did.
    Effect.ensuring(Effect.sync(() => defaultSecurityController.unregisterPending(browser.sessionID, requestID))),
    Effect.raceFirst(
      Effect.callback<never, Tool.Error>((resume) => {
        const fail = () =>
          resume(
            Effect.fail(
              new Tool.Error({
                message:
                  "[browser.user_control] The user took control of the browser, so this request was cancelled and may already have run. Wait for the user to return control, then call browser.snapshot({ tabID }) before acting again.",
              }),
            ),
          )

        if (cancelled.signal.aborted) return fail()
        const listener = () => fail()
        cancelled.signal.addEventListener("abort", listener, { once: true })
        return Effect.sync(() => cancelled.signal.removeEventListener("abort", listener))
      }),
    ),
  )
})
