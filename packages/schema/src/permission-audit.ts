export * as PermissionAudit from "./permission-audit.js"

import { Schema } from "effect"
import { ascending } from "./identifier.js"
import { ProjectID } from "./project-id.js"
import { SessionID } from "./session-id.js"
import { DateTimeUtcFromMillis, statics } from "./schema.js"
import { ApprovalMode, CriticalCategory } from "./permission.js"
import { Sandbox } from "./sandbox.js"

export const ID = Schema.String.check(Schema.isStartingWith("pau")).pipe(
  Schema.brand("PermissionAudit.ID"),
  Schema.annotate({ identifier: "PermissionAudit.ID" }),
  statics((schema) => ({ create: (id?: string) => schema.make(id ?? "pau_" + ascending()) })),
)
export type ID = typeof ID.Type

/** What the engine or the project policy decided about one operation. */
export const Decision = Schema.Literals([
  /** The operation stopped and waits for the user. */
  "approval_required",
  /** The operation may run: the user answered, or the project policy allowed it. */
  "allowed",
  "denied",
  "cancelled",
  "expired",
  /** Authorization refused the operation before it could start. */
  "blocked",
]).annotate({ identifier: "PermissionAudit.Decision" })
export type Decision = typeof Decision.Type

/** Whether the tool body actually ran. A decision is not an outcome. */
export const ExecutionStatus = Schema.Literals([
  "not_started",
  /**
   * The call started and no outcome was recorded. A process that died mid-call leaves the row here,
   * so the panel reports that much rather than inventing a result.
   */
  "running",
  "completed",
  "failed",
  /** The call ran but this record cannot say how it ended, or its outcome was lost. */
  "unknown",
]).annotate({ identifier: "PermissionAudit.ExecutionStatus" })
export type ExecutionStatus = typeof ExecutionStatus.Type

/**
 * Why the decision was made. Codes stay stable so the UI can explain a block without parsing text,
 * and so a record never has to carry the command, path, or arguments that caused it.
 */
export const ReasonCode = Schema.Literals([
  /** A critical action reached a policy that requires approval. */
  "approval_requested",
  "user_approved",
  "user_denied",
  "user_denied_with_feedback",
  /** The prompt went unanswered until it timed out. */
  "approval_expired",
  /** Shutdown, session end, or an interruption cancelled the prompt. */
  "approval_cancelled",
  /** The project policy allowed the operation without asking. */
  "policy_allowed",
  /** A previous "always" answer covers this exact operation, so no prompt was shown. */
  "saved_approval",
  /** The project's custom or allow/deny settings refused the operation. */
  "policy_denied",
  /** An agent or session rule denies this action or resource outright. */
  "explicit_deny",
  /** The approved operation changed before it ran. */
  "changed_after_approval",
  /** The project policy changed between the prompt and the execution. */
  "policy_changed",
  /** The session that asked is no longer available. */
  "session_unavailable",
  /** The project's sandbox mode refuses this capability whatever its approval policy says. */
  "mode_denied",
  /** The project's sandbox policy denies this capability. */
  "policy_denied",
  /** The project's sandbox policy asks before this capability is used. */
  "approval_required",
  /** The denial can be lifted for one session by consent, because the project is in elevated mode. */
  "elevation_required",
  /** The operation named no resource scope, so the sandbox cannot authorize it. */
  "missing_scope",
  /** The policy names a capability this build does not recognize. */
  "unknown_capability",
  /** The operation needs operating-system isolation this platform driver cannot provide. */
  "isolation_unsupported",
  /** The stored policy could not be read, so the project fell back to its most restrictive mode. */
  "invalid_policy",
]).annotate({ identifier: "PermissionAudit.ReasonCode" })
export type ReasonCode = typeof ReasonCode.Type

export const Info = Schema.Struct({
  id: ID,
  projectID: ProjectID,
  sessionID: SessionID,
  /** The approval request this record follows, when the operation was prompted. */
  requestID: Schema.String.pipe(Schema.optional),
  /** The tool call the record belongs to, so an outcome can be matched to its decision. */
  toolCallID: Schema.String.pipe(Schema.optional),
  /** The tool action that was asked for, e.g. `shell` or `browser.sensitive`. */
  action: Schema.String,
  /** The most consequential category the classifier found; absent when nothing was classified. */
  category: CriticalCategory.pipe(Schema.optional),
  /** The project policy that decided; absent when an explicit rule answered instead. */
  mode: ApprovalMode.pipe(Schema.optional),
  /** The revision of that policy, so a decision can be read against the exact settings it saw. */
  policyRevision: Schema.Int.pipe(Schema.optional),
  /** The sandbox capability the decision concerned, when the sandbox judged the operation. */
  capability: Sandbox.Capability.pipe(Schema.optional),
  /** How the decision was backed: the policy alone, verified isolation, or neither. */
  enforcement: Sandbox.Enforcement.pipe(Schema.optional),
  /** The sandbox policy revision the evaluation read. */
  sandboxRevision: Schema.Int.pipe(Schema.optional),
  decision: Decision,
  execution: ExecutionStatus,
  reason: ReasonCode,
  time: Schema.Struct({
    created: DateTimeUtcFromMillis,
    updated: DateTimeUtcFromMillis,
  }),
}).annotate({ identifier: "PermissionAudit.Info" })
export interface Info extends Schema.Schema.Type<typeof Info> {}
