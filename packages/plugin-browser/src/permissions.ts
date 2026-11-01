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

/**
 * The resource a sensitive action asks approval for, or undefined for ordinary page work.
 *
 * The resource carries the site the action would run on, so an approval the user saved for one
 * website — or one operation — never covers another. A page that is not a website (about:blank) has
 * no origin to bind to, and asks every time.
 */
export function sensitiveResource(action: Browser.Action, pageURL?: string) {
  // Accepting a page dialog runs the action it was asking about, so it needs the same approval.
  const operation =
    action.type === "dialog" && action.action === "accept" ? "dialog.accept" : Sensitive[action.type]
  if (!operation) return undefined

  const site = siteOrigin(pageURL)
  return site ? `${operation}@${site}` : operation
}

/** The origin an approval is bound to: the site the page is on, or none for a document that is not one. */
function siteOrigin(url?: string) {
  if (!url || !URL.canParse(url)) return undefined
  const parsed = new URL(url)

  return parsed.protocol === "http:" || parsed.protocol === "https:" ? parsed.origin : undefined
}

/**
 * Asks the user before an operation whose effect outlives the page, and fails when they decline.
 *
 * Ordinary work never reaches the permission service: a chat that can drive a browser should not
 * prompt for every click, and a prompt on every action would train the user to approve blindly.
 *
 * An approval answers this one operation. It is deliberately not saveable: a standing rule would
 * cover the same operation on that site in every other tab and after any navigation, which is the
 * project-wide decision that belongs in the project's permission settings instead.
 */
export function approveSensitive(
  approve: Context["permission"]["assert"],
  action: Browser.Action,
  tool: Tool.Context,
  pageURL?: string,
): Effect.Effect<void, Tool.Error> {
  const resource = sensitiveResource(action, pageURL)
  if (!resource) return Effect.void
  const origin = siteOrigin(pageURL)

  return approve({
    sessionID: tool.sessionID,
    agent: tool.agent,
    action: SensitiveAction,
    resources: [resource],
    // The tab is part of the operation, so an approval cannot answer another tab's request.
    metadata: {
      operation: action.type,
      ...("tabID" in action && action.tabID ? { tabID: action.tabID } : {}),
      ...(origin ? { origin } : {}),
    },
    source: { type: "tool", messageID: tool.messageID, id: tool.id },
  })
}
