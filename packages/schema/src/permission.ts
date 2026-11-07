export * as Permission from "./permission.js"

import { Schema } from "effect"
import { optional } from "./schema.js"
import { ephemeral, inventory } from "./event.js"
import { ascending } from "./identifier.js"
import { SessionID } from "./session-id.js"
import { statics } from "./schema.js"

export const ID = Schema.String.check(Schema.isStartingWith("per")).pipe(
  Schema.brand("Permission.ID"),
  Schema.annotate({ identifier: "Permission.ID" }),
  statics((schema) => ({ create: (id?: string) => schema.make(id ?? "per_" + ascending()) })),
)
export type ID = typeof ID.Type

export const Source = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("tool"),
    messageID: Schema.String,
    id: Schema.String,
  }),
]).annotate({ identifier: "Permission.Source" })
export type Source = typeof Source.Type

const RequestFields = {
  sessionID: SessionID,
  action: Schema.String,
  resources: Schema.Array(Schema.String),
  save: Schema.Array(Schema.String).pipe(optional),
  metadata: Schema.Record(Schema.String, Schema.Unknown).pipe(optional),
  source: Source.pipe(optional),
  message: Schema.String.pipe(optional),
}

export const Request = Schema.Struct({
  id: ID,
  ...RequestFields,
}).annotate({ identifier: "Permission.Request" })
export interface Request extends Schema.Schema.Type<typeof Request> {}

export const Reply = Schema.Literals(["once", "always", "reject"]).annotate({ identifier: "Permission.Reply" })
export type Reply = typeof Reply.Type

/** How a project answers critical actions that are not otherwise denied. */
export const ApprovalMode = Schema.Literals(["ask", "allow", "custom"]).annotate({
  identifier: "Permission.ApprovalMode",
})
export type ApprovalMode = typeof ApprovalMode.Type

/** A project answer for one critical-action category. */
export const CategoryPermission = Schema.Literals(["ask", "allow", "deny"]).annotate({
  identifier: "Permission.CategoryPermission",
})
export type CategoryPermission = typeof CategoryPermission.Type

/**
 * How consequential one operation is. Risk is deterministic and backend-owned: it is shown to the user,
 * audited with the decision it led to, and it caps what an approval may store. It never replaces a
 * permission rule or the sandbox, and no model output can raise or lower it.
 */
export const Risk = Schema.Literals(["low", "medium", "high", "critical"]).annotate({
  identifier: "Permission.Risk",
})
export type Risk = typeof Risk.Type

export const CriticalCategories = [
  "file_delete",
  "folder_delete",
  "bulk_delete",
  "sensitive_overwrite",
  "destructive_git",
  "destructive_shell",
  "database_change",
  "project_worktree_delete",
  "mcp_operation",
  "external_cli_operation",
  "browser_action",
  "security_credential_change",
  "extension.install",
  "extension.uninstall",
  "extension.update",
  "extension.source",
  "extension.execute",
  "extension.dependencies",
  "extension.credentials",
  "extension.submodules",
] as const
export const CriticalCategory = Schema.Literals(CriticalCategories).annotate({
  identifier: "Permission.CriticalCategory",
})
export type CriticalCategory = typeof CriticalCategory.Type

/**
 * Ordered from the most consequential, so a prompt, a record, or a log line that can name only one
 * category names the worst the operation does rather than whichever the classifier happened to find
 * first.
 */
export const severity: readonly CriticalCategory[] = [
  "project_worktree_delete",
  "bulk_delete",
  "folder_delete",
  "file_delete",
  "sensitive_overwrite",
  "security_credential_change",
  "extension.credentials",
  "extension.execute",
  "extension.submodules",
  "extension.dependencies",
  "extension.install",
  "extension.update",
  "extension.uninstall",
  "extension.source",
  "destructive_git",
  "database_change",
  "destructive_shell",
  "mcp_operation",
  "external_cli_operation",
  "browser_action",
]

/** The worst category in a classification, if it found any. */
export function mostSevere(categories: ReadonlyArray<CriticalCategory>) {
  return severity.find((category) => categories.includes(category))
}

/** Per-category overrides. Absent categories use the mode's answer. */
export const ApprovalCategories = Schema.Struct({
  file_delete: Schema.optional(CategoryPermission),
  folder_delete: Schema.optional(CategoryPermission),
  bulk_delete: Schema.optional(CategoryPermission),
  sensitive_overwrite: Schema.optional(CategoryPermission),
  destructive_git: Schema.optional(CategoryPermission),
  destructive_shell: Schema.optional(CategoryPermission),
  database_change: Schema.optional(CategoryPermission),
  project_worktree_delete: Schema.optional(CategoryPermission),
  mcp_operation: Schema.optional(CategoryPermission),
  external_cli_operation: Schema.optional(CategoryPermission),
  browser_action: Schema.optional(CategoryPermission),
  security_credential_change: Schema.optional(CategoryPermission),
  "extension.install": Schema.optional(CategoryPermission),
  "extension.uninstall": Schema.optional(CategoryPermission),
  "extension.update": Schema.optional(CategoryPermission),
  "extension.source": Schema.optional(CategoryPermission),
  "extension.execute": Schema.optional(CategoryPermission),
  "extension.dependencies": Schema.optional(CategoryPermission),
  "extension.credentials": Schema.optional(CategoryPermission),
  "extension.submodules": Schema.optional(CategoryPermission),
}).annotate({ identifier: "Permission.ApprovalCategories" })
export type ApprovalCategories = typeof ApprovalCategories.Type

export const ApprovalSettings = Schema.Struct({
  mode: ApprovalMode,
  categories: ApprovalCategories,
}).annotate({ identifier: "Permission.ApprovalSettings" })
export interface ApprovalSettings extends Schema.Schema.Type<typeof ApprovalSettings> {}

/**
 * The stored policy together with the revision it was read at. Every stored change bumps the
 * revision, so a writer can say which policy its edit was based on and be refused when the project
 * has moved on. A project with no stored policy is revision 1.
 */
export const ApprovalPolicy = Schema.Struct({
  ...ApprovalSettings.fields,
  revision: Schema.Int,
}).annotate({ identifier: "Permission.ApprovalPolicy" })
export interface ApprovalPolicy extends Schema.Schema.Type<typeof ApprovalPolicy> {}

/** What a settings page sends; `expectedRevision` makes the write conditional on what it read. */
export const ApprovalUpdate = Schema.Struct({
  ...ApprovalSettings.fields,
  expectedRevision: Schema.Int.pipe(optional),
}).annotate({ identifier: "Permission.ApprovalUpdate" })
export type ApprovalUpdate = typeof ApprovalUpdate.Type

/** Existing projects and invalid stored values resolve to asking before critical actions. */
export const ApprovalDefault: ApprovalSettings = { mode: "ask", categories: {} }

/** The revision of a project that has never stored a policy, and of invalid stored values. */
export const ApprovalDefaultRevision = 1

const Asked = ephemeral({ type: "permission.asked", schema: Request.fields })
const Replied = ephemeral({
  type: "permission.replied",
  schema: {
    sessionID: SessionID,
    requestID: ID,
    reply: Reply,
  },
})
// Records that a project's approval policy decided a critical action. It deliberately omits the
// requested resources and tool arguments: the audit trail must not copy commands or file paths.
const Decided = ephemeral({
  type: "permission.decided",
  schema: {
    sessionID: SessionID,
    action: Schema.String,
    categories: Schema.Array(CriticalCategory),
    effect: CategoryPermission,
    mode: ApprovalMode,
  },
})
export const Event = { Asked, Replied, Decided, Definitions: inventory(Asked, Replied, Decided) }

export const Effect = Schema.Literals(["allow", "deny", "ask"]).annotate({ identifier: "Permission.Effect" })
export type Effect = typeof Effect.Type

export interface Rule extends Schema.Schema.Type<typeof Rule> {}
export const Rule = Schema.Struct({
  action: Schema.String,
  resource: Schema.String,
  effect: Effect,
}).annotate({ identifier: "Permission.Rule" })

export const Ruleset = Schema.Array(Rule).annotate({ identifier: "Permission.Ruleset" })
export type Ruleset = typeof Ruleset.Type
