export * as Delegation from "./delegation.js"

import type { Agent } from "@openbots/schema/agent"

/** The effective nesting limit: agent policy may narrow the runtime setting, never widen it. */
export function depthLimit(parent: Agent.Info | undefined, configured: number) {
  const declared = parent?.delegation?.maxDepth
  return declared === undefined ? configured : Math.min(configured, declared)
}

/**
 * Whether a parent may delegate to a target. An absent allow-list is unrestricted for custom
 * agents and non-orchestrating built-ins; an empty one forbids delegation entirely.
 */
export function authorize(parent: Agent.Info | undefined, target: Agent.Info) {
  const allow = parent?.delegation?.allow
  if (allow === undefined) return undefined
  if (allow.includes(String(target.id))) return undefined
  return `Agent ${parent?.id ?? "unknown"} is not authorized to delegate to ${target.id}.`
}
