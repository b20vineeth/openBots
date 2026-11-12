import { index, integer, sqliteTable, text, uniqueIndex } from "drizzle-orm/sqlite-core"
import type { Agent } from "@openbots/schema/agent"
import type { Model } from "@openbots/schema/model"
import type { ProjectV2 } from "@openbots/schema/project-v2"
import type { Schedule } from "@openbots/schema/schedule"
import { Timestamps } from "../database/schema.sql.js"
import { ProjectV2Table } from "../project-v2/sql.js"

/** A saved schedule. `next_run_at` is the durable due time, so restarts resume the same plan. */
export const ScheduleTable = sqliteTable(
  "schedule",
  {
    id: text().$type<Schedule.ID>().primaryKey(),
    title: text().notNull(),
    prompt: text().notNull(),
    agent: text().$type<Agent.ID>(),
    model: text({ mode: "json" }).$type<Model.Ref>(),
    project_v2_id: text()
      .$type<ProjectV2.ID>()
      .references(() => ProjectV2Table.id, { onDelete: "set null" }),
    kind: text().$type<Schedule.Kind>().notNull(),
    at: integer(),
    every_minutes: integer(),
    cron: text(),
    timezone: text().notNull(),
    enabled: integer({ mode: "boolean" }).notNull().default(true),
    paused: integer({ mode: "boolean" }).notNull().default(false),
    next_run_at: integer(),
    last_run_at: integer(),
    session_id: text(),
    ...Timestamps,
  },
  (table) => [
    index("schedule_next_run_idx").on(table.next_run_at),
    index("schedule_project_idx").on(table.project_v2_id),
  ],
)

/**
 * One execution attempt.
 *
 * The unique `(schedule_id, slot)` key is the duplicate-execution guard: a slot can be claimed
 * once, so two ticks, two processes, or a restart cannot run the same due time twice.
 */
export const ScheduleRunTable = sqliteTable(
  "schedule_run",
  {
    id: text().$type<Schedule.RunID>().primaryKey(),
    schedule_id: text()
      .$type<Schedule.ID>()
      .notNull()
      .references(() => ScheduleTable.id, { onDelete: "cascade" }),
    trigger: text().$type<Schedule.RunTrigger>().notNull(),
    status: text().$type<Schedule.RunStatus>().notNull(),
    slot: integer().notNull(),
    attempt: integer().notNull().default(0),
    session_id: text(),
    error: text(),
    time_started: integer().notNull(),
    time_completed: integer(),
  },
  (table) => [
    uniqueIndex("schedule_run_slot_idx").on(table.schedule_id, table.slot),
    index("schedule_run_started_idx").on(table.schedule_id, table.time_started),
  ],
)
