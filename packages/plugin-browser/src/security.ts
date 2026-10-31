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
  ownership: OwnershipState
  activeOperation: string | null
  generation: number
  /**
   * Control came back to the AI after a takeover. Refs from the page before it are stale, so the
   * agent must observe the page again before it may act on one.
   */
  requiresObservation: boolean
  disposed: boolean
}

/**
 * Valid state transitions for browser ownership:
 * - AI_CONTROL -> USER_CONTROL (User takeover)
 * - USER_CONTROL -> AI_CONTROL (Handoff to AI)
 * - AI_CONTROL -> STOPPED (User stops / cancels)
 * - USER_CONTROL -> STOPPED (User stops)
 * - STOPPED -> USER_CONTROL (Explicit user activation)
 * - STOPPED -> AI_CONTROL (Explicit user resume to AI)
 */
export function isValidTransition(from: OwnershipState, to: OwnershipState): boolean {
  if (from === to) return true
  switch (from) {
    case "AI_CONTROL":
      return to === "USER_CONTROL" || to === "STOPPED"
    case "USER_CONTROL":
      return to === "AI_CONTROL" || to === "STOPPED"
    case "STOPPED":
      return to === "USER_CONTROL" || to === "AI_CONTROL"
  }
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

/**
 * Why a request that waited its turn may no longer run, or undefined when it still may.
 *
 * Authorization at the tool boundary only covers the moment a call starts. An action queued behind
 * another one can move into that window after the user took control or after the tab closed, so the
 * page checks again once it holds the tab: a queued click is dropped, never replayed under a new
 * owner.
 */
export function blockedRequest(
  instance: InstanceMetadata | undefined,
  tabs: readonly Browser.Tab[],
  action: Browser.Action,
): Tool.Error | undefined {
  if (!instance)
    return new Tool.Error({
      message:
        "[browser.unavailable] The browser for this chat closed before the action ran, so it did not run. Call browser.tabs.list({}) and reopen the page if the user still wants it.",
    })

  if (instance.ownership === "USER_CONTROL")
    return new Tool.Error({
      message:
        "[browser.user_control] The user took control while this action was queued, so it was dropped. Wait for the user to return control, then call browser.snapshot({ tabID }) before acting again.",
    })

  if (instance.ownership === "STOPPED")
    return new Tool.Error({
      message:
        "[browser.stopped] Browser execution stopped while this action was queued, so it was dropped. Resume the browser before executing further actions.",
    })

  if ("tabID" in action && action.tabID && !tabs.some((tab) => tab.id === action.tabID))
    return new Tool.Error({
      message:
        "[browser.tab_unavailable] This tab closed while the action waited, so it did not run. Call browser.tabs.list({}) before deciding what to do next.",
    })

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
}

/**
 * BrowserSecurityController manages lifecycle, isolation, authorization,
 * ownership state machine, and operation dispatch validation per chat session.
 */
export class BrowserSecurityController {
  private readonly instances = new Map<Session.ID, InstanceMetadata>()
  private readonly abortControllers = new Map<Session.ID, Map<string, AbortController>>()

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
      ownership: "AI_CONTROL",
      activeOperation: null,
      generation: 1,
      requiresObservation: false,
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
   * Transition ownership state with strict validation and side effects.
   */
  transition(
    sessionID: Session.ID,
    to: OwnershipState,
    authorizedBy: "user" | "system" = "user",
  ): Effect.Effect<InstanceMetadata, Tool.Error> {
    const instance = this.get(sessionID)
    if (!instance) {
      return Effect.fail(
        new Tool.Error({
          message: `[browser.not_found] No active browser instance for session ${sessionID}.`,
        }),
      )
    }

    if (!isValidTransition(instance.ownership, to)) {
      return Effect.fail(
        new Tool.Error({
          message: `[browser.invalid_transition] Cannot transition browser from ${instance.ownership} to ${to}.`,
        }),
      )
    }

    const from = instance.ownership
    instance.ownership = to
    if (from === to) return Effect.succeed(instance)

    // Any handover invalidates refs and queued work from the previous owner. Returning control to
    // the AI also requires a fresh observation, so a stale ref cannot drive the resumed agent.
    instance.generation += 1
    instance.requiresObservation = to === "AI_CONTROL"
    this.cancelPending(sessionID, `Ownership transitioned to ${to}`)

    return Effect.succeed(instance)
  }

  /**
   * Track an active pending operation and its AbortController.
   */
  registerPending(sessionID: Session.ID, requestID: string, abort: AbortController) {
    const map = this.abortControllers.get(sessionID)
    if (map) {
      map.set(requestID, abort)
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
   * Cancel all pending operations for a session.
   */
  cancelPending(sessionID: Session.ID, _reason?: string) {
    const map = this.abortControllers.get(sessionID)
    if (map) {
      for (const [_, abort] of map) {
        abort.abort()
      }
      map.clear()
    }
    const instance = this.instances.get(sessionID)
    if (instance) {
      instance.activeOperation = null
    }
  }

  /**
   * Check authorization before any browser operation executes.
   */
  authorizeOperation(
    context: OperationContext,
    operationGeneration?: number,
  ): Effect.Effect<{ instance: InstanceMetadata; token: number }, Tool.Error> {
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

    // If caller is an agent (AI)
    if (context.caller === "agent") {
      if (instance.ownership === "USER_CONTROL") {
        return Effect.fail(
          new Tool.Error({
            message: `[browser.user_control] User has taken control of the browser. AI actions are suspended until control is returned.`,
          }),
        )
      }

      if (instance.ownership === "STOPPED") {
        return Effect.fail(
          new Tool.Error({
            message: `[browser.stopped] Browser execution is stopped. Resume the browser before executing further actions.`,
          }),
        )
      }

      // Check for stale queued action generation
      if (operationGeneration !== undefined && operationGeneration !== instance.generation) {
        return Effect.fail(
          new Tool.Error({
            message: `[browser.stale_operation] Operation was queued in a previous control generation (${operationGeneration} vs current ${instance.generation}). Take a fresh observation and retry.`,
          }),
        )
      }

      // Resumed control needs a page observed under this ownership generation before refs may act.
      if (instance.requiresObservation) {
        if (!ObservationOperations.has(context.operation)) {
          return Effect.fail(
            new Tool.Error({
              message: `[browser.stale_observation] Control returned to the AI, so refs from before the takeover are stale. Call browser.snapshot({ tabID }) and use refs from that snapshot before acting.`,
            }),
          )
        }

        instance.requiresObservation = false
      }
    }

    return Effect.succeed({ instance, token: instance.generation })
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
      instance.ownership = "STOPPED"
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
