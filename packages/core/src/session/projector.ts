export * as SessionProjector from "./projector.js"

import { and, asc, desc, eq, gt, gte, inArray, isNull, lt, lte, or, sql } from "drizzle-orm"
import { DateTime, Effect, Layer, Schema, Stream } from "effect"
import path from "path"
import { Database } from "../database/database.js"
import { Bus } from "../bus.js"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Model } from "@openbots/schema/model"
import { SessionEvent } from "./event.js"
import { SessionMessage } from "./message.js"
import { SessionMessageUpdater } from "./message-updater.js"
import { SessionInbox } from "./inbox.js"
import { InstructionState } from "./instruction-state.js"
import {
  SessionInboxTable,
  SessionMessageTable,
  SessionTable,
  SessionTaskAttemptTable,
  SessionTaskControlTable,
  SessionTaskEdgeTable,
  SessionTaskEvidenceTable,
  SessionTaskPlanTable,
  SessionTaskRevisionTable,
  SessionTaskTable,
  SessionTaskTimelineTable,
  SessionRevertUndoTable,
} from "./sql.js"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { Agent } from "@openbots/schema/agent"
import type { TaskHistory } from "@openbots/schema/task-history"
import type { TaskResult } from "@openbots/schema/task-result"
import { InstructionEntry } from "./instruction-entry.js"
import { Slug } from "../util/slug.js"
import { FSUtil } from "@openbots/util/fs-util"
import { Money } from "@openbots/schema/money"
import type { TokenUsage } from "@openbots/schema/token-usage"
import { Worktree } from "@openbots/schema/worktree"
import { Project } from "@openbots/schema/project"
import { AbsolutePath, RelativePath } from "../schema.js"
import type { SessionSchema } from "./schema.js"
import { SessionHistory } from "./history.js"
import { ProjectTable } from "../project/sql.js"

type DatabaseService = Database.Interface["db"]
type MessageEvent = Exclude<
  SessionEvent.DurableEvent,
  typeof SessionEvent.Forked.Type | typeof SessionEvent.Deleted.Type
>

const encodeMessage = Schema.encodeSync(SessionMessage.Info)

export class SessionAlreadyProjected extends Error {}

type Usage = {
  cost: number
  tokens: TokenUsage.Info
}

const ForkBatchSize = 500

const forkTitle = (value?: string) => {
  if (value === undefined) return
  const match = value.match(/^(.+) \(fork #(\d+)\)$/)
  if (match) return `${match[1]} (fork #${Number.parseInt(match[2], 10) + 1})`
  return `${value} (fork #1)`
}

function applyUsage(db: DatabaseService, sessionID: SessionSchema.ID, value: Usage, timeUpdated?: number) {
  return db
    .update(SessionTable)
    .set({
      cost: sql`${SessionTable.cost} + ${value.cost}`,
      tokens_input: sql`${SessionTable.tokens_input} + ${value.tokens.input}`,
      tokens_output: sql`${SessionTable.tokens_output} + ${value.tokens.output}`,
      tokens_reasoning: sql`${SessionTable.tokens_reasoning} + ${value.tokens.reasoning}`,
      tokens_cache_read: sql`${SessionTable.tokens_cache_read} + ${value.tokens.cache.read}`,
      tokens_cache_write: sql`${SessionTable.tokens_cache_write} + ${value.tokens.cache.write}`,
      time_updated: timeUpdated ?? sql`${SessionTable.time_updated}`,
    })
    .where(eq(SessionTable.id, sessionID))
    .run()
    .pipe(Effect.orDie)
}

function touch(db: DatabaseService, event: MessageEvent) {
  return db
    .update(SessionTable)
    .set({ time_updated: event.created })
    .where(eq(SessionTable.id, event.data.sessionID))
    .run()
    .pipe(Effect.orDie)
}

const publishSessionUsage = Effect.fn("SessionProjector.publishUsage")(function* (
  db: DatabaseService,
  bus: Bus.Interface,
  sessionID: SessionSchema.ID,
) {
  const row = yield* db
    .select({
      cost: SessionTable.cost,
      input: SessionTable.tokens_input,
      output: SessionTable.tokens_output,
      reasoning: SessionTable.tokens_reasoning,
      cacheRead: SessionTable.tokens_cache_read,
      cacheWrite: SessionTable.tokens_cache_write,
    })
    .from(SessionTable)
    .where(eq(SessionTable.id, sessionID))
    .get()
    .pipe(Effect.orDie)
  if (!row) return
  yield* bus.publish(SessionEvent.UsageUpdated, {
    sessionID,
    cost: Money.USD.make(row.cost),
    tokens: {
      input: row.input,
      output: row.output,
      reasoning: row.reasoning,
      cache: { read: row.cacheRead, write: row.cacheWrite },
    },
  })
})

const projectFork = Effect.fn("SessionProjector.projectFork")(function* (
  db: DatabaseService,
  event: typeof SessionEvent.Forked.Type,
) {
  const parent = yield* db
    .select()
    .from(SessionTable)
    .where(eq(SessionTable.id, event.data.parentID))
    .get()
    .pipe(Effect.orDie)
  if (!parent) return yield* Effect.die(new Error(`Fork parent session not found: ${event.data.parentID}`))
  const boundary = yield* db
    .select({ seq: SessionMessageTable.seq })
    .from(SessionMessageTable)
    .where(
      and(
        eq(SessionMessageTable.session_id, event.data.parentID),
        eq(SessionMessageTable.id, event.data.boundary.messageID),
      ),
    )
    .get()
    .pipe(Effect.orDie)
  if (!boundary)
    return yield* Effect.die(new Error(`Fork boundary message not found: ${event.data.boundary.messageID}`))
  const copied = yield* db
    .select({ seq: SessionMessageTable.seq })
    .from(SessionMessageTable)
    .where(
      and(
        eq(SessionMessageTable.session_id, event.data.parentID),
        event.data.boundary.type === "before"
          ? lt(SessionMessageTable.seq, boundary.seq)
          : lte(SessionMessageTable.seq, boundary.seq),
      ),
    )
    .orderBy(desc(SessionMessageTable.seq))
    .limit(1)
    .get()
    .pipe(Effect.orDie)
  const copiedSeq = copied?.seq

  const stored = yield* db
    .insert(SessionTable)
    .values({
      id: event.data.sessionID,
      parent_id: null,
      fork_session_id: event.data.parentID,
      fork_boundary: event.data.boundary,
      project_id: parent.project_id,
      project_v2_id: parent.project_v2_id,
      workspace_id: parent.workspace_id,
      slug: Slug.create(),
      directory: parent.directory,
      path: parent.path,
      title: forkTitle(parent.title ?? undefined),
      agent: parent.agent,
      model: parent.model,
      metadata: parent.metadata,
      permission: parent.permission,
      version: parent.version,
      cost: 0,
      tokens_input: 0,
      tokens_output: 0,
      tokens_reasoning: 0,
      tokens_cache_read: 0,
      tokens_cache_write: 0,
      time_created: event.created,
      time_updated: event.created,
    })
    .onConflictDoNothing()
    .returning({ sessionID: SessionTable.id })
    .get()
    .pipe(Effect.orDie)
  if (!stored) return yield* Effect.die(new SessionAlreadyProjected())

  if (event.data.instructionEntries)
    yield* InstructionEntry.initialize(db, event.data.sessionID, event.data.instructionEntries, event.created)

  const forkedID = (seq: number) => SessionMessage.ID.make(`${SessionMessage.ID.fromEvent(event.id)}_${seq}`)
  let cursor = -1
  while (copiedSeq !== undefined) {
    const rows = yield* db
      .select()
      .from(SessionMessageTable)
      .where(
        and(
          eq(SessionMessageTable.session_id, event.data.parentID),
          gt(SessionMessageTable.seq, cursor),
          lt(SessionMessageTable.seq, copiedSeq + 1),
          // Terminal events for active projections stay on the parent, so forks copy only settled history.
          sql`${SessionMessageTable.type} != 'assistant' or json_extract(${SessionMessageTable.data}, '$.time.completed') is not null`,
          sql`${SessionMessageTable.type} != 'shell' or json_extract(${SessionMessageTable.data}, '$.status') != 'running'`,
          sql`${SessionMessageTable.type} != 'compaction' or json_extract(${SessionMessageTable.data}, '$.status') != 'running'`,
        ),
      )
      .orderBy(asc(SessionMessageTable.seq))
      .limit(ForkBatchSize)
      .all()
      .pipe(Effect.orDie)
    if (rows.length === 0) break

    const values = yield* Effect.forEach(rows, (row) =>
      Effect.gen(function* () {
        const copy = {
          id: forkedID(row.seq),
          session_id: event.data.sessionID,
          type: row.type,
          seq: row.seq,
          time_created: row.time_created,
          time_updated: row.time_updated,
          data: row.data,
        }
        // A summary references the first message it kept, which the fork copied under a new ID.
        const keepID = row.type === "compaction" ? row.data.metadata?.keepID : undefined
        if (!Schema.is(SessionMessage.ID)(keepID)) return copy
        const kept = yield* db
          .select({ seq: SessionMessageTable.seq })
          .from(SessionMessageTable)
          .where(and(eq(SessionMessageTable.session_id, event.data.parentID), eq(SessionMessageTable.id, keepID)))
          .get()
          .pipe(Effect.orDie)
        if (!kept) return copy
        return {
          ...copy,
          data: { ...row.data, metadata: { ...row.data.metadata, keepID: forkedID(kept.seq) } },
        }
      }),
    )
    yield* db.insert(SessionMessageTable).values(values).run().pipe(Effect.orDie)

    cursor = rows.at(-1)!.seq
  }
  if (copiedSeq !== undefined) yield* Bus.reserveSequence(db, event.data.sessionID, copiedSeq)
  if (event.data.instructions)
    yield* InstructionState.initialize(db, event.data.sessionID, event.durable.seq, event.data.instructions)
})

function run(db: DatabaseService, event: MessageEvent) {
  return Effect.gen(function* () {
    const updateMessage = (message: SessionMessage.Info) => {
      const encoded = encodeMessage(message)
      const { id: _, type, ...data } = encoded
      return db
        .update(SessionMessageTable)
        .set({ type, time_created: DateTime.toEpochMillis(message.time.created), data })
        .where(
          and(
            eq(SessionMessageTable.id, message.id),
            eq(SessionMessageTable.session_id, event.data.sessionID),
          ),
        )
        .run()
        .pipe(Effect.orDie)
    }
    const appendMessage = (message: SessionMessage.Info) => insertMessage(db, event, message)
    const adapter: SessionMessageUpdater.Adapter = {
      getAgent() {
        return db
          .select({ agent: SessionTable.agent })
          .from(SessionTable)
          .where(eq(SessionTable.id, event.data.sessionID))
          .get()
          .pipe(
            Effect.orDie,
            Effect.map((row) => row?.agent ?? undefined),
          )
      },
      getModel() {
        return db
          .select({ model: SessionTable.model })
          .from(SessionTable)
          .where(eq(SessionTable.id, event.data.sessionID))
          .get()
          .pipe(
            Effect.orDie,
            Effect.map((row) => (row?.model ? Schema.decodeUnknownSync(Model.Ref)(row.model) : undefined)),
          )
      },
      getLocation() {
        return db
          .select({
            directory: SessionTable.directory,
            workspaceID: SessionTable.workspace_id,
            projectID: SessionTable.project_id,
            subpath: SessionTable.path,
          })
          .from(SessionTable)
          .where(eq(SessionTable.id, event.data.sessionID))
          .get()
          .pipe(
            Effect.orDie,
            Effect.map((row) =>
              row
                ? {
                    location: {
                      directory: AbsolutePath.make(row.directory),
                      workspaceID: row.workspaceID ?? undefined,
                    },
                    projectID: row.projectID,
                    subpath: row.subpath === null ? undefined : RelativePath.make(row.subpath),
                  }
                : undefined,
            ),
          )
      },
      getCurrentAssistant() {
        return Effect.gen(function* () {
          // A newer step supersedes stale incomplete rows; never resume an older assistant projection.
          const row = yield* db
            .select()
            .from(SessionMessageTable)
            .where(
              and(eq(SessionMessageTable.session_id, event.data.sessionID), eq(SessionMessageTable.type, "assistant")),
            )
            .orderBy(desc(SessionMessageTable.seq))
            .limit(1)
            .get()
            .pipe(Effect.orDie)
          if (!row) return
          const message = SessionHistory.decodeMessageRowSync(row)
          return message.type === "assistant" && !message.time.completed ? message : undefined
        })
      },
      getAssistant(messageID) {
        return Effect.gen(function* () {
          const row = yield* db
            .select()
            .from(SessionMessageTable)
            .where(
              and(
                eq(SessionMessageTable.id, messageID),
                eq(SessionMessageTable.session_id, event.data.sessionID),
                eq(SessionMessageTable.type, "assistant"),
              ),
            )
            .get()
            .pipe(Effect.orDie)
          if (!row) return
          const message = SessionHistory.decodeMessageRowSync(row)
          return message.type === "assistant" ? message : undefined
        })
      },
      getShell(shellID) {
        return Effect.gen(function* () {
          const row = yield* db
            .select()
            .from(SessionMessageTable)
            .where(
              and(
                eq(SessionMessageTable.session_id, event.data.sessionID),
                eq(SessionMessageTable.type, "shell"),
                sql`json_extract(${SessionMessageTable.data}, '$.shellID') = ${shellID}`,
              ),
            )
            .orderBy(desc(SessionMessageTable.seq))
            .limit(1)
            .get()
            .pipe(Effect.orDie)
          if (!row) return
          const message = SessionHistory.decodeMessageRowSync(row)
          return message.type === "shell" ? message : undefined
        })
      },
      getCompaction() {
        return Effect.gen(function* () {
          const row = yield* db
            .select()
            .from(SessionMessageTable)
            .where(
              and(
                eq(SessionMessageTable.session_id, event.data.sessionID),
                eq(SessionMessageTable.type, "compaction"),
                sql`json_extract(${SessionMessageTable.data}, '$.status') = 'running'`,
              ),
            )
            .orderBy(desc(SessionMessageTable.seq))
            .limit(1)
            .get()
            .pipe(Effect.orDie)
          if (!row) return
          const message = SessionHistory.decodeMessageRowSync(row)
          return message.type === "compaction" ? message : undefined
        })
      },
      updateAssistant: updateMessage,
      updateShell: updateMessage,
      updateCompaction: updateMessage,
      appendMessage,
    }
    yield* SessionMessageUpdater.update(adapter, event)
  })
}

function insertMessage(db: DatabaseService, event: SessionEvent.DurableEvent, message: SessionMessage.Info) {
  const encoded = encodeMessage(message)
  const { id: _, type, ...data } = encoded
  return db
    .insert(SessionMessageTable)
    .values({
      id: message.id,
      session_id: event.data.sessionID,
      type,
      seq: event.durable.seq,
      time_created: DateTime.toEpochMillis(message.time.created),
      data,
    })
    .run()
    .pipe(Effect.orDie)
}

function projectIdle(
  db: DatabaseService,
  event:
    | typeof SessionEvent.Execution.Succeeded.Type
    | typeof SessionEvent.Execution.Failed.Type
    | typeof SessionEvent.Execution.Interrupted.Type,
) {
  return Effect.gen(function* () {
    yield* run(db, event)
    if (event.type === SessionEvent.Execution.Interrupted.type && event.data.reason === "shutdown") return
    const time = event.created
    const outcome =
      event.type === SessionEvent.Execution.Succeeded.type
        ? "succeeded"
        : event.type === SessionEvent.Execution.Failed.type
          ? "failed"
          : "interrupted"
    yield* db
      .update(SessionTable)
      .set({
        // Unread uses a strict timestamp comparison, so every terminal must advance even within one millisecond.
        time_idle: sql`max(${time}, coalesce(${SessionTable.time_idle} + 1, ${time}))`,
        idle_outcome: outcome,
        time_updated: sql`${SessionTable.time_updated}`,
      })
      .where(eq(SessionTable.id, event.data.sessionID))
      .run()
      .pipe(Effect.orDie)
  })
}

/**
 * Stores a plan and its graph in one transaction. A plan ID is derived from the request it
 * answers, so the same plan can be admitted more than once: the first stored graph wins and a
 * repeat writes nothing, which keeps restoration free of duplicates.
 */
const projectTaskPlanCreated = Effect.fn("SessionProjector.projectTaskPlanCreated")(function* (
  db: DatabaseService,
  event: typeof SessionEvent.TaskPlanEvent.Created.Type,
) {
  const inserted = yield* db
    .insert(SessionTaskPlanTable)
    .values({
      id: event.data.planID,
      session_id: event.data.sessionID,
      request: event.data.request,
      status: TaskPlan.planStatus(event.data.tasks.map((task) => task.status)),
      time_created: event.created,
      time_updated: event.created,
    })
    .onConflictDoNothing()
    .returning({ id: SessionTaskPlanTable.id })
    .get()
    .pipe(Effect.orDie)
  if (!inserted) return

  yield* db
    .insert(SessionTaskTable)
    .values(
      event.data.tasks.map((task, position) => ({
        id: task.id,
        plan_id: event.data.planID,
        parent_id: task.parent,
        position,
        description: task.description,
        objective: task.objective,
        type: task.type,
        status: task.status,
        agent: task.agent,
        // Classified once, when the plan is stored, so a restored graph keeps the same
        // exclusivity and retry decisions the original run made.
        mutation: TaskPlan.mutation(task),
        access: task.access,
        capabilities: task.capabilities,
        expected_output: task.expectedOutput,
        acceptance: task.acceptance,
        cost: task.cost,
        time_created: event.created,
        time_updated: event.created,
      })),
    )
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)

  const edges = event.data.tasks.flatMap((task) =>
    task.dependencies.map((dependency) => ({
      plan_id: event.data.planID,
      task_id: task.id,
      depends_on: dependency,
    })),
  )
  if (edges.length > 0)
    yield* db.insert(SessionTaskEdgeTable).values(edges).onConflictDoNothing().run().pipe(Effect.orDie)

  yield* timeline(db, event, { planID: event.data.planID, kind: "plan_created", initiator: "planner" })
  yield* Effect.forEach(
    event.data.tasks,
    (task) =>
      timeline(db, event, {
        planID: event.data.planID,
        taskID: task.id,
        kind: "task_created",
        initiator: "planner",
        suffix: `:task:${task.id}`,
      }),
    { discard: true },
  )
})

/** The durable identity of one event, plus a suffix when one event records several lines. */
const eventID = (event: { readonly durable: { readonly aggregateID: string; readonly seq: number } }, suffix = "") =>
  `${event.durable.aggregateID}:${event.durable.seq}${suffix}`

/**
 * Appends one line to the plan timeline.
 *
 * A timeline line is not its own event stream: it is projected from a durable task event, and the
 * event's identity is the row's identity, so re-delivering an event writes nothing.
 */
const timeline = (
  db: DatabaseService,
  event: { readonly durable: { readonly aggregateID: string; readonly seq: number }; readonly created: number },
  input: {
    readonly planID: TaskPlan.ID
    readonly kind: TaskHistory.TimelineKind
    readonly initiator: string
    readonly taskID?: TaskPlan.TaskID
    readonly attempt?: number
    readonly detail?: string
    readonly suffix?: string
  },
) =>
  db
    .insert(SessionTaskTimelineTable)
    .values({
      event_id: eventID(event, input.suffix),
      plan_id: input.planID,
      task_id: input.taskID,
      attempt: input.attempt,
      kind: input.kind,
      initiator: input.initiator,
      detail: input.detail,
      at: event.created,
    })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)

/** The timeline line one task status change means, or nothing for an internal promotion. */
const timelineKind = (status: TaskPlan.Status): TaskHistory.TimelineKind | undefined => {
  switch (status) {
    case "pending":
      return undefined
    case "ready":
      return "task_ready"
    case "waiting":
      return "task_waiting"
    case "waiting_for_approval":
      return "approval_requested"
    case "running":
      return "task_started"
    case "paused":
      return "task_paused"
    case "completed":
      return "task_completed"
    case "failed":
      return "task_failed"
    case "cancelled":
      return "task_cancelled"
    case "skipped":
      return "task_skipped"
    case "interrupted":
      return "task_interrupted"
  }
}

/** The control a person applied, as a timeline line. */
const controlKind = (action: TaskPlan.Control): TaskHistory.TimelineKind => {
  switch (action) {
    case "pause":
      return "task_paused"
    case "resume":
      return "task_resumed"
    case "retry":
      return "task_retried"
    case "cancel":
      return "task_cancelled"
    case "skip":
      return "task_skipped"
    case "approve":
      return "approval_granted"
    case "deny":
      return "approval_denied"
  }
}

/** How a result pointer is classified as evidence. Nothing is inferred beyond what it names. */
const evidenceKind = (kind: TaskResult.Evidence["kind"]): TaskHistory.EvidenceType => {
  switch (kind) {
    case "session":
      return "session"
    case "file":
      return "file_changed"
    case "command":
      return "command"
    // A build verifier's test command is a unit-test result a reviewer can re-read; a build
    // command stays a command, which is the type the verification report already aggregates.
    case "unit_test":
      return "unit_test"
    case "url":
      return "api"
    // A recorded Playwright run is a test result an independent reviewer can re-read; the
    // pointer is the persisted result file, never the browser's live state.
    case "e2e_test":
      return "e2e_test"
    case "browser":
      return "browser"
  }
}

/**
 * Keeps the pointers a finished attempt reported, without copying their payloads.
 *
 * Changed files are evidence too: a task that says it edited a file is only believed when the
 * file is named, and the row carries the pointer rather than the diff.
 */
const recordEvidence = (
  db: DatabaseService,
  event: { readonly created: number },
  input: {
    readonly planID: TaskPlan.ID
    readonly taskID: TaskPlan.TaskID
    readonly attempt?: number
    readonly result: TaskResult.Result
  },
) => {
  const rows = [
    ...input.result.evidence.map((item) => ({
      type: evidenceKind(item.kind),
      source: input.result.agent,
      reference: item.reference,
      status: item.status ?? ("recorded" as const),
    })),
    ...input.result.changedFiles.map((file) => ({
      type: "file_changed" as const,
      source: input.result.agent,
      reference: file,
      status: "recorded" as const,
    })),
  ]
  if (rows.length === 0) return Effect.void
  return db
    .insert(SessionTaskEvidenceTable)
    .values(
      rows.map((row) => ({
        plan_id: input.planID,
        task_id: input.taskID,
        ...(input.attempt === undefined ? {} : { attempt: input.attempt }),
        type: row.type,
        source: row.source,
        reference: row.reference,
        status: row.status,
        time_created: event.created,
      })),
    )
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
}

/**
 * Keeps one attempt as its own row.
 *
 * A retry opens a new attempt number, so the failed one it replaced is never overwritten. The
 * upsert only refreshes the attempt it names, which makes a replayed event harmless.
 */
const recordAttempt = (
  db: DatabaseService,
  event: {
    readonly created: number
    readonly data: {
      readonly planID: TaskPlan.ID
      readonly taskID: TaskPlan.TaskID
      readonly status: TaskPlan.Status
      readonly attempts?: number
      readonly error?: string
      readonly startedAt?: number
      readonly completedAt?: number
    }
  },
  agent: Agent.ID,
) => {
  const attempt = event.data.attempts
  if (attempt === undefined) return Effect.void
  // Only a status that describes an attempt opens or advances one. A retry reopens the task as
  // `ready` while naming the attempt it replaces, and that must not rewrite the failed attempt.
  if (event.data.status !== "waiting" && event.data.status !== "running" && !TaskPlan.Terminal.has(event.data.status))
    return Effect.void
  return Effect.gen(function* () {
    // Open the attempt row once; a replay cannot introduce a second row for the same attempt.
    yield* db
      .insert(SessionTaskAttemptTable)
      .values({
        plan_id: event.data.planID,
        task_id: event.data.taskID,
        attempt,
        agent,
        status: event.data.status,
        ...(event.data.startedAt === undefined ? {} : { time_started: event.data.startedAt }),
        time_created: event.created,
        time_updated: event.created,
      })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    // Then advance it. Retrying uses a new number, so an older attempt is never rewritten.
    yield* db
      .update(SessionTaskAttemptTable)
      .set({
        status: event.data.status,
        ...(event.data.error === undefined ? {} : { error: event.data.error }),
        ...(event.data.startedAt === undefined ? {} : { time_started: event.data.startedAt }),
        ...(event.data.completedAt === undefined ? {} : { time_completed: event.data.completedAt }),
        time_updated: event.created,
      })
      .where(
        and(eq(SessionTaskAttemptTable.task_id, event.data.taskID), eq(SessionTaskAttemptTable.attempt, attempt)),
      )
      .run()
      .pipe(Effect.orDie)
  })
}

/**
 * Applies one recorded task state change and re-folds the plan's status.
 *
 * A settled task is final: a replayed or late event cannot move it. Any other transition must be
 * one the unified status model allows, so the stored graph can never claim a state the
 * scheduler could not have reached.
 */
const projectTaskChanged = Effect.fn("SessionProjector.projectTaskChanged")(function* (
  db: DatabaseService,
  event: typeof SessionEvent.TaskPlanEvent.TaskChanged.Type,
) {
  const current = yield* db
    .select({ planID: SessionTaskTable.plan_id, status: SessionTaskTable.status, agent: SessionTaskTable.agent })
    .from(SessionTaskTable)
    .where(eq(SessionTaskTable.id, event.data.taskID))
    .get()
    .pipe(Effect.orDie)
  if (!current || current.planID !== event.data.planID)
    return yield* Effect.die(new Error(`Task row not found: ${event.data.taskID}`))
  // A settled task is final for every late or duplicated observation. The only transition that
  // may leave one is a person's retry, which the status model allows explicitly.
  if (current.status !== event.data.status && !TaskPlan.canTransition(current.status, event.data.status)) {
    if (TaskPlan.Terminal.has(current.status)) return
    return yield* Effect.die(
      new Error(`Invalid task transition for ${event.data.taskID}: ${current.status} -> ${event.data.status}`),
    )
  }

  yield* db
    .update(SessionTaskTable)
    .set({
      status: event.data.status,
      ...(event.data.reason === undefined ? {} : { reason: event.data.reason }),
      ...(event.data.error === undefined ? {} : { error: event.data.error }),
      ...(event.data.attempts === undefined ? {} : { attempts: event.data.attempts }),
      ...(event.data.taskSessionID === undefined ? {} : { task_session_id: event.data.taskSessionID }),
      ...(event.data.result === undefined ? {} : { result: event.data.result }),
      ...(event.data.startedAt === undefined ? {} : { time_started: event.data.startedAt }),
      ...(event.data.completedAt === undefined ? {} : { time_completed: event.data.completedAt }),
      time_updated: event.created,
    })
    .where(eq(SessionTaskTable.id, event.data.taskID))
    .run()
    .pipe(Effect.orDie)

  const statuses = yield* db
    .select({ status: SessionTaskTable.status })
    .from(SessionTaskTable)
    .where(eq(SessionTaskTable.plan_id, event.data.planID))
    .all()
    .pipe(Effect.orDie)
  yield* db
    .update(SessionTaskPlanTable)
    .set({ status: TaskPlan.planStatus(statuses.map((row) => row.status)), time_updated: event.created })
    .where(eq(SessionTaskPlanTable.id, event.data.planID))
    .run()
    .pipe(Effect.orDie)

  const kind = timelineKind(event.data.status)
  if (kind !== undefined)
    yield* timeline(db, event, {
      planID: event.data.planID,
      taskID: event.data.taskID,
      kind,
      initiator: "scheduler",
      ...(event.data.attempts === undefined ? {} : { attempt: event.data.attempts }),
      ...(event.data.reason === undefined && event.data.error === undefined
        ? {}
        : { detail: event.data.reason ?? event.data.error }),
    })
  yield* recordAttempt(db, event, current.agent)
  if (event.data.result !== undefined)
    yield* recordEvidence(db, event, {
      planID: event.data.planID,
      taskID: event.data.taskID,
      ...(event.data.attempts === undefined ? {} : { attempt: event.data.attempts }),
      result: event.data.result,
    })

  const plan = TaskPlan.planStatus(statuses.map((row) => row.status))
  if (plan !== "pending")
    yield* timeline(db, event, {
      planID: event.data.planID,
      kind: "plan_completed",
      initiator: "scheduler",
      detail: plan,
      suffix: ":plan",
    })
})

/**
 * Keeps the control a person applied as history, and remembers plan-level pause intent.
 *
 * It changes no task status: the scheduler records the status it actually reached separately,
 * so a refused or ignored control never makes a task look like it moved.
 */
const projectTaskControlled = Effect.fn("SessionProjector.projectTaskControlled")(function* (
  db: DatabaseService,
  event: typeof SessionEvent.TaskPlanEvent.TaskControlled.Type,
) {
  yield* db
    .insert(SessionTaskControlTable)
    .values({
      plan_id: event.data.planID,
      task_id: event.data.taskID,
      action: event.data.action,
      actor: event.data.actor,
      reason: event.data.reason,
      attempt: event.data.attempt,
      accepted: event.data.accepted,
      time_created: event.created,
    })
    .run()
    .pipe(Effect.orDie)

  yield* timeline(db, event, {
    planID: event.data.planID,
    ...(event.data.taskID === undefined ? {} : { taskID: event.data.taskID }),
    kind: event.data.taskID === undefined ? "control" : controlKind(event.data.action),
    initiator: event.data.actor,
    ...(event.data.attempt === undefined ? {} : { attempt: event.data.attempt }),
    detail: `${event.data.action} ${event.data.accepted ? "accepted" : "refused"}${
      event.data.reason === undefined ? "" : `: ${event.data.reason}`
    }`,
  })

  if (event.data.taskID !== undefined) return
  if (event.data.action !== "pause" && event.data.action !== "resume") return
  yield* db
    .update(SessionTaskPlanTable)
    .set({ paused: event.data.action === "pause", time_updated: event.created })
    .where(eq(SessionTaskPlanTable.id, event.data.planID))
    .run()
    .pipe(Effect.orDie)
})

/**
 * Applies one recorded revision to the task rows, then keeps the operations as history.
 *
 * The revision row is written first, so a graph rebuilt from the tables can always be read
 * alongside the edit that produced it. Every statement is idempotent for the same revision, so
 * re-delivering the event cannot apply an edit twice.
 */
const projectTaskRevised = Effect.fn("SessionProjector.projectTaskRevised")(function* (
  db: DatabaseService,
  event: typeof SessionEvent.TaskPlanEvent.Revised.Type,
) {
  const inserted = yield* db
    .insert(SessionTaskRevisionTable)
    .values({
      plan_id: event.data.planID,
      revision: event.data.revision,
      previous_revision: event.data.previousRevision,
      actor: event.data.actor,
      reason: event.data.reason,
      operations: event.data.operations,
      time_created: event.created,
    })
    .onConflictDoNothing()
    .returning({ revision: SessionTaskRevisionTable.revision })
    .get()
    .pipe(Effect.orDie)
  // A revision that was already applied changes nothing the second time.
  if (!inserted) return

  yield* timeline(db, event, {
    planID: event.data.planID,
    kind: "plan_revised",
    initiator: event.data.actor,
    detail: `revision ${event.data.revision}: ${event.data.operations.length} change${
      event.data.operations.length === 1 ? "" : "s"
    }`,
  })

  const target = (taskID: TaskPlan.TaskID) =>
    and(eq(SessionTaskTable.plan_id, event.data.planID), eq(SessionTaskTable.id, taskID))

  for (const operation of event.data.operations) {
    if (operation.type === "add") {
      const last = yield* db
        .select({ position: SessionTaskTable.position })
        .from(SessionTaskTable)
        .where(eq(SessionTaskTable.plan_id, event.data.planID))
        .orderBy(desc(SessionTaskTable.position))
        .limit(1)
        .get()
        .pipe(Effect.orDie)
      yield* db
        .insert(SessionTaskTable)
        .values({
          id: operation.task.id,
          plan_id: event.data.planID,
          parent_id: operation.task.parent,
          position: (last?.position ?? -1) + 1,
          description: operation.task.description,
          objective: operation.task.objective,
          type: operation.task.type,
          status: operation.task.status,
          agent: operation.task.agent,
          mutation: TaskPlan.mutation(operation.task),
          access: operation.task.access,
          capabilities: operation.task.capabilities,
          expected_output: operation.task.expectedOutput,
          acceptance: operation.task.acceptance,
          priority: operation.task.priority ?? 0,
          cost: operation.task.cost,
          time_created: event.created,
          time_updated: event.created,
        })
        .onConflictDoNothing()
        .run()
        .pipe(Effect.orDie)
      if (operation.task.dependencies.length > 0)
        yield* db
          .insert(SessionTaskEdgeTable)
          .values(
            operation.task.dependencies.map((dependency) => ({
              plan_id: event.data.planID,
              task_id: operation.task.id,
              depends_on: dependency,
            })),
          )
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie)
      continue
    }
    if (operation.type === "update") {
      yield* db
        .update(SessionTaskTable)
        .set({
          ...(operation.description === undefined ? {} : { description: operation.description }),
          ...(operation.objective === undefined ? {} : { objective: operation.objective }),
          ...(operation.acceptance === undefined ? {} : { acceptance: operation.acceptance }),
          ...(operation.agent === undefined ? {} : { agent: operation.agent }),
          time_updated: event.created,
        })
        .where(target(operation.taskID))
        .run()
        .pipe(Effect.orDie)
      continue
    }
    if (operation.type === "remove") {
      yield* db.delete(SessionTaskTable).where(target(operation.taskID)).run().pipe(Effect.orDie)
      continue
    }
    if (operation.type === "skip") {
      yield* db
        .update(SessionTaskTable)
        .set({ status: "skipped", time_updated: event.created })
        .where(target(operation.taskID))
        .run()
        .pipe(Effect.orDie)
      continue
    }
    if (operation.type === "priority") {
      yield* db
        .update(SessionTaskTable)
        .set({ priority: operation.priority, time_updated: event.created })
        .where(target(operation.taskID))
        .run()
        .pipe(Effect.orDie)
      continue
    }
    if (operation.type === "dependencies") {
      yield* db
        .delete(SessionTaskEdgeTable)
        .where(
          and(
            eq(SessionTaskEdgeTable.plan_id, event.data.planID),
            eq(SessionTaskEdgeTable.task_id, operation.taskID),
          ),
        )
        .run()
        .pipe(Effect.orDie)
      if (operation.dependencies.length > 0)
        yield* db
          .insert(SessionTaskEdgeTable)
          .values(
            operation.dependencies.map((dependency) => ({
              plan_id: event.data.planID,
              task_id: operation.taskID,
              depends_on: dependency,
            })),
          )
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie)
      continue
    }
    yield* Effect.forEach(operation.order.entries(), ([position, taskID]) =>
      db
        .update(SessionTaskTable)
        .set({ position, time_updated: event.created })
        .where(target(taskID))
        .run()
        .pipe(Effect.orDie),
    )
  }

  yield* db
    .update(SessionTaskPlanTable)
    .set({ time_updated: event.created })
    .where(eq(SessionTaskPlanTable.id, event.data.planID))
    .run()
    .pipe(Effect.orDie)
})

const layer = Layer.effectDiscard(
  Effect.gen(function* () {
    const bus = yield* Bus.Service
    const db = (yield* Database.Service).db
    yield* bus.project(SessionEvent.Created, (event) =>
      Effect.gen(function* () {
        const stored = yield* db
          .insert(SessionTable)
          .values({
            id: event.data.sessionID,
            project_id: event.data.projectID,
            project_v2_id: event.data.projectV2ID,
            workspace_id: event.data.location.workspaceID ?? null,
            parent_id: event.data.parentID,
            slug: event.data.slug,
            directory: event.data.location.directory,
            path: event.data.subpath,
            title: event.data.title,
            agent: event.data.agent,
            model: event.data.model,
            metadata: event.data.metadata,
            permission: event.data.permissions,
            version: event.data.version,
            time_created: event.created,
            time_updated: event.created,
          })
          .onConflictDoNothing()
          .returning({ sessionID: SessionTable.id })
          .get()
          .pipe(Effect.orDie)
        if (!stored) return yield* Effect.die(new SessionAlreadyProjected())
      }),
    )
    yield* bus.project(SessionEvent.Moved, (event) =>
      Effect.gen(function* () {
        yield* run(db, event)
        yield* db
          .update(SessionTable)
          .set({
            directory: event.data.location.directory,
            path: event.data.subpath,
            ...(event.data.projectID ? { project_id: event.data.projectID } : {}),
            workspace_id: event.data.location.workspaceID ?? null,
            time_updated: event.created,
          })
          .where(eq(SessionTable.id, event.data.sessionID))
          .run()
          .pipe(Effect.orDie)
      }),
    )
    yield* bus.project(SessionEvent.ProjectChanged, (event) =>
      db
        .update(SessionTable)
        .set({ project_v2_id: event.data.projectV2ID, time_updated: sql`${SessionTable.time_updated}` })
        .where(eq(SessionTable.id, event.data.sessionID))
        .run()
        .pipe(Effect.orDie),
    )
    // The queue hold is its own durable fact, so a stopped conversation stays stopped across restarts
    // instead of restarting because nothing remembered the stop.
    yield* bus.project(SessionEvent.QueueHeld, (event) =>
      db
        .update(SessionTable)
        .set({ queue_held: event.data.held, time_updated: sql`${SessionTable.time_updated}` })
        .where(eq(SessionTable.id, event.data.sessionID))
        .run()
        .pipe(Effect.orDie),
    )
    // Sessions whose ownership came from the directory's previous resolution
    // follow its new identity. Location, transcript, instructions, and recency
    // are untouched: the session did not move, its directory got identified.
    yield* bus.project(Worktree.Event.Resolved, (event) =>
      Effect.gen(function* () {
        const candidates = [
          ...new Set(
            [event.data.previous, Project.ID.global, ...(event.data.adopted ?? [])].filter(
              (id) => id !== event.data.projectID,
            ),
          ),
        ]
        if (candidates.length === 0) return
        const rows = yield* db
          .select({
            id: SessionTable.id,
            directory: SessionTable.directory,
            projectID: SessionTable.project_id,
            canonical: ProjectTable.worktree,
          })
          .from(SessionTable)
          .innerJoin(ProjectTable, eq(SessionTable.project_id, ProjectTable.id))
          .where(
            and(
              inArray(SessionTable.project_id, candidates),
              isNull(SessionTable.workspace_id),
              or(
                event.data.adopted?.length ? inArray(SessionTable.project_id, event.data.adopted) : undefined,
                and(
                  gte(SessionTable.directory, event.data.directory),
                  lte(SessionTable.directory, AbsolutePath.make(event.data.directory + "\uffff")),
                ),
              ),
            ),
          )
          .all()
          .pipe(Effect.orDie)
        yield* Effect.forEach(
          rows,
          (row) => {
            const directory = event.data.adopted?.includes(row.projectID)
              ? row.canonical
              : AbsolutePath.make(path.resolve(row.directory))
            if (!FSUtil.contains(event.data.directory, directory)) return Effect.void
            return db
              .update(SessionTable)
              .set({
                project_id: event.data.projectID,
                path: RelativePath.make(path.relative(event.data.directory, directory).replaceAll("\\", "/")),
                // Self-assignment suppresses the column's $onUpdate: adoption is not activity.
                time_updated: sql`${SessionTable.time_updated}`,
              })
              .where(eq(SessionTable.id, row.id))
              .run()
              .pipe(Effect.orDie)
          },
          { discard: true },
        )
      }),
    )
    yield* bus.project(SessionEvent.Deleted, (event) =>
      db.delete(SessionTable).where(eq(SessionTable.id, event.data.sessionID)).run().pipe(Effect.orDie),
    )
    yield* bus.project(SessionEvent.AgentSelected, (event) =>
      Effect.gen(function* () {
        yield* run(db, event)
        yield* db
          .update(SessionTable)
          .set({ agent: event.data.agent, time_updated: event.created })
          .where(eq(SessionTable.id, event.data.sessionID))
          .run()
          .pipe(Effect.orDie)
      }),
    )
    yield* bus.project(SessionEvent.ModelSelected, (event) =>
      Effect.gen(function* () {
        yield* run(db, event)
        yield* db
          .update(SessionTable)
          .set({ model: event.data.model, time_updated: event.created })
          .where(eq(SessionTable.id, event.data.sessionID))
          .run()
          .pipe(Effect.orDie)
      }),
    )
    yield* bus.project(SessionEvent.Renamed, (event) =>
      db
        .update(SessionTable)
        .set({ title: event.data.title, time_updated: event.created })
        .where(eq(SessionTable.id, event.data.sessionID))
        .run()
        .pipe(Effect.orDie),
    )
    yield* bus.project(SessionEvent.MetadataUpdated, (event) =>
      db
        .update(SessionTable)
        .set({ metadata: event.data.metadata, time_updated: event.created })
        .where(eq(SessionTable.id, event.data.sessionID))
        .run()
        .pipe(Effect.orDie),
    )
    yield* bus.project(SessionEvent.Permissions, (event) =>
      db
        .update(SessionTable)
        .set({ permission: event.data.permissions, time_updated: event.created })
        .where(eq(SessionTable.id, event.data.sessionID))
        .run()
        .pipe(Effect.orDie),
    )
    yield* bus.project(SessionEvent.Viewed, (event) => {
      const idle = event.data.idle
      return db
        .update(SessionTable)
        .set({
          // Monotone watermark: a duplicate or stale view never regresses, and a terminal event
          // committing after the viewer's observation keeps the newer idle transition unread.
          time_viewed: sql`max(${idle}, coalesce(${SessionTable.time_viewed}, ${idle}))`,
          time_updated: sql`${SessionTable.time_updated}`,
        })
        .where(eq(SessionTable.id, event.data.sessionID))
        .run()
        .pipe(Effect.orDie)
    })
    yield* bus.project(SessionEvent.Archived, (event) =>
      db
        .update(SessionTable)
        .set({ time_archived: event.created, time_updated: event.created })
        .where(eq(SessionTable.id, event.data.sessionID))
        .run()
        .pipe(Effect.orDie),
    )
    yield* bus.project(SessionEvent.Unarchived, (event) =>
      db
        .update(SessionTable)
        .set({ time_archived: null, time_updated: event.created })
        .where(eq(SessionTable.id, event.data.sessionID))
        .run()
        .pipe(Effect.orDie),
    )
    yield* bus.project(SessionEvent.MessageContentUpdated, (event) => run(db, event))
    yield* bus.project(SessionEvent.UsageRecorded, (event) => applyUsage(db, event.data.sessionID, event.data))
    yield* bus.project(SessionEvent.Forked, (event) => projectFork(db, event))
    yield* bus.project(SessionEvent.InboxDelivered, (event) =>
      Effect.gen(function* () {
        const input = yield* SessionInbox.projectDelivered(db, {
          id: event.data.inboxID,
          sessionID: event.data.sessionID,
        })
        if (input.type === "compaction" || input.type === "move") return
        yield* insertMessage(
          db,
          event,
          input.type === "user"
            ? {
                id: input.id,
                type: "user",
                metadata: input.payload.metadata,
                text: input.payload.text,
                files: input.payload.files,
                agents: input.payload.agents,
                skills: input.payload.skills,
                quotes: input.payload.quotes,
                time: { created: DateTime.makeUnsafe(event.created) },
              }
            : {
                id: input.id,
                type: "synthetic",
                text: input.payload.text,
                description: input.payload.description,
                metadata: input.payload.metadata,
                time: { created: DateTime.makeUnsafe(event.created) },
              },
        )
      }),
    )
    yield* bus.project(SessionEvent.InboxEnqueued, (event) =>
      Effect.gen(function* () {
        yield* SessionInbox.projectAdmitted(db, {
          enqueuedSeq: event.durable.seq,
          id: event.data.inboxID,
          sessionID: event.data.sessionID,
          item: event.data.item,
          timeCreated: event.created,
        })
        yield* db
          .update(SessionTable)
          .set({ time_updated: event.created })
          .where(eq(SessionTable.id, event.data.sessionID))
          .run()
          .pipe(Effect.orDie)
      }),
    )
    yield* bus.project(SessionEvent.InboxCancelled, (event) =>
      SessionInbox.projectCancelled(db, {
        id: event.data.inboxID,
        sessionID: event.data.sessionID,
      }),
    )
    yield* bus.project(SessionEvent.InboxDeliveryChanged, (event) =>
      SessionInbox.projectDeliveryChanged(db, {
        id: event.data.inboxID,
        sessionID: event.data.sessionID,
        delivery: event.data.delivery,
      }),
    )
    yield* bus.project(SessionEvent.InboxReordered, (event) =>
      SessionInbox.projectReordered(db, { sessionID: event.data.sessionID, ids: event.data.ids }),
    )
    yield* bus.project(SessionEvent.Execution.Succeeded, (event) => projectIdle(db, event))
    yield* bus.project(SessionEvent.Execution.Failed, (event) => projectIdle(db, event))
    yield* bus.project(SessionEvent.Execution.Interrupted, (event) => projectIdle(db, event))
    yield* bus.project(SessionEvent.TaskPlanEvent.Created, (event) => projectTaskPlanCreated(db, event))
    yield* bus.project(SessionEvent.TaskPlanEvent.TaskChanged, (event) => projectTaskChanged(db, event))
    yield* bus.project(SessionEvent.TaskPlanEvent.TaskControlled, (event) => projectTaskControlled(db, event))
    yield* bus.project(SessionEvent.TaskPlanEvent.Revised, (event) => projectTaskRevised(db, event))
    yield* bus.project(SessionEvent.InstructionsUpdated, (event) =>
      Effect.gen(function* () {
        yield* run(db, event)
        yield* InstructionState.apply(db, event.data.sessionID, event.durable.seq, event.data.delta)
      }),
    )
    yield* bus.project(SessionEvent.Synthetic, (event) => run(db, event))
    yield* bus.project(SessionEvent.Skill.Activated, (event) => run(db, event))
    yield* bus.project(SessionEvent.Shell.Started, (event) => run(db, event))
    yield* bus.project(SessionEvent.Shell.Ended, (event) => run(db, event))
    yield* bus.project(SessionEvent.Step.Started, (event) =>
      Effect.gen(function* () {
        yield* run(db, event)
        yield* touch(db, event)
      }),
    )
    yield* bus.project(SessionEvent.Step.Streamed, (event) => run(db, event))
    yield* bus.project(SessionEvent.Step.Ended, (event) =>
      Effect.gen(function* () {
        yield* run(db, event)
        yield* applyUsage(db, event.data.sessionID, event.data, event.created)
      }),
    )
    yield* bus.project(SessionEvent.Step.Failed, (event) =>
      Effect.gen(function* () {
        yield* run(db, event)
        if (event.data.cost !== undefined && event.data.tokens !== undefined)
          yield* applyUsage(
            db,
            event.data.sessionID,
            { cost: event.data.cost, tokens: event.data.tokens },
            event.created,
          )
        else yield* touch(db, event)
      }),
    )
    yield* bus.project(SessionEvent.Text.Started, (event) => run(db, event))
    yield* bus.project(SessionEvent.Text.Ended, (event) => run(db, event))
    yield* bus.project(SessionEvent.Tool.Input.Started, (event) => run(db, event))
    yield* bus.project(SessionEvent.Tool.Input.Ended, (event) => run(db, event))
    yield* bus.project(SessionEvent.Tool.Called, (event) => run(db, event))
    yield* bus.project(SessionEvent.Tool.Success, (event) => run(db, event))
    yield* bus.project(SessionEvent.Tool.Failed, (event) => run(db, event))
    yield* bus.project(SessionEvent.Reasoning.Started, (event) => run(db, event))
    yield* bus.project(SessionEvent.Reasoning.Ended, (event) => run(db, event))
    yield* bus.project(SessionEvent.RetryScheduled, (event) => run(db, event))
    yield* bus.project(SessionEvent.Compaction.Started, (event) => run(db, event))
    yield* bus.project(SessionEvent.Compaction.Ended, (event) =>
      Effect.gen(function* () {
        yield* run(db, event)
        yield* InstructionState.advanceEpoch(db, event.data.sessionID, event.durable.seq)
      }),
    )
    yield* bus.project(SessionEvent.Compaction.Failed, (event) => run(db, event))
    yield* bus.project(SessionEvent.RevertEvent.Staged, (event) =>
      Effect.gen(function* () {
        const revert = event.data.revert
        yield* db
          .update(SessionTable)
          .set({
            revert,
            time_updated: event.created,
          })
          .where(eq(SessionTable.id, event.data.sessionID))
          .run()
          .pipe(Effect.orDie)
      }),
    )
    yield* bus.project(SessionEvent.RevertEvent.Cleared, (event) =>
      db
        .update(SessionTable)
        .set({ revert: null, time_updated: event.created })
        .where(eq(SessionTable.id, event.data.sessionID))
        .run()
        .pipe(Effect.orDie, Effect.asVoid),
    )
    yield* bus.project(SessionEvent.RevertEvent.Committed, (event) =>
      Effect.gen(function* () {
        const boundary = yield* db
          .select({ seq: SessionMessageTable.seq })
          .from(SessionMessageTable)
          .where(
            and(eq(SessionMessageTable.session_id, event.data.sessionID), eq(SessionMessageTable.id, event.data.to)),
          )
          .get()
          .pipe(Effect.orDie)
        if (!boundary) return yield* Effect.die(new Error(`Revert boundary message not found: ${event.data.to}`))
        yield* db
          .delete(SessionMessageTable)
          .where(
            and(eq(SessionMessageTable.session_id, event.data.sessionID), gte(SessionMessageTable.seq, boundary.seq)),
          )
          .run()
          .pipe(Effect.orDie)
        yield* db
          .delete(SessionInboxTable)
          .where(
            and(
              eq(SessionInboxTable.session_id, event.data.sessionID),
              gte(SessionInboxTable.enqueued_seq, boundary.seq),
            ),
          )
          .run()
          .pipe(Effect.orDie)
        yield* db
          .update(SessionTable)
          .set({ revert: null, time_updated: event.created })
          .where(eq(SessionTable.id, event.data.sessionID))
          .run()
          .pipe(Effect.orDie)
        if (event.data.undo)
          yield* db
            .insert(SessionRevertUndoTable)
            .values({ session_id: event.data.sessionID, data: event.data.undo, time_created: event.created })
            .onConflictDoUpdate({
              target: SessionRevertUndoTable.session_id,
              set: { data: event.data.undo, time_created: event.created },
            })
            .run()
            .pipe(Effect.orDie)
        yield* InstructionState.rewind(db, event.data.sessionID, boundary.seq)
      }),
    )
    yield* bus.subscribe([SessionEvent.Step.Ended, SessionEvent.Step.Failed, SessionEvent.UsageRecorded]).pipe(
      Stream.runForEach((event) => {
        if (
          event.type === SessionEvent.Step.Failed.type &&
          (event.data.cost === undefined || event.data.tokens === undefined)
        )
          return Effect.void
        return publishSessionUsage(db, bus, event.data.sessionID)
      }),
      Effect.forkScoped({ startImmediately: true }),
    )
  }),
)

export const node = makeGlobalNode({ name: "session-projector", layer, deps: [Bus.node, Database.node] })
