import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { Project } from "@openbots/schema/project"
import type { Permission } from "@openbots/schema/permission"
import { Timestamps } from "../database/schema.sql.js"
import { ProjectTable } from "../project/sql.js"

/** One approval policy per directory-based project; worktrees resolve to the same project row. */
export const ProjectApprovalTable = sqliteTable("project_approval", {
  project_id: text()
    .$type<Project.ID>()
    .primaryKey()
    .references(() => ProjectTable.id, { onDelete: "cascade" }),
  mode: text().$type<Permission.ApprovalMode>().notNull().default("ask"),
  categories: text({ mode: "json" }).$type<Permission.ApprovalCategories>(),
  /** Bumped by every stored change, so a stale writer can be refused instead of winning. */
  revision: integer().notNull().default(1),
  ...Timestamps,
})
