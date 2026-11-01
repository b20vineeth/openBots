export * as BrowserSecurity from "./security.js"

import type { Session } from "@openbots/schema/session"
import type { Project } from "@openbots/schema/project"
import { Tool } from "@openbots/schema/tool"
import { Effect } from "effect"
import { Browser } from "./rpc.js"

/**
 * Browser ownership states governing interactive takeover between user and AI.
 */
export const OwnershipState = Browser.OwnershipState
export type OwnershipState = Browser.OwnershipState
export const ControlOwnership = Browser.ControlOwnership
export type ControlOwnership = Browser.ControlOwnership

/**
 * Who owns one tab, and what a resumed owner still owes the page.
 *
 * A handoff is two steps so it can never be acknowledged while the previous owner is still acting:
 * the record moves to a `TRANSITIONING_` state that accepts no agent action, the work already sent to
 * the page is stopped, and only then does it settle on the requested owner.
 */
export interface TabControl {
  ownership: ControlOwnership
  generation: number
  /**
   * Control came back to the AI after a takeover. Refs from the page before it are stale, so the
   * agent must observe the page again before it may act on one.
   */
  requiresObservation: boolean
  /** The settled owner a handoff in progress came from, so a handoff that cannot settle restores it. */
  transitioningFrom?: OwnershipState
}

/**
 * Controller state metadata for an isolated, chat-scoped browser instance.
 */
export interface InstanceMetadata {
  readonly browserID: string
  readonly projectID: Project.ID
  readonly sessionID: Session.ID
  readonly partition: string
  currentUrl: string
  loading: boolean
  /** The session's own record, which governs actions that name no single tab, such as `tabs.open`. */
  control: TabControl
  /** One record per tab, created when the tab first needs one and dropped when it closes. */
  tabs: Map<Browser.TabID, TabControl>
  activeOperation: string | null
  disposed: boolean
}

const settled = (state: ControlOwnership): state is OwnershipState =>
  state === "AI_CONTROL" || state === "USER_CONTROL" || state === "STOPPED"

/** The state a handoff to `to` waits in while the page stops. Stopping is a handoff away from the agent. */
export function handoffState(to: OwnershipState): ControlOwnership {
  return to === "AI_CONTROL" ? "TRANSITIONING_TO_AI" : "TRANSITIONING_TO_USER"
}

export function isTransitioning(state: ControlOwnership): boolean {
  return !settled(state)
}

/**
 * Operations that observe the page as it is now, rather than acting on a ref from an earlier observation.
 * Any of them settles a takeover's requirement for a fresh look at the page.
 */
const ObservationOperations = new Set([
  "tabs.list",
  "tabs.open",
  "navigate",
  "back",
  "forward",
  "reload",
  "snapshot",
  "frames",
  "find",
])

/** The control record an action answers to: its tab's, or the session's for work that names no tab. */
export function controlFor(instance: InstanceMetadata, tabID?: Browser.TabID): TabControl | undefined {
  return tabID ? instance.tabs.get(tabID) : instance.control
}

/**
 * The records one handoff moves: a tab's own, or the session's and every page it governs. A
 * session-wide handoff reaches pages that already had a record of their own, so taking control of
 * the chat's browser stops the whole browser rather than one page that never asked.
 */
function handoffRecords(instance: InstanceMetadata, tabID?: Browser.TabID): readonly TabControl[] {
  if (tabID) return [ensureControl(instance, tabID)]

  return [instance.control, ...instance.tabs.values()]
}

function ensureControl(instance: InstanceMetadata, tabID?: Browser.TabID): TabControl {
  if (!tabID) return instance.control
  const existing = instance.tabs.get(tabID)
  if (existing) return existing

  const created: TabControl = {
    ownership: instance.control.ownership === "AI_CONTROL" ? "AI_CONTROL" : instance.control.ownership,
    generation: instance.control.generation,
    requiresObservation: instance.control.requiresObservation,
  }
  instance.tabs.set(tabID, created)
  return created
}

/**
 * Why an action that waited its turn may no longer run, or undefined when it still may.
 *
 * Authorization at the tool boundary only covers the moment a call starts. An action queued behind
 * another one can move into that window after the user took control, the page changed hands and came
 * back, or the tab closed, so the page checks again once it holds the tab: a queued click is dropped,
 * never replayed under a new owner.
 */
export function blockedRequest(
  instance: InstanceMetadata | undefined,
  tabs: readonly Browser.Tab[],
  action: Browser.Action,
  expectedGeneration?: number,
  expectedURL?: string,
): Tool.Error | undefined {
  if (!instance)
    return new Tool.Error({
      message:
        "[browser.unavailable] The browser for this chat closed before the action ran, so it did not run. Call browser.tabs.list({}) and reopen the page if the user still wants it.",
    })

  const control = controlFor(instance, "tabID" in action ? action.tabID : undefined)
  if (!control)
    return new Tool.Error({
      message:
        "[browser.stale_operation] This action was authorized for a tab that has since closed or been re-authorized, so it was dropped. Call browser.tabs.list({}) before deciding what to do next.",
    })

  if (isTransitioning(control.ownership))
    return new Tool.Error({
      message:
        "[browser.transitioning] Control of this tab is being handed over, so this queued action was dropped. Wait for the handoff to finish, then observe the page before acting again.",
    })

  if (control.ownership === "USER_CONTROL")
    return new Tool.Error({
      message:
        "[browser.user_control] The user took control while this action was queued, so it was dropped. Wait for the user to return control, then call browser.snapshot({ tabID }) before acting again.",
    })

  if (control.ownership === "STOPPED")
    return new Tool.Error({
      message:
        "[browser.stopped] Browser execution stopped while this action was queued, so it was dropped. Resume the browser before executing further actions.",
    })

  // A takeover elsewhere is not this tab's business, but its own handoff is: a generation the action
  // was authorized under no longer names the owner that would run it.
  if (expectedGeneration !== undefined && expectedGeneration !== control.generation)
    return new Tool.Error({
      message: `[browser.stale_operation] Control of this tab changed after this action was authorized (generation ${expectedGeneration} vs current ${control.generation}), so it was dropped. Observe the page again before acting.`,
    })

  if ("tabID" in action && action.tabID && !tabs.some((tab) => tab.id === action.tabID))
    return new Tool.Error({
      message:
        "[browser.tab_unavailable] This tab closed while the action waited, so it did not run. Call browser.tabs.list({}) before deciding what to do next.",
    })

  // The page may have navigated while the action waited — behind a prompt or another action. Its
  // refs describe the document the agent saw, not the one it would now act on.
  if (expectedURL !== undefined && "tabID" in action && action.tabID) {
    const current = tabs.find((tab) => tab.id === action.tabID)
    if (current && current.url !== expectedURL)
      return new Tool.Error({
        message: `[browser.stale_navigation] The page navigated after this action was authorized, so it was dropped. Call browser.snapshot({ tabID: "${action.tabID}" }) and decide from the new page before acting.`,
      })
  }

  return undefined
}

/**
 * Security policy for verifying browser operations.
 */
export interface OperationContext {
  readonly projectID?: Project.ID
  readonly sessionID: Session.ID
  readonly caller: "agent" | "user"
  readonly operation: Browser.Method | string
  /** The tab the action targets; absent for an operation that names no single tab. */
  readonly tabID?: Browser.TabID
}

/** A handoff that has begun: the owner it left, and the requests it told to stop. */
export interface Handoff {
  readonly control: TabControl
  readonly from: ControlOwnership
  /** Requests already dispatched to the page which the handoff cancelled. */
  readonly cancelled: readonly string[]
  /** False when the record already held the requested owner, so there was nothing to hand over. */
  readonly changed: boolean
}

/**
 * BrowserSecurityController manages lifecycle, isolation, authorization,
 * ownership state machine, and operation dispatch validation per chat session.
 */
export class BrowserSecurityController {
  private readonly instances = new Map<Session.ID, InstanceMetadata>()
  private readonly abortControllers = new Map<
    Session.ID,
    Map<string, { abort: AbortController; tabID?: Browser.TabID }>
  >()

  /**
   * Acquire or create a secure chat-scoped browser instance.
   */
  getOrCreate(sessionID: Session.ID, projectID: Project.ID): InstanceMetadata {
    const existing = this.instances.get(sessionID)
    if (existing && !existing.disposed) {
      if (existing.projectID !== projectID) {
        throw new Error(
          `[browser.security] Cross-project access denied: session ${sessionID} belongs to project ${existing.projectID}, not ${projectID}.`,
        )
      }
      return existing
    }

    const instance: InstanceMetadata = {
      browserID: `browser_${crypto.randomUUID()}`,
      projectID,
      sessionID,
      // Unique isolated non-persistent partition per chat session
      partition: `openbots-browser-chat-${crypto.randomUUID()}`,
      currentUrl: "about:blank",
      loading: false,
      control: { ownership: "AI_CONTROL", generation: 1, requiresObservation: false },
      tabs: new Map(),
      activeOperation: null,
      disposed: false,
    }

    this.instances.set(sessionID, instance)
    this.abortControllers.set(sessionID, new Map())
    return instance
  }

  /**
   * Look up an instance by session ID.
   */
  get(sessionID: Session.ID): InstanceMetadata | undefined {
    const instance = this.instances.get(sessionID)
    return instance && !instance.disposed ? instance : undefined
  }

  /**
   * Raise the barrier for a handoff: the record stops accepting agent work and everything already
   * dispatched to this tab is cancelled. The owner changes only in `finishTransition`, once the
   * caller has waited for that work to stop.
   */
  beginTransition(input: {
    sessionID: Session.ID
    tabID?: Browser.TabID
    to: OwnershipState
  }): Effect.Effect<Handoff, Tool.Error> {
    return Effect.suspend((): Effect.Effect<Handoff, Tool.Error> => {
      const instance = this.get(input.sessionID)
      if (!instance)
        return Effect.fail(
          new Tool.Error({
            message: `[browser.not_found] No active browser instance for session ${input.sessionID}.`,
          }),
        )

      const records = handoffRecords(instance, input.tabID)
      const from = records[0]!.ownership
      // Every owner asked for is already in place: no barrier, no new generation, and no stale refs.
      const pending = records.filter((record) => record.ownership !== input.to)
      if (pending.length === 0) return Effect.succeed({ control: records[0]!, from, cancelled: [], changed: false })

      const target = handoffState(input.to)
      for (const record of pending) {
        const previous = record.ownership
        record.ownership = target
        record.transitioningFrom = settled(previous) ? previous : record.transitioningFrom
      }

      return Effect.succeed({
        control: records[0]!,
        from,
        cancelled: this.cancelPending(input.sessionID, `Ownership transitioning to ${input.to}`, input.tabID),
        changed: true,
      })
    })
  }

  /**
   * Settle a handoff. Only call this once the page has stopped: it is what makes the new owner real.
   */
  finishTransition(
    sessionID: Session.ID,
    tabID: Browser.TabID | undefined,
    to: OwnershipState,
  ): Effect.Effect<TabControl, Tool.Error> {
    return Effect.suspend(() => {
      const instance = this.get(sessionID)
      if (!instance)
        return Effect.fail(
          new Tool.Error({
            message: `[browser.not_found] No active browser instance for session ${sessionID}.`,
          }),
        )

      const records = handoffRecords(instance, tabID)
      // Any handover invalidates refs and queued work from the previous owner. Returning control to
      // the AI also requires a fresh observation, so a stale ref cannot drive the resumed agent.
      for (const record of records) {
        record.ownership = to
        record.transitioningFrom = undefined
        record.generation += 1
        record.requiresObservation = to === "AI_CONTROL"
      }
      this.cancelPending(sessionID, `Ownership transitioned to ${to}`, tabID)

      return Effect.succeed(records[0]!)
    })
  }

  /**
   * Abandon a handoff the page would not stop for, putting the owner back where it was. Nothing about
   * the page changed, so the generation it was authorized under still stands.
   */
  abortTransition(sessionID: Session.ID, tabID?: Browser.TabID): Effect.Effect<void> {
    return Effect.sync(() => {
      const instance = this.get(sessionID)
      if (!instance) return

      for (const control of handoffRecords(instance, tabID)) {
        // Only the handoff this call raised is undone; a page that already held its owner keeps it.
        if (!isTransitioning(control.ownership)) continue
        control.ownership = control.transitioningFrom ?? "AI_CONTROL"
        control.transitioningFrom = undefined
      }
    })
  }

  /**
   * Track an active pending operation and its AbortController.
   */
  registerPending(sessionID: Session.ID, requestID: string, abort: AbortController, tabID?: Browser.TabID) {
    const map = this.abortControllers.get(sessionID)
    if (map) {
      map.set(requestID, { abort, ...(tabID ? { tabID } : {}) })
    }
  }

  /**
   * Remove a completed pending operation.
   */
  unregisterPending(sessionID: Session.ID, requestID: string) {
    const map = this.abortControllers.get(sessionID)
    if (map) {
      map.delete(requestID)
    }
  }

  /**
   * Cancel pending operations for a session, or only those of one tab, and name what it stopped.
   */
  cancelPending(sessionID: Session.ID, _reason?: string, tabID?: Browser.TabID): readonly string[] {
    const map = this.abortControllers.get(sessionID)
    const cancelled: string[] = []
    if (map) {
      for (const [requestID, pending] of map) {
        // A tab's takeover is not another tab's business.
        if (tabID && pending.tabID !== tabID) continue
        pending.abort.abort()
        map.delete(requestID)
        cancelled.push(requestID)
      }
    }
    const instance = this.instances.get(sessionID)
    if (instance && (tabID === undefined || cancelled.length > 0)) {
      instance.activeOperation = null
    }
    return cancelled
  }

  /**
   * Forget the control records of tabs this session's pane no longer reports, cancelling their work.
   * A closed tab cannot be controlled, and its refs die with it.
   */
  pruneTabs(sessionID: Session.ID, tabs: readonly Browser.TabID[]) {
    const instance = this.get(sessionID)
    if (!instance) return

    for (const tabID of instance.tabs.keys()) {
      if (tabs.includes(tabID)) continue
      instance.tabs.delete(tabID)
      this.cancelPending(sessionID, "Tab closed", tabID)
    }
  }

  /**
   * Check authorization before any browser operation executes.
   */
  authorizeOperation(
    context: OperationContext,
    operationGeneration?: number,
  ): Effect.Effect<{ instance: InstanceMetadata; control: TabControl; token: number }, Tool.Error> {
    const instance = this.get(context.sessionID)
    if (!instance) {
      return Effect.fail(
        new Tool.Error({
          message: `[browser.unavailable] No browser session is active for chat ${context.sessionID}.`,
        }),
      )
    }

    // Verify Project boundary
    if (context.projectID && instance.projectID !== context.projectID) {
      return Effect.fail(
        new Tool.Error({
          message: `[browser.security] Cross-project access denied: chat session does not belong to the requested project.`,
        }),
      )
    }

    const control = ensureControl(instance, context.tabID)

    // If caller is an agent (AI)
    if (context.caller === "agent") {
      // While a handoff waits for the page to stop, neither owner may start new work on it.
      if (isTransitioning(control.ownership)) {
        return Effect.fail(
          new Tool.Error({
            message: `[browser.transitioning] Control of this tab is being handed over, so no action was started. Wait for the handoff to finish, then observe the page again.`,
          }),
        )
      }

      if (control.ownership === "USER_CONTROL") {
        return Effect.fail(
          new Tool.Error({
            message: `[browser.user_control] User has taken control of the browser. AI actions are suspended until control is returned.`,
          }),
        )
      }

      if (control.ownership === "STOPPED") {
        return Effect.fail(
          new Tool.Error({
            message: `[browser.stopped] Browser execution is stopped. Resume the browser before executing further actions.`,
          }),
        )
      }

      // Check for stale queued action generation
      if (operationGeneration !== undefined && operationGeneration !== control.generation) {
        return Effect.fail(
          new Tool.Error({
            message: `[browser.stale_operation] Operation was queued in a previous control generation (${operationGeneration} vs current ${control.generation}). Take a fresh observation and retry.`,
          }),
        )
      }

      // Resumed control needs a page observed under this ownership generation before refs may act.
      if (control.requiresObservation) {
        if (!ObservationOperations.has(context.operation)) {
          return Effect.fail(
            new Tool.Error({
              message: `[browser.stale_observation] Control returned to the AI, so refs from before the takeover are stale. Call browser.snapshot({ tabID }) and use refs from that snapshot before acting.`,
            }),
          )
        }

        control.requiresObservation = false
      }
    }

    return Effect.succeed({ instance, control, token: control.generation })
  }

  /**
   * Validate navigation URL destination.
   */
  validateNavigation(urlStr: string): Effect.Effect<string, Tool.Error> {
    if (!URL.canParse(urlStr)) {
      return Effect.fail(new Tool.Error({ message: `[browser.invalid_url] Malformed URL: ${urlStr}` }))
    }

    const parsed = new URL(urlStr)
    const allowedProtocols = ["http:", "https:"]

    if (parsed.href === "about:blank") {
      return Effect.succeed("about:blank")
    }

    if (!allowedProtocols.includes(parsed.protocol)) {
      return Effect.fail(
        new Tool.Error({
          message: `[browser.security] Unsupported URL scheme '${parsed.protocol}'. Only HTTP, HTTPS, and about:blank are allowed.`,
        }),
      )
    }

    if (parsed.username || parsed.password) {
      return Effect.fail(
        new Tool.Error({
          message: `[browser.security] URLs containing credentials are not permitted.`,
        }),
      )
    }

    return Effect.succeed(parsed.href)
  }

  /**
   * Idempotent disposal of a session's browser.
   */
  dispose(sessionID: Session.ID): void {
    const instance = this.instances.get(sessionID)
    if (instance) {
      instance.disposed = true
      instance.control.ownership = "STOPPED"
      this.cancelPending(sessionID, "Browser disposed")
      this.abortControllers.delete(sessionID)
      this.instances.delete(sessionID)
    }
  }

  /**
   * Clean up all browser sessions belonging to a project.
   */
  disposeProject(projectID: Project.ID): void {
    for (const [sessionID, instance] of this.instances.entries()) {
      if (instance.projectID === projectID) {
        this.dispose(sessionID)
      }
    }
  }

  /**
   * Reset all instances (e.g. shutdown).
   */
  disposeAll(): void {
    for (const sessionID of Array.from(this.instances.keys())) {
      this.dispose(sessionID)
    }
  }
}

/** Global default security controller instance */
export const defaultSecurityController = new BrowserSecurityController()
