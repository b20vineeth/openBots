export * as BrowserPermissions from "./permissions.js"

import type { Context } from "@openbots/plugin/effect/plugin"
import type { Tool } from "@openbots/schema/tool"
import { Effect } from "effect"
import type { Browser } from "./rpc.js"

/**
 * The permission action for operations whose effect reaches outside the page. It is deliberately not
 * `browser`: attaching a browser allows ordinary page work, while these ask the user first.
 */
export const SensitiveAction = "browser.sensitive"

/**
 * Operations that leave the page: they move local files to a website, a website's file onto this
 * machine, or run script and dialog actions with whatever session the page is signed in to.
 * Reading, navigating, clicking and form entry stay under the session's ordinary browser allow.
 */
const Sensitive: Partial<Record<Browser.Action["type"], string>> = {
  "files.upload": "files.upload",
  "files.drop": "files.upload",
  "files.get": "files.get",
  evaluate: "evaluate",
}

/** The resource a sensitive action asks approval for, or undefined for ordinary page work. */
export function sensitiveResource(action: Browser.Action) {
  // Accepting a page dialog runs the action it was asking about, so it needs the same approval.
  if (action.type === "dialog" && action.action === "accept") return "dialog.accept"

  return Sensitive[action.type]
}

/**
 * Asks the user before an operation whose effect outlives the page, and fails when they decline.
 *
 * Ordinary work never reaches the permission service: a chat that can drive a browser should not
 * prompt for every click, and a prompt on every action would train the user to approve blindly.
 */
export function approveSensitive(
  approve: Context["permission"]["assert"],
  action: Browser.Action,
  tool: Tool.Context,
): Effect.Effect<void, Tool.Error> {
  const resource = sensitiveResource(action)
  if (!resource) return Effect.void

  return approve({
    sessionID: tool.sessionID,
    agent: tool.agent,
    action: SensitiveAction,
    resources: [resource],
    save: [resource],
    metadata: {
      operation: action.type,
      ...("tabID" in action && action.tabID ? { tabID: action.tabID } : {}),
    },
    source: { type: "tool", messageID: tool.messageID, id: tool.id },
  })
}
