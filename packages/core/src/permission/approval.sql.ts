import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { Project } from "@openbots/schema/project"
import type { Permission } from "@openbots/schema/permission"
import { Timestamps } from "../database/schema.sql.js"

/**
 * One approval policy per project scope. The key is the project's own identity: its ProjectV2 ID when
 * the project has one, otherwise the directory-based project ID a session resolves to. A project with
 * no source folder has no `project` row, so this column cannot reference that table.
 */
export const ProjectApprovalTable = sqliteTable("project_approval", {
  project_id: text().$type<Project.ID>().primaryKey(),
  mode: text().$type<Permission.ApprovalMode>().notNull().default("ask"),
  categories: text({ mode: "json" }).$type<Permission.ApprovalCategories>(),
  /** Bumped by every stored change, so a stale writer can be refused instead of winning. */
  revision: integer().notNull().default(1),
  ...Timestamps,
})
