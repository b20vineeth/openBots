import { integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import type { Project } from "@openbots/schema/project"
import type { Sandbox } from "@openbots/schema/sandbox"
import { Timestamps } from "../database/schema.sql.js"

/**
 * One sandbox policy per project scope. The key is the project's own identity, exactly as the
 * approval policy is keyed, so a project that has no source folder still has a policy of its own.
 */
export const SandboxPolicyTable = sqliteTable("sandbox_policy", {
  project_id: text().$type<Project.ID>().primaryKey(),
  mode: text().$type<Sandbox.Mode>().notNull().default("standard"),
  capabilities: text({ mode: "json" }).$type<Sandbox.CapabilityAnswers>(),
  /** Bumped by every stored change, so a stale writer can be refused instead of winning. */
  revision: integer().notNull().default(1),
  ...Timestamps,
})
