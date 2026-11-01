import { describe, expect, it } from "bun:test"
import { Deferred, Effect } from "effect"
import type { Session } from "@openbots/schema/session"
import { SessionID } from "@openbots/schema/session-id"
import { ProjectID } from "@openbots/schema/project-id"
import { settleInflight } from "../src/connection.js"
import { Browser } from "../src/rpc.js"
import { blockedRequest, BrowserSecurityController } from "../src/security.js"

/** The tab a page action targets, as the controller records it. */
const tabID = (seed: string) => Browser.TabID.make(`tab_${seed}`)
const tabA = tabID("00000000-0000-4000-8000-00000000000a")
const tabB = tabID("00000000-0000-4000-8000-00000000000b")

const page = (id: Browser.TabID): Browser.Tab => ({
  id,
  url: "https://example.com",
  title: "Example",
  loading: false,
  canGoBack: false,
  canGoForward: false,
  generation: 0,
})

const click = (id: Browser.TabID) => ({ type: "click" as const, tabID: id, ref: "e1" as Browser.Ref })

/** Runs a handoff the way the connection does: raise the barrier, then settle it. */
function handOver(
  controller: BrowserSecurityController,
  sessionID: Session.ID,
  to: Browser.OwnershipState,
  id?: Browser.TabID,
) {
  return Effect.runSync(
    controller
      .beginTransition({ sessionID, tabID: id, to })
      .pipe(Effect.flatMap(() => controller.finishTransition(sessionID, id, to))),
  )
}

describe("BrowserSecurityController", () => {
  const sessionA = SessionID.make("ses_00000000000000000000000001")
  const sessionB = SessionID.make("ses_00000000000000000000000002")
  const projectA = ProjectID.make("proj_00000000000000000000000001")
  const projectB = ProjectID.make("proj_00000000000000000000000002")

  it("creates a browser session associated with project and chat", () => {
    const controller = new BrowserSecurityController()
    const instance = controller.getOrCreate(sessionA, projectA)

    expect(instance.sessionID).toBe(sessionA)
    expect(instance.projectID).toBe(projectA)
    expect(instance.control.ownership).toBe("AI_CONTROL")
    expect(instance.control.generation).toBe(1)
    expect(instance.tabs.size).toBe(0)
    expect(instance.partition).toContain("openbots-browser-chat-")
    expect(instance.disposed).toBe(false)
  })

  it("prevents cross-project browser access", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)

    expect(() => {
      controller.getOrCreate(sessionA, projectB)
    }).toThrow("Cross-project access denied")

    const authResult = Effect.runSyncExit(
      controller.authorizeOperation({
        sessionID: sessionA,
        projectID: projectB,
        caller: "agent",
        operation: "navigate",
      }),
    )
    expect(authResult._tag).toBe("Failure")
  })

  it("prevents cross-chat browser access", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)

    const authResult = Effect.runSyncExit(
      controller.authorizeOperation({
        sessionID: sessionB,
        caller: "agent",
        operation: "navigate",
      }),
    )
    expect(authResult._tag).toBe("Failure")
  })

  it("refuses agent work while a handoff waits for the page to stop", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)

    const begun = Effect.runSync(controller.beginTransition({ sessionID: sessionA, tabID: tabA, to: "USER_CONTROL" }))
    expect(begun.changed).toBe(true)
    expect(begun.control.ownership).toBe("TRANSITIONING_TO_USER")

    // The barrier is up: no agent action starts, but the user's own controls keep working.
    const duringHandoff = Effect.runSyncExit(
      controller.authorizeOperation({ sessionID: sessionA, tabID: tabA, caller: "agent", operation: "click" }),
    )
    expect(duringHandoff._tag).toBe("Failure")
    if (duringHandoff._tag === "Failure") expect(String(duringHandoff.cause)).toContain("browser.transitioning")
    expect(
      Effect.runSyncExit(
        controller.authorizeOperation({ sessionID: sessionA, tabID: tabA, caller: "user", operation: "click" }),
      )._tag,
    ).toBe("Success")

    // Only finishing the handoff makes the user the owner, and only then bumps the generation.
    const settled = Effect.runSync(controller.finishTransition(sessionA, tabA, "USER_CONTROL"))
    expect(settled.ownership).toBe("USER_CONTROL")
    expect(settled.generation).toBe(2)
    const held = Effect.runSyncExit(
      controller.authorizeOperation({ sessionID: sessionA, tabID: tabA, caller: "agent", operation: "click" }),
    )
    expect(held._tag).toBe("Failure")
    if (held._tag === "Failure") expect(String(held.cause)).toContain("browser.user_control")
  })

  it("scopes control to the tab it was handed over, not the whole chat", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)

    handOver(controller, sessionA, "USER_CONTROL", tabA)

    // The user's page is theirs; the agent's other page is not affected.
    expect(
      Effect.runSyncExit(
        controller.authorizeOperation({ sessionID: sessionA, tabID: tabA, caller: "agent", operation: "click" }),
      )._tag,
    ).toBe("Failure")
    expect(
      Effect.runSyncExit(
        controller.authorizeOperation({ sessionID: sessionA, tabID: tabB, caller: "agent", operation: "click" }),
      )._tag,
    ).toBe("Success")
    // Opening a page names no tab, so the session's own record still answers.
    expect(
      Effect.runSyncExit(controller.authorizeOperation({ sessionID: sessionA, caller: "agent", operation: "tabs.open" }))
        ._tag,
    ).toBe("Success")

    // Returning one page to the AI leaves the other tab's generation and owner untouched.
    const tabBGeneration = controller.get(sessionA)!.tabs.get(tabB)!.generation
    handOver(controller, sessionA, "AI_CONTROL", tabA)
    expect(controller.get(sessionA)!.tabs.get(tabB)!.generation).toBe(tabBGeneration)
    expect(controller.get(sessionA)!.tabs.get(tabA)!.requiresObservation).toBe(true)
    expect(controller.get(sessionA)!.tabs.get(tabB)!.requiresObservation).toBe(false)
    expect(
      Effect.runSyncExit(controller.authorizeOperation({ sessionID: sessionA, tabID: tabB, caller: "agent", operation: "click" }))
        ._tag,
    ).toBe("Success")

    // The page that came back still requires a fresh look before a ref from before it may be used.
    const staleRef = Effect.runSyncExit(
      controller.authorizeOperation({ sessionID: sessionA, tabID: tabA, caller: "agent", operation: "click" }),
    )
    expect(staleRef._tag).toBe("Failure")
    if (staleRef._tag === "Failure") expect(String(staleRef.cause)).toContain("stale_observation")
    expect(
      Effect.runSyncExit(
        controller.authorizeOperation({
          sessionID: sessionA,
          tabID: tabA,
          caller: "agent",
          operation: "snapshot",
        }),
      )._tag,
    ).toBe("Success")
    expect(
      Effect.runSyncExit(
        controller.authorizeOperation({ sessionID: sessionA, tabID: tabA, caller: "agent", operation: "click" }),
      )._tag,
    ).toBe("Success")
  })

  it("stops only the work of the tab it hands over", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)
    const onA = new AbortController()
    const onB = new AbortController()
    controller.registerPending(sessionA, "req_a", onA, tabA)
    controller.registerPending(sessionA, "req_b", onB, tabB)

    const begun = Effect.runSync(controller.beginTransition({ sessionID: sessionA, tabID: tabA, to: "USER_CONTROL" }))

    expect(begun.cancelled).toEqual(["req_a"])
    expect(onA.signal.aborted).toBe(true)
    expect(onB.signal.aborted).toBe(false)
  })

  it("puts the page back with its previous owner when a handoff cannot settle", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)
    handOver(controller, sessionA, "USER_CONTROL", tabA)

    Effect.runSync(controller.beginTransition({ sessionID: sessionA, tabID: tabA, to: "AI_CONTROL" }))
    expect(controller.get(sessionA)!.tabs.get(tabA)!.ownership).toBe("TRANSITIONING_TO_AI")

    Effect.runSync(controller.abortTransition(sessionA, tabA))
    const control = controller.get(sessionA)!.tabs.get(tabA)!
    expect(control.ownership).toBe("USER_CONTROL")
    // Nothing about the page changed, so the agent is still where it was: locked out.
    expect(
      Effect.runSyncExit(
        controller.authorizeOperation({ sessionID: sessionA, tabID: tabA, caller: "agent", operation: "click" }),
      )._tag,
    ).toBe("Failure")
  })

  it("does not invalidate observations when the owner is already the one asked for", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)

    const begun = Effect.runSync(controller.beginTransition({ sessionID: sessionA, tabID: tabA, to: "AI_CONTROL" }))
    expect(begun.changed).toBe(false)
    expect(begun.control.generation).toBe(1)
    expect(begun.control.requiresObservation).toBe(false)
  })

  it("keeps the page and requires observation again after a stop", () => {
    const controller = new BrowserSecurityController()
    const instance = controller.getOrCreate(sessionA, projectA)

    const abort = new AbortController()
    controller.registerPending(sessionA, "req_stop", abort, tabA)
    handOver(controller, sessionA, "STOPPED", tabA)

    expect(abort.signal.aborted).toBe(true)
    expect(instance.currentUrl).toBe("about:blank")

    const blocked = Effect.runSyncExit(
      controller.authorizeOperation({ sessionID: sessionA, tabID: tabA, caller: "agent", operation: "navigate" }),
    )
    expect(blocked._tag).toBe("Failure")

    // Explicit recovery is still a handoff: the agent observes before it acts.
    handOver(controller, sessionA, "AI_CONTROL", tabA)
    expect(instance.tabs.get(tabA)!.requiresObservation).toBe(true)
    Effect.runSync(
      controller.authorizeOperation({ sessionID: sessionA, tabID: tabA, caller: "agent", operation: "snapshot" }),
    )
    expect(instance.tabs.get(tabA)!.requiresObservation).toBe(false)
  })

  it("forgets a closed tab's control and leaves the other tabs alone", () => {
    const controller = new BrowserSecurityController()
    const instance = controller.getOrCreate(sessionA, projectA)
    handOver(controller, sessionA, "USER_CONTROL", tabA)
    handOver(controller, sessionA, "USER_CONTROL", tabB)

    controller.pruneTabs(sessionA, [tabB])

    expect(instance.tabs.has(tabA)).toBe(false)
    expect(instance.tabs.get(tabB)!.ownership).toBe("USER_CONTROL")
    // Work queued for the closed tab is dropped, and the surviving page keeps its own owner.
    expect(blockedRequest(instance, [page(tabB)], click(tabA))?.message).toContain("has since closed")
    expect(blockedRequest(instance, [page(tabB)], click(tabB))?.message).toContain("browser.user_control")
  })

  it("enforces navigation restrictions and security boundaries", () => {
    const controller = new BrowserSecurityController()

    // HTTP / HTTPS allowed
    expect(Effect.runSync(controller.validateNavigation("https://example.com/login"))).toBe(
      "https://example.com/login",
    )
    expect(Effect.runSync(controller.validateNavigation("http://localhost:3000"))).toBe("http://localhost:3000/")
    expect(Effect.runSync(controller.validateNavigation("about:blank"))).toBe("about:blank")

    // Disallowed schemes
    expect(Effect.runSyncExit(controller.validateNavigation("file:///etc/passwd"))._tag).toBe("Failure")
    expect(Effect.runSyncExit(controller.validateNavigation("javascript:alert(1)"))._tag).toBe("Failure")
    expect(Effect.runSyncExit(controller.validateNavigation("data:text/html,test"))._tag).toBe("Failure")

    // Embedded credentials rejected
    expect(Effect.runSyncExit(controller.validateNavigation("https://user:pass@example.com"))._tag).toBe("Failure")
  })

  it("disposes sessions cleanly and idempotently", () => {
    const controller = new BrowserSecurityController()
    controller.getOrCreate(sessionA, projectA)
    controller.getOrCreate(sessionB, projectA)

    controller.dispose(sessionA)
    expect(controller.get(sessionA)).toBeUndefined()
    expect(controller.get(sessionB)).toBeDefined()

    // Idempotent
    expect(() => controller.dispose(sessionA)).not.toThrow()

    // Dispose by project
    controller.disposeProject(projectA)
    expect(controller.get(sessionB)).toBeUndefined()
  })
})

describe("blockedRequest", () => {
  const session = SessionID.make("ses_00000000000000000000000003")
  const project = ProjectID.make("proj_00000000000000000000000003")

  /** An instance whose page is held by `owner`, as it would be after a completed handoff. */
  const withOwner = (owner: Browser.OwnershipState, id: Browser.TabID = tabA) => {
    const controller = new BrowserSecurityController()
    const instance = controller.getOrCreate(session, project)
    handOver(controller, session, owner, id)

    return instance
  }

  // An action that waited its turn is re-checked once it holds the tab, not only when it started.
  it("lets a queued action run while the agent still holds the page", () => {
    expect(blockedRequest(withOwner("AI_CONTROL"), [page(tabA)], click(tabA))).toBeUndefined()
    expect(blockedRequest(withOwner("AI_CONTROL"), [], { type: "tabs.open" })).toBeUndefined()
  })

  it("drops a queued action when the user took control", () => {
    const error = blockedRequest(withOwner("USER_CONTROL"), [page(tabA)], click(tabA))

    expect(error?.message).toContain("browser.user_control")
    expect(error?.message).toContain("dropped")
  })

  it("drops a queued action when the browser is stopped", () => {
    expect(blockedRequest(withOwner("STOPPED"), [page(tabA)], click(tabA))?.message).toContain("browser.stopped")
  })

  it("drops a queued action while control is being handed over", () => {
    const controller = new BrowserSecurityController()
    const instance = controller.getOrCreate(session, project)
    Effect.runSync(controller.beginTransition({ sessionID: session, tabID: tabA, to: "USER_CONTROL" }))

    expect(blockedRequest(instance, [page(tabA)], click(tabA))?.message).toContain("browser.transitioning")
  })

  // Authorized before a takeover, still waiting after control came back: the ref it would click is gone.
  it("drops a queued action from an earlier control generation", () => {
    const controller = new BrowserSecurityController()
    const instance = controller.getOrCreate(session, project)
    const authorized = Effect.runSync(
      controller.authorizeOperation({ sessionID: session, tabID: tabA, caller: "agent", operation: "click" }),
    )
    handOver(controller, session, "USER_CONTROL", tabA)
    handOver(controller, session, "AI_CONTROL", tabA)

    const current = controller.get(session)!.tabs.get(tabA)!
    const stale = blockedRequest(instance, [page(tabA)], click(tabA), authorized.token)

    expect(stale?.message).toContain("browser.stale_operation")
    expect(blockedRequest(instance, [page(tabA)], click(tabA), current.generation)).toBeUndefined()
  })

  it("drops a queued action whose tab closed or whose browser is gone", () => {
    const instance = withOwner("AI_CONTROL")

    expect(blockedRequest(instance, [], click(tabA))?.message).toContain("browser.tab_unavailable")
    expect(blockedRequest(undefined, [page(tabA)], click(tabA))?.message).toContain("browser.unavailable")
    expect(blockedRequest(instance, [page(tabA)], click(tabB))?.message).toContain("browser.stale_operation")
  })

  // The page can navigate while a prompt is open, so the URL the agent authorized is part of the
  // authorization rather than something only the earlier observation saw.
  it("drops a queued action when the page navigated away", () => {
    const instance = withOwner("AI_CONTROL")
    const authorized = "https://example.com"

    expect(blockedRequest(instance, [page(tabA)], click(tabA), undefined, authorized)).toBeUndefined()
    const moved = { ...page(tabA), url: "https://example.com/checkout" }
    const error = blockedRequest(instance, [moved], click(tabA), undefined, authorized)

    expect(error?.message).toContain("browser.stale_navigation")
    expect(error?.message).toContain("snapshot")
    // Without a recorded URL there is nothing to compare, and ownership still had to be checked.
    expect(blockedRequest(instance, [moved], click(tabA))).toBeUndefined()
    expect(blockedRequest(withOwner("USER_CONTROL"), [moved], click(tabA), undefined, authorized)?.message).toContain(
      "browser.user_control",
    )
  })
})

describe("settleInflight", () => {
  const pending = (id: Browser.TabID = tabA) => ({ tabID: id, settled: Effect.runSync(Deferred.make<void>()) })

  it("is immediate when the page owes nothing", async () => {
    expect(await Effect.runPromise(settleInflight(new Map(), tabA))).toBe(true)
  })

  it("waits for the tab's commands and ignores another tab's", async () => {
    const onA = pending()
    const onB = pending(tabB)
    const settling = Effect.runPromise(
      settleInflight(
        new Map([
          ["req_a", onA],
          ["req_b", onB],
        ]),
        tabA,
        "1 second",
      ),
    )

    await Effect.runPromise(Deferred.succeed(onA.settled, undefined))
    expect(await settling).toBe(true)
  })

  it("waits for every tab when the handoff is the session's own", async () => {
    const onA = pending()
    const onB = pending()
    const settling = Effect.runPromise(
      settleInflight(
        new Map([
          ["req_a", onA],
          ["req_b", onB],
        ]),
        undefined,
        "1 second",
      ),
    )

    await Effect.runPromise(Deferred.succeed(onA.settled, undefined))
    await Effect.runPromise(Deferred.succeed(onB.settled, undefined))
    expect(await settling).toBe(true)
  })

  it("reports a page that did not stop", async () => {
    const onA = pending()

    expect(
      await Effect.runPromise(settleInflight(new Map([["req_a", onA]]), tabA, "25 millis")),
    ).toBe(false)
  })
})

