export * as Verification from "./verification.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

export const Kind = Schema.Literals(["mcp", "skill", "plugin"]).annotate({
  identifier: "Verification.Kind",
})
export type Kind = typeof Kind.Type

export const Installation = Schema.Literals(["installed", "configured", "missing", "unknown"]).annotate({
  identifier: "Verification.Installation",
})
export type Installation = typeof Installation.Type

/** Runtime states that describe a component, not the installation request that produced it. */
export const Runtime = Schema.Literals([
  "ready",
  "starting",
  "disabled",
  "auth-required",
  "configuration-required",
  "failed",
  "not-running",
  "update-available",
  "restart-required",
  "unknown",
]).annotate({ identifier: "Verification.Runtime" })
export type Runtime = typeof Runtime.Type

export const Outcome = Schema.Literals(["verified", "needs-attention", "failed", "not-run"]).annotate({
  identifier: "Verification.Outcome",
})
export type Outcome = typeof Outcome.Type

export const CapabilityKind = Schema.Literals(["tool", "resource", "prompt", "hook", "skill"]).annotate({
  identifier: "Verification.CapabilityKind",
})
export type CapabilityKind = typeof CapabilityKind.Type

export const Capability = Schema.Struct({
  kind: CapabilityKind,
  name: Schema.String,
  available: Schema.Boolean,
}).annotate({ identifier: "Verification.Capability" })
export type Capability = typeof Capability.Type

export const ErrorCode = Schema.Literals([
  "MCP_NOT_CONFIGURED",
  "MCP_CONNECTION_FAILED",
  "MCP_AUTHENTICATION_REQUIRED",
  "MCP_NO_TOOLS",
  "MCP_TOOL_DISCOVERY_FAILED",
  "SKILL_NOT_REGISTERED",
  "SKILL_INVALID",
  "SKILL_MISSING_RESOURCES",
  "PLUGIN_NOT_ACTIVE",
  "PLUGIN_ACTIVATION_FAILED",
  "PLUGIN_CAPABILITIES_MISSING",
  "PERMISSION_DENIED",
]).annotate({ identifier: "Verification.ErrorCode" })
export type ErrorCode = typeof ErrorCode.Type

export const Report = Schema.Struct({
  kind: Kind,
  id: Schema.String,
  name: optional(Schema.String),
  installation: Installation,
  runtime: Runtime,
  outcome: Outcome,
  /** What the component actually exposes right now, not what its metadata claims. */
  capabilities: Schema.Array(Capability),
  authenticationRequired: Schema.Boolean,
  /** Names of missing configuration values; never values. */
  configurationRequired: Schema.Array(Schema.String),
  errors: Schema.Array(
    Schema.Struct({
      code: ErrorCode,
      message: Schema.String,
    }),
  ),
  restartRequired: Schema.Boolean,
  detail: optional(Schema.String),
}).annotate({ identifier: "Verification.Report" })
export type Report = typeof Report.Type
