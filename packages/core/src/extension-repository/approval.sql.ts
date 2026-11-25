import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { ExtensionApproval } from "@openbots/schema/extension-approval"
import { Timestamps } from "../database/schema.sql.js"

/**
 * One server-issued approval per row. The fingerprint is what an operation is checked against, so a
 * modified request cannot reuse the record; `consumed_at` makes the record single-use.
 */
export const ExtensionApprovalTable = sqliteTable(
  "extension_approval",
  {
    id: text().primaryKey(),
    operation: text().$type<ExtensionApproval.Operation>().notNull(),
    kind: text().$type<ExtensionApproval.Kind>().notNull(),
    target: text().notNull(),
    scope: text({ mode: "json" }).$type<ExtensionApproval.Scope>().notNull(),
    source: text().notNull(),
    version: text(),
    commit_sha: text(),
    digest: text(),
    permissions: text({ mode: "json" }).$type<readonly string[]>().notNull(),
    dependencies: text({ mode: "json" }).$type<readonly string[]>().notNull(),
    scripts: text({ mode: "json" }).$type<readonly string[]>().notNull(),
    credentials: text({ mode: "json" }).$type<readonly string[]>().notNull(),
    fingerprint: text().notNull(),
    status: text().$type<ExtensionApproval.Status>().notNull(),
    /** The project the request was made from; never a foreign key, because a global operation has none. */
    project_id: text(),
    requested_by: text().notNull(),
    requested_at: integer().notNull(),
    expires_at: integer().notNull(),
    decided_by: text(),
    decided_at: integer(),
    consumed_at: integer(),
    reason: text(),
    ...Timestamps,
  },
  (table) => [
    index("extension_approval_status_time_idx").on(table.status, table.requested_at),
    index("extension_approval_project_idx").on(table.project_id, table.requested_at),
  ],
)

/** Durable, bounded, secret-free evidence of what was approved and what followed. */
export const ExtensionAuditTable = sqliteTable(
  "extension_audit",
  {
    id: text().primaryKey(),
    event: text().$type<ExtensionApproval.Event>().notNull(),
    operation: text().$type<ExtensionApproval.Operation>(),
    kind: text().$type<ExtensionApproval.Kind>(),
    target: text(),
    project_id: text(),
    actor: text().notNull(),
    outcome: text().notNull(),
    detail: text(),
    time_created: integer().notNull(),
  },
  (table) => [index("extension_audit_time_idx").on(table.time_created)],
)
