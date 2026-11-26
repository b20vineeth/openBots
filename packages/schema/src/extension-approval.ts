export * as ExtensionApproval from "./extension-approval.js"

import { Schema } from "effect"
import { ascending } from "./identifier.js"
import { optional, statics } from "./schema.js"

/**
 * One backend-owned record of a person consenting to install, update or remove an extension. The
 * caller never supplies the decision itself: it names a record the server created, and the server
 * verifies that the record still describes exactly the operation being performed.
 */
export const ID = Schema.String.check(Schema.isStartingWith("eax")).pipe(
  Schema.brand("ExtensionApproval.ID"),
  Schema.annotate({ identifier: "ExtensionApproval.ID" }),
  statics((schema) => ({ create: (id?: string) => schema.make(id ?? "eax_" + ascending()) })),
)
export type ID = typeof ID.Type

export const Operation = Schema.Literals(["install", "update", "uninstall", "enable", "disable", "configure"]).annotate({
  identifier: "ExtensionApproval.Operation",
})
export type Operation = typeof Operation.Type

export const Kind = Schema.Literals(["plugin", "skill", "mcp"]).annotate({
  identifier: "ExtensionApproval.Kind",
})
export type Kind = typeof Kind.Type

/**
 * Plugins are configured once per installation, so their approval is global; a skill lives in a
 * project or the global skill root, so its approval names the scope it may be used in.
 */
export const Scope = Schema.Union([
  Schema.Struct({ type: Schema.Literal("global") }),
  Schema.Struct({ type: Schema.Literal("project"), projectID: Schema.String }),
]).annotate({ identifier: "ExtensionApproval.Scope" })
export type Scope = typeof Scope.Type

export const Status = Schema.Literals(["pending", "approved", "denied", "cancelled", "expired", "consumed"]).annotate({
  identifier: "ExtensionApproval.Status",
})
export type Status = typeof Status.Type

/**
 * Everything the decision is bound to. A change to any field changes the fingerprint, so an
 * approval for one source, version, commit, permission set or dependency list cannot authorize
 * another. Names only: no option values, commands, or credentials are part of it.
 */
export const Request = Schema.Struct({
  operation: Operation,
  kind: Kind,
  /** The package spec, folder path, or skill name the operation acts on. */
  target: Schema.String,
  scope: Scope,
  /** The credential-free source: a registry spec, a repository URL, or a local folder. */
  source: Schema.String,
  version: optional(Schema.String),
  /** The immutable commit the operation would use, when the source is a Git repository. */
  commit: optional(Schema.String),
  /** The package digest, when the catalog or repository published one. */
  digest: optional(Schema.String),
  /** The permission categories the operation would receive. */
  permissions: Schema.Array(Schema.String),
  dependencies: Schema.Array(Schema.String),
  /** Install-time scripts that would run, by name. */
  scripts: Schema.Array(Schema.String),
  /** Credential names the extension would receive; values never appear here. */
  credentials: Schema.Array(Schema.String),
}).annotate({ identifier: "ExtensionApproval.Request" })
export type Request = typeof Request.Type

/**
 * JSON with sorted keys, so two descriptions of the same operation hash identically.
 *
 * The fingerprint of a request is the sha256 of this string. It lives here, beside the request it
 * covers, because both the server and the protected approval surface must compute the same value
 * from the record they hold: the surface displays only the operation whose hash it could reproduce.
 */
export function canonical(value: unknown): string {
  if (value === undefined || value === null) return "null"
  if (typeof value === "number" || typeof value === "boolean") return String(value)
  if (typeof value === "string") return JSON.stringify(value)
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, entry]) => entry !== undefined)
      .sort(([left], [right]) => (left < right ? -1 : left > right ? 1 : 0))
    return `{${entries.map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`).join(",")}}`
  }
  return JSON.stringify(String(value))
}

export const View = Schema.Struct({
  /** Plain string in the response contract: the brand is an internal identifier, not a wire format. */
  id: Schema.String,
  status: Status,
  request: Request,
  /** sha256 over the canonical request; the value the operation is checked against. */
  fingerprint: Schema.String,
  requestedBy: Schema.String,
  requestedAt: Schema.Finite,
  expiresAt: Schema.Finite,
  decidedBy: optional(Schema.String),
  decidedAt: optional(Schema.Finite),
  consumedAt: optional(Schema.Finite),
  reason: optional(Schema.String),
}).annotate({ identifier: "ExtensionApproval.View" })
export type View = typeof View.Type

export const Decision = Schema.Literals(["approve", "deny"]).annotate({
  identifier: "ExtensionApproval.Decision",
})
export type Decision = typeof Decision.Type

/**
 * Proof that a person answered, produced by the protected approval surface outside the server
 * process. Only the signature crosses the API: the private key stays with the surface that showed
 * the confirmation, so a caller that merely holds the owner password cannot mint one.
 */
export const Proof = Schema.Struct({
  /** Base64url Ed25519 signature over the canonical decision message the server verifies. */
  signature: Schema.String,
  signedAt: Schema.Finite,
}).annotate({ identifier: "ExtensionApproval.Proof" })
export type Proof = typeof Proof.Type

export const DecideInput = Schema.Struct({
  decision: Decision,
  reason: optional(Schema.String),
  proof: optional(Proof),
}).annotate({ identifier: "ExtensionApproval.DecideInput" })
export type DecideInput = typeof DecideInput.Type

export const ErrorCode = Schema.Literals([
  "NOT_FOUND",
  "NOT_APPROVED",
  "EXPIRED",
  "CONSUMED",
  "CHANGED",
  "PROJECT_MISMATCH",
  "FORBIDDEN",
]).annotate({ identifier: "ExtensionApproval.ErrorCode" })
export type ErrorCode = typeof ErrorCode.Type

/** Security-relevant extension events. Names and outcomes only, never content or secrets. */
export const Event = Schema.Literals([
  "installation.requested",
  "approval.requested",
  "approval.granted",
  "approval.denied",
  "approval.expired",
  "approval.cancelled",
  "approval.consumed",
  "installation.started",
  "installation.completed",
  "installation.failed",
  "permissions.changed",
  "update.requested",
  "extension.enabled",
  "extension.disabled",
  "extension.removed",
  "access.denied",
]).annotate({ identifier: "ExtensionApproval.Event" })
export type Event = typeof Event.Type

export const AuditEvent = Schema.Struct({
  id: Schema.String,
  event: Event,
  operation: optional(Operation),
  kind: optional(Kind),
  target: optional(Schema.String),
  /** The project context the operation was performed in, when there was one. */
  projectID: optional(Schema.String),
  actor: Schema.String,
  outcome: Schema.String,
  /** A credential-free explanation; sanitized before it is stored. */
  detail: optional(Schema.String),
  at: Schema.Finite,
}).annotate({ identifier: "ExtensionApproval.AuditEvent" })
export type AuditEvent = typeof AuditEvent.Type
