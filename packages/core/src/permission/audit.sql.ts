import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { PermissionAudit } from "@openbots/schema/permission-audit"
import type { Project } from "@openbots/schema/project"
import type { Session } from "@openbots/schema/session"
import { Timestamps } from "../database/schema.sql.js"

/**
 * One permission decision per row, with the outcome of the execution that followed it. Only the
 * action name and the classified category are stored: the command, path, prompt, and arguments stay
 * out of the table, so reading history never exposes what a project was working on.
 */
export const PermissionAuditTable = sqliteTable(
  "permission_audit",
  {
    id: text().$type<PermissionAudit.ID>().primaryKey(),
    /** The project scope that decided, as for `project_approval`: a ProjectV2 ID or a directory project ID. */
    project_id: text().$type<Project.ID>().notNull(),
    session_id: text().$type<Session.ID>().notNull(),
    request_id: text(),
    tool_call_id: text(),
    action: text().notNull(),
    category: text().$type<PermissionAudit.Info["category"]>(),
    mode: text().$type<NonNullable<PermissionAudit.Info["mode"]>>(),
    policy_revision: integer(),
    /** The sandbox capability the decision concerned, when the sandbox judged the operation. */
    capability: text().$type<PermissionAudit.Info["capability"]>(),
    /** How the decision was backed. A row never claims isolation that no driver provided. */
    enforcement: text().$type<PermissionAudit.Info["enforcement"]>(),
    /** The sandbox policy revision the evaluation read. */
    sandbox_revision: integer(),
    decision: text().$type<PermissionAudit.Info["decision"]>().notNull(),
    execution: text().$type<PermissionAudit.Info["execution"]>().notNull(),
    reason: text().$type<PermissionAudit.Info["reason"]>().notNull(),
    ...Timestamps,
  },
  (table) => [
    index("permission_audit_project_time_idx").on(table.project_id, table.time_created),
    index("permission_audit_session_call_idx").on(table.session_id, table.tool_call_id),
  ],
)
