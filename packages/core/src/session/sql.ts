import { sqliteTable, text, integer, index, primaryKey, real, uniqueIndex } from "drizzle-orm/sqlite-core"
import { sql } from "drizzle-orm"
import { directoryColumn, pathColumn } from "../database/path.js"
import { ProjectTable } from "../project/sql.js"
import { ProjectV2Table } from "../project-v2/sql.js"
import type { ProjectV2 } from "@openbots/schema/project-v2"
import type { SessionMessage } from "./message.js"
import type { SessionInbox } from "./inbox.js"
import type { Agent } from "@openbots/schema/agent"
import type { FileDiff } from "@openbots/schema/file-diff"
import type { Permission } from "@openbots/schema/permission"
import type { Project } from "@openbots/schema/project"
import type { SessionSchema } from "./schema.js"
import type { Workspace } from "@openbots/schema/workspace"
import { Timestamps } from "../database/schema.sql.js"
import type { Instruction } from "@openbots/schema/instruction"
import type { Session } from "@openbots/schema/session"
import type { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskPlanRevision } from "@openbots/schema/task-plan-revision"
import type { TaskHistory } from "@openbots/schema/task-history"
import type { TaskResult } from "@openbots/schema/task-result"
import type { CompactionPayload, MovePayload, SyntheticPayload, UserPayload } from "@openbots/schema/session-inbox"
import type { RevertUndo, RevertV1 } from "@openbots/schema/session-revert"
import type { Schema } from "effect"

type DistributiveOmit<T, K extends PropertyKey> = T extends unknown ? Omit<T, K> : never
type SessionMessageData = DistributiveOmit<(typeof SessionMessage.Info)["Encoded"], "type" | "id">

export const SessionTable = sqliteTable(
  "session_v2",
  {
    id: text().$type<SessionSchema.ID>().primaryKey(),
    project_id: text()
      .$type<Project.ID>()
      .notNull()
      .references(() => ProjectTable.id, { onDelete: "cascade" }),
    project_v2_id: text()
      .$type<ProjectV2.ID>()
      .references(() => ProjectV2Table.id, { onDelete: "set null" }),
    workspace_id: text().$type<Workspace.ID>(),
    parent_id: text().$type<SessionSchema.ID>(),
    fork_session_id: text().$type<SessionSchema.ID>(),
    fork_boundary: text({ mode: "json" }).$type<Session.ForkBoundary>(),
    slug: text().notNull(),
    directory: directoryColumn().notNull(),
    path: pathColumn(),
    title: text(),
    version: text().notNull(),
    share_url: text(),
    summary_additions: integer(),
    summary_deletions: integer(),
    summary_files: integer(),
    summary_diffs: text({ mode: "json" }).$type<FileDiff.LegacyInfo[]>(),
    metadata: text({ mode: "json" }).$type<Session.Metadata>(),
    cost: real().notNull().default(0),
    tokens_input: integer().notNull().default(0),
    tokens_output: integer().notNull().default(0),
    tokens_reasoning: integer().notNull().default(0),
    tokens_cache_read: integer().notNull().default(0),
    tokens_cache_write: integer().notNull().default(0),
    revert: text({ mode: "json" }).$type<Session.Revert | RevertV1>(),
    permission: text({ mode: "json" }).$type<Permission.Ruleset>(),
    agent: text().$type<Agent.ID>(),
    model: text({ mode: "json" }).$type<{
      id: string
      providerID: string
      variant?: string
    }>(),
    ...Timestamps,
    time_idle: integer(),
    time_viewed: integer(),
    idle_outcome: text().$type<NonNullable<Session.Info["outcome"]>>(),
    time_compacting: integer(),
    time_archived: integer(),
    /** The execution claim timestamp (historical column name; see SessionStore.claim). */
    time_suspended: integer(),
    resume_attempts: integer().notNull().default(0),
    queue_held: integer({ mode: "boolean" }).notNull().default(false),
  },
  (table) => [
    index("session_v2_project_idx").on(table.project_id),
    index("session_v2_project_v2_idx").on(table.project_v2_id),
    index("session_v2_workspace_idx").on(table.workspace_id),
    index("session_v2_parent_idx").on(table.parent_id),
    index("session_v2_time_suspended_idx")
      .on(table.time_suspended)
      .where(sql`${table.time_suspended} is not null`),
  ],
)

export const SessionRevertUndoTable = sqliteTable("session_revert_undo", {
  session_id: text()
    .$type<SessionSchema.ID>()
    .primaryKey()
    .references(() => SessionTable.id, { onDelete: "cascade" }),
  data: text({ mode: "json" }).notNull().$type<RevertUndo>(),
  time_created: integer().notNull(),
})

export const SessionMessageTable = sqliteTable(
  "session_message",
  {
    id: text().$type<SessionMessage.ID>().primaryKey(),
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    type: text().$type<SessionMessage.Type>().notNull(),
    seq: integer().notNull(),
    ...Timestamps,
    data: text({ mode: "json" }).notNull().$type<SessionMessageData>(),
  },
  (table) => [
    uniqueIndex("session_message_session_seq_idx").on(table.session_id, table.seq),
    index("session_message_session_type_seq_idx").on(table.session_id, table.type, table.seq),
    index("session_message_session_time_created_id_idx").on(table.session_id, table.time_created, table.id),
    index("session_message_time_created_idx").on(table.time_created),
  ],
)

export const SessionPendingTable = sqliteTable(
  "session_pending",
  {
    id: text().$type<SessionMessage.ID>().primaryKey(),
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    type: text().$type<SessionInbox.Info["type"]>().notNull(),
    data: text({ mode: "json" }).$type<UserPayload | SyntheticPayload | Record<string, never>>().notNull(),
    delivery: text().$type<SessionInbox.Delivery>(),
    admitted_seq: integer().notNull(),
    time_created: integer()
      .notNull()
      .$default(() => Date.now()),
  },
  (table) => [
    index("session_pending_session_delivery_seq_idx").on(table.session_id, table.delivery, table.admitted_seq),
    uniqueIndex("session_pending_session_compaction_idx")
      .on(table.session_id)
      .where(sql`${table.type} = 'compaction'`),
    uniqueIndex("session_pending_session_admitted_seq_idx").on(table.session_id, table.admitted_seq),
  ],
)

export const SessionInboxTable = sqliteTable(
  "session_inbox",
  {
    id: text().$type<SessionMessage.ID>().primaryKey(),
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    type: text().$type<SessionInbox.Info["type"]>().notNull(),
    payload: text({ mode: "json" }).$type<UserPayload | SyntheticPayload | CompactionPayload | MovePayload>().notNull(),
    delivery: text().$type<SessionInbox.Delivery>().notNull(),
    enqueued_seq: integer().notNull(),
    time_created: integer()
      .notNull()
      .$default(() => Date.now()),
  },
  (table) => [
    index("session_inbox_session_delivery_seq_idx").on(table.session_id, table.delivery, table.enqueued_seq),
    uniqueIndex("session_inbox_session_enqueued_seq_idx").on(table.session_id, table.enqueued_seq),
  ],
)

export const InstructionEntryTable = sqliteTable(
  "instruction_entry",
  {
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    key: text().notNull(),
    value: text({ mode: "json" }).$type<Schema.Json>(),
    removed: integer({ mode: "boolean" }).notNull().default(false),
    ...Timestamps,
  },
  (table) => [primaryKey({ columns: [table.session_id, table.key] })],
)

export const InstructionBlobTable = sqliteTable("instruction_blob", {
  hash: text().$type<Instruction.Hash>().primaryKey(),
  value: text({ mode: "json" }).$type<Schema.Json>(),
})

export const InstructionStateTable = sqliteTable("instruction_state", {
  session_id: text()
    .$type<SessionSchema.ID>()
    .primaryKey()
    .references(() => SessionTable.id, { onDelete: "cascade" }),
  epoch_start: integer().notNull(),
  through_seq: integer().notNull(),
  initial_values: text({ mode: "json" }).notNull().$type<Instruction.Values>(),
  current_values: text({ mode: "json" }).notNull().$type<Instruction.Values>(),
})

/**
 * One persisted task plan. A plan belongs to the Session that asked for it and disappears with
 * it, so no plan outlives the conversation it answers.
 *
 * `status` is folded from the plan's tasks by the projector, the only writer of these tables.
 */
export const SessionTaskPlanTable = sqliteTable(
  "session_task_plan",
  {
    id: text().$type<TaskPlan.ID>().primaryKey(),
    session_id: text()
      .$type<SessionSchema.ID>()
      .notNull()
      .references(() => SessionTable.id, { onDelete: "cascade" }),
    request: text().notNull(),
    status: text().$type<TaskPlan.PlanStatus>().notNull(),
    /** Persisted pause intent, so a restart does not quietly resume a plan a person stopped. */
    paused: integer({ mode: "boolean" }).notNull().default(false),
    ...Timestamps,
  },
  (table) => [
    index("session_task_plan_session_idx").on(table.session_id, table.time_created),
    index("session_task_plan_status_idx").on(table.status),
  ],
)

/**
 * One task of a persisted plan. Identity, ordering, assignment and the last recorded state live
 * here; dependencies live in `session_task_edge` so the graph can be rebuilt without parsing
 * task rows.
 */
export const SessionTaskTable = sqliteTable(
  "session_task",
  {
    id: text().$type<TaskPlan.TaskID>().primaryKey(),
    plan_id: text()
      .$type<TaskPlan.ID>()
      .notNull()
      .references(() => SessionTaskPlanTable.id, { onDelete: "cascade" }),
    /** Set only when this task was split out of another task in the same plan. */
    parent_id: text().$type<TaskPlan.TaskID>(),
    /** Position in the plan's declared order, so a restored graph keeps its order. */
    position: integer().notNull(),
    description: text().notNull(),
    objective: text().notNull(),
    type: text().$type<TaskPlan.Type>().notNull(),
    status: text().$type<TaskPlan.Status>().notNull(),
    agent: text().$type<Agent.ID>().notNull(),
    /** What the task does to the workspace, derived when the plan was persisted. */
    mutation: text().$type<TaskPlan.Mutation>().notNull(),
    access: text().$type<TaskPlan.Access>().notNull(),
    capabilities: text({ mode: "json" }).$type<readonly string[]>().notNull(),
    expected_output: text().notNull(),
    /** What makes the task verifiably done, as the plan stated it before running. */
    acceptance: text(),
    /** Lower runs first among tasks that become ready together. */
    priority: integer().notNull().default(0),
    cost: text({ mode: "json" }).$type<TaskPlan.Cost>(),
    attempts: integer().notNull().default(0),
    /** Why the task is where it is, e.g. the dependency that blocked it. */
    reason: text(),
    error: text(),
    /** The bounded result envelope, including the child Session it points at. */
    result: text({ mode: "json" }).$type<TaskResult.Result>(),
    task_session_id: text().$type<SessionSchema.ID>(),
    time_started: integer(),
    time_completed: integer(),
    ...Timestamps,
  },
  (table) => [
    index("session_task_plan_position_idx").on(table.plan_id, table.position),
    index("session_task_status_idx").on(table.plan_id, table.status),
    index("session_task_parent_idx").on(table.parent_id),
  ],
)

/** One dependency edge: `task_id` waits for `depends_on` to complete. */
export const SessionTaskEdgeTable = sqliteTable(
  "session_task_edge",
  {
    plan_id: text()
      .$type<TaskPlan.ID>()
      .notNull()
      .references(() => SessionTaskPlanTable.id, { onDelete: "cascade" }),
    task_id: text()
      .$type<TaskPlan.TaskID>()
      .notNull()
      .references(() => SessionTaskTable.id, { onDelete: "cascade" }),
    depends_on: text()
      .$type<TaskPlan.TaskID>()
      .notNull()
      .references(() => SessionTaskTable.id, { onDelete: "cascade" }),
  },
  (table) => [
    primaryKey({ columns: [table.task_id, table.depends_on] }),
    index("session_task_edge_plan_idx").on(table.plan_id),
    index("session_task_edge_depends_on_idx").on(table.depends_on),
  ],
)

/**
 * One accepted or refused control, kept as history rather than overwritten state.
 *
 * Retrying appends a row instead of replacing the failure, so the attempts a task went through
 * and who authorized each one stay readable after a restart. `attempt` binds an approval to the
 * attempt it was granted for; a later attempt needs its own decision.
 */
export const SessionTaskControlTable = sqliteTable(
  "session_task_control",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    plan_id: text()
      .$type<TaskPlan.ID>()
      .notNull()
      .references(() => SessionTaskPlanTable.id, { onDelete: "cascade" }),
    task_id: text().$type<TaskPlan.TaskID>(),
    action: text().$type<TaskPlan.Control>().notNull(),
    actor: text().notNull(),
    reason: text(),
    attempt: integer(),
    accepted: integer({ mode: "boolean" }).notNull(),
    time_created: integer().notNull(),
  },
  (table) => [
    index("session_task_control_plan_idx").on(table.plan_id, table.time_created),
    index("session_task_control_task_idx").on(table.task_id),
  ],
)

/**
 * One execution attempt of a task.
 *
 * Attempts are keyed by their number, so a retry opens a new row and the failed attempt stays
 * readable. Only the projector writes here, from the same durable change that moved the task.
 */
export const SessionTaskAttemptTable = sqliteTable(
  "session_task_attempt",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    plan_id: text()
      .$type<TaskPlan.ID>()
      .notNull()
      .references(() => SessionTaskPlanTable.id, { onDelete: "cascade" }),
    task_id: text()
      .$type<TaskPlan.TaskID>()
      .notNull()
      .references(() => SessionTaskTable.id, { onDelete: "cascade" }),
    attempt: integer().notNull(),
    agent: text().$type<Agent.ID>().notNull(),
    status: text().$type<TaskPlan.Status>().notNull(),
    error: text(),
    time_started: integer(),
    time_completed: integer(),
    time_created: integer().notNull(),
    time_updated: integer().notNull(),
  },
  (table) => [
    // One row per attempt: a retry opens a new number instead of rewriting the failure.
    uniqueIndex("session_task_attempt_key_idx").on(table.task_id, table.attempt),
    index("session_task_attempt_plan_idx").on(table.plan_id, table.attempt),
  ],
)

/**
 * One thing that happened to a plan, in order.
 *
 * `event_id` is the durable event's identity, so re-delivering an event cannot insert the same
 * timeline line twice. The timeline is a projection of the existing task events, not a second
 * event stream.
 */
export const SessionTaskTimelineTable = sqliteTable(
  "session_task_timeline",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    event_id: text().notNull(),
    plan_id: text()
      .$type<TaskPlan.ID>()
      .notNull()
      .references(() => SessionTaskPlanTable.id, { onDelete: "cascade" }),
    task_id: text().$type<TaskPlan.TaskID>(),
    attempt: integer(),
    kind: text().$type<TaskHistory.TimelineKind>().notNull(),
    initiator: text().notNull(),
    detail: text(),
    at: integer().notNull(),
  },
  (table) => [
    uniqueIndex("session_task_timeline_event_idx").on(table.event_id),
    index("session_task_timeline_plan_idx").on(table.plan_id, table.at),
    index("session_task_timeline_task_idx").on(table.task_id, table.at),
  ],
)

/**
 * One evidence reference a task recorded.
 *
 * Only pointers and short metadata live here; logs and screenshots stay in their own artifacts,
 * so a task row never grows with a payload nobody can page through.
 */
export const SessionTaskEvidenceTable = sqliteTable(
  "session_task_evidence",
  {
    id: integer().primaryKey({ autoIncrement: true }),
    plan_id: text()
      .$type<TaskPlan.ID>()
      .notNull()
      .references(() => SessionTaskPlanTable.id, { onDelete: "cascade" }),
    task_id: text()
      .$type<TaskPlan.TaskID>()
      .notNull()
      .references(() => SessionTaskTable.id, { onDelete: "cascade" }),
    attempt: integer(),
    type: text().$type<TaskHistory.EvidenceType>().notNull(),
    source: text().notNull(),
    reference: text().notNull(),
    status: text().$type<TaskHistory.EvidenceStatus>().notNull(),
    time_created: integer().notNull(),
  },
  (table) => [
    uniqueIndex("session_task_evidence_key_idx").on(table.task_id, table.type, table.reference),
    index("session_task_evidence_plan_idx").on(table.plan_id, table.time_created),
  ],
)

/**
 * One applied revision of a plan, kept as history rather than overwriting the plan.
 *
 * Revisions are numbered per plan. A later revision names the one it was built on, so a stale
 * edit is rejected instead of applying to a plan it never saw, and the panel can show what the
 * plan looked like before each change.
 */
export const SessionTaskRevisionTable = sqliteTable(
  "session_task_revision",
  {
    plan_id: text()
      .$type<TaskPlan.ID>()
      .notNull()
      .references(() => SessionTaskPlanTable.id, { onDelete: "cascade" }),
    revision: integer().notNull(),
    previous_revision: integer().notNull(),
    actor: text().notNull(),
    reason: text(),
    operations: text({ mode: "json" }).$type<readonly TaskPlanRevision.Operation[]>().notNull(),
    time_created: integer().notNull(),
  },
  (table) => [
    primaryKey({ columns: [table.plan_id, table.revision] }),
    index("session_task_revision_plan_idx").on(table.plan_id, table.revision),
  ],
)
