export * as Sandbox from "./sandbox.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

/** How much a project lets its agents do before an operation has to be authorized explicitly. */
export const Mode = Schema.Literals([
  /** The project's ordinary permission rules decide; the sandbox adds scope checks and denials. */
  "standard",
  /** Only reads and public network access are granted; everything else is refused outright. */
  "read-only",
  /** Like standard, but a capability the policy denies can be granted for one session, with consent. */
  "elevated",
]).annotate({ identifier: "Sandbox.Mode" })
export type Mode = typeof Mode.Type

/**
 * The operations a sandbox policy can decide. A capability names an effect on the machine, never a
 * tool: two tools that delete a file both need `filesystem.delete`, and a tool that reaches a private
 * address needs `network.private` whichever tool it is.
 */
export const Capabilities = [
  "filesystem.read",
  "filesystem.write",
  "filesystem.delete",
  "shell.execute",
  "network.public",
  "network.private",
  "mcp.execute",
  "plugin.execute",
  "external-cli.execute",
  "credential.use",
  "git.write",
  "git.destructive",
] as const
export const Capability = Schema.Literals(Capabilities).annotate({ identifier: "Sandbox.Capability" })
export type Capability = typeof Capability.Type

/** A project answer for one capability. An absent answer follows the mode. */
export const CapabilityEffect = Schema.Literals(["allow", "ask", "deny"]).annotate({
  identifier: "Sandbox.CapabilityEffect",
})
export type CapabilityEffect = typeof CapabilityEffect.Type

/** Per-capability overrides. Absent capabilities use the mode's answer. */
export const CapabilityAnswers = Schema.Struct({
  "filesystem.read": Schema.optional(CapabilityEffect),
  "filesystem.write": Schema.optional(CapabilityEffect),
  "filesystem.delete": Schema.optional(CapabilityEffect),
  "shell.execute": Schema.optional(CapabilityEffect),
  "network.public": Schema.optional(CapabilityEffect),
  "network.private": Schema.optional(CapabilityEffect),
  "mcp.execute": Schema.optional(CapabilityEffect),
  "plugin.execute": Schema.optional(CapabilityEffect),
  "external-cli.execute": Schema.optional(CapabilityEffect),
  "credential.use": Schema.optional(CapabilityEffect),
  "git.write": Schema.optional(CapabilityEffect),
  "git.destructive": Schema.optional(CapabilityEffect),
}).annotate({ identifier: "Sandbox.CapabilityAnswers" })
export type CapabilityAnswers = typeof CapabilityAnswers.Type

export const PolicySettings = Schema.Struct({
  mode: Mode,
  capabilities: CapabilityAnswers,
}).annotate({ identifier: "Sandbox.PolicySettings" })
export interface PolicySettings extends Schema.Schema.Type<typeof PolicySettings> {}

/**
 * The stored policy together with the revision it was read at. Every stored change bumps the
 * revision, so a writer can say which policy its edit was based on and be refused when the project
 * has moved on, and an approval granted under one revision cannot outlive a change to it.
 */
export const Policy = Schema.Struct({
  ...PolicySettings.fields,
  revision: Schema.Int,
}).annotate({ identifier: "Sandbox.Policy" })
export interface Policy extends Schema.Schema.Type<typeof Policy> {}

/** What a settings page sends; `expectedRevision` makes the write conditional on what it read. */
export const PolicyUpdate = Schema.Struct({
  ...PolicySettings.fields,
  expectedRevision: Schema.Int.pipe(optional),
}).annotate({ identifier: "Sandbox.PolicyUpdate" })
export type PolicyUpdate = typeof PolicyUpdate.Type

/** A project that has never stored a policy keeps its ordinary behavior. */
export const PolicyDefault: PolicySettings = { mode: "standard", capabilities: {} }

/** The revision of a project that has never stored a policy. */
export const PolicyDefaultRevision = 1

/**
 * Why a sandbox evaluation answered what it did. Codes stay stable so diagnostics and the audit trail
 * can explain a decision without carrying the command, path, or arguments behind it.
 */
export const Reason = Schema.Literals([
  /** The project's mode refuses this capability to every agent, whatever its approval policy says. */
  "mode_denied",
  /** The project's stored policy denies the capability. */
  "policy_denied",
  /** The stored policy asks before the capability is used. */
  "approval_required",
  /** The project is in elevated mode and the denial can be lifted for this session by consent. */
  "elevation_required",
  /** The operation named no resource scope, so it cannot be authorized safely. */
  "missing_scope",
  /** The operation asked for something this build does not recognize as a capability. */
  "unknown_capability",
  /** The operation needs operating-system isolation this platform driver cannot provide. */
  "isolation_unsupported",
  /** The stored policy could not be read, so the project fell back to its most restrictive mode. */
  "invalid_policy",
]).annotate({ identifier: "Sandbox.Reason" })
export type Reason = typeof Reason.Type

/**
 * How a decision is backed: by the policy alone, by a verified operating-system mechanism, or by
 * neither. A record never claims kernel isolation that no driver provided.
 */
export const Enforcement = Schema.Literals(["policy", "os", "unavailable"]).annotate({
  identifier: "Sandbox.Enforcement",
})
export type Enforcement = typeof Enforcement.Type
