export * as SandboxPolicy from "./policy.js"

import { Sandbox } from "@openbots/schema/sandbox"
import type { SandboxDriver } from "./driver.js"

/**
 * Capabilities a read-only project never grants. They are not approval questions: a read-only
 * project cannot answer them at all, which is what makes the mode different from asking about every
 * write.
 */
const readOnlyDenied: ReadonlySet<Sandbox.Capability> = new Set([
  "filesystem.write",
  "filesystem.delete",
  "git.write",
  "git.destructive",
  "plugin.execute",
  "external-cli.execute",
  "mcp.execute",
  "credential.use",
  "network.private",
])

/**
 * The policy a stored row falls back to when this build cannot read it. The row existed, so the
 * project did configure a sandbox and an unreadable value must not restore ordinary behavior; the
 * restrictive mode keeps every denial that did not depend on the unreadable fields.
 */
export const fallback = (revision: number): Sandbox.Policy => ({ mode: "read-only", capabilities: {}, revision })

export interface Resolution {
  readonly effect: Sandbox.CapabilityEffect
  /** A mode-level refusal, which no approval, saved rule, or project mode can lift. */
  readonly mandatory: boolean
  /** Whether the refusal is an invitation to grant the capability to this session by consent. */
  readonly elevation: boolean
  readonly reason: Sandbox.Reason
}

/**
 * The answer for one capability, in precedence order: the mode's own refusal, an elevation this
 * session already holds, the project's stored answer, then the mode's default.
 */
export function resolve(input: {
  readonly policy: Sandbox.Policy
  readonly capability: Sandbox.Capability
  readonly granted: boolean
  readonly probe: SandboxDriver.Probe
}): Resolution {
  const { policy, capability } = input
  if (policy.mode === "read-only" && readOnlyDenied.has(capability))
    return { effect: "deny", mandatory: true, elevation: false, reason: "mode_denied" }
  // A read-only shell is only safe inside a mechanism that confines it to reads. No driver in this
  // build provides one, so the refusal names the missing mechanism instead of pretending a command
  // whose effect cannot be predicted is read-only.
  if (policy.mode === "read-only" && capability === "shell.execute")
    return input.probe.process === "supported" && input.probe.filesystem === "supported"
      ? { effect: "ask", mandatory: false, elevation: false, reason: "approval_required" }
      : { effect: "deny", mandatory: true, elevation: false, reason: "isolation_unsupported" }
  if (input.granted) return { effect: "allow", mandatory: false, elevation: false, reason: "approval_required" }
  const stored = policy.capabilities[capability]
  if (stored === "deny")
    return policy.mode === "elevated"
      ? { effect: "ask", mandatory: false, elevation: true, reason: "elevation_required" }
      : { effect: "deny", mandatory: false, elevation: false, reason: "policy_denied" }
  if (stored === "ask")
    return { effect: "ask", mandatory: false, elevation: false, reason: "approval_required" }
  return { effect: "allow", mandatory: false, elevation: false, reason: "approval_required" }
}

/** Whether two settings describe the same policy, so a no-op save cannot bump the revision. */
export function equal(left: Sandbox.Policy, right: Sandbox.PolicySettings) {
  return (
    left.mode === right.mode &&
    Sandbox.Capabilities.every((capability) => left.capabilities[capability] === right.capabilities[capability])
  )
}
