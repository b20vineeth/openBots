import { index, integer, sqliteTable, text } from "drizzle-orm/sqlite-core"
import { absoluteArrayColumn, nullableAbsoluteColumn } from "../database/path.js"
import { Timestamps } from "../database/schema.sql.js"
import { ProjectV2Schema } from "./schema.js"

export const ProjectV2Table = sqliteTable(
  "project_v2",
  {
    id: text().$type<ProjectV2Schema.ID>().primaryKey(),
    name: text().notNull(),
    description: text(),
    instructions: text(),
    icon: text(),
    color: text(),
    roots: absoluteArrayColumn().notNull(),
    default_root: nullableAbsoluteColumn(),
    preferences: text({ mode: "json" }).$type<ProjectV2Schema.Preferences>(),
    is_pinned: integer({ mode: "boolean" }).notNull().default(false),
    ...Timestamps,
    time_active: integer()
      .notNull()
      .default(0)
      .$defaultFn(() => Date.now()),
    time_archived: integer(),
  },
  (table) => [
    index("project_v2_time_active_idx").on(table.time_active),
    index("project_v2_time_archived_idx").on(table.time_archived),
    index("project_v2_is_pinned_idx").on(table.is_pinned),
  ],
)
