export * as Schedule from "./schedule.js"

import { and, desc, eq, isNotNull, lte } from "drizzle-orm"
import { Cause, Context, Effect, Layer, Ref, Schema, Scope } from "effect"
import { AbsolutePath } from "@openbots/schema/schema"
import { Schedule as ScheduleSchema } from "@openbots/schema/schedule"
import { Session as SessionSchema } from "@openbots/schema/session"
import { SessionMessage } from "@openbots/schema/session-message"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Database } from "./database/database.js"
import { ProjectV2 } from "./project-v2.js"
import { ScheduleCron } from "./schedule/cron.js"
import { ScheduleRunTable, ScheduleTable } from "./schedule/sql.js"
import { Session } from "./session.js"

export class RejectedError extends Schema.TaggedError<RejectedError>()("Schedule.RejectedError", {
  message: Schema.String,
  field: Schema.optional(Schema.String),
}) {}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("Schedule.NotFoundError", {
  id: Schema.String,
}) {}

type Attempt<T> = Effect.Effect<T, RejectedError>

export interface Interface {
  readonly list: () => Effect.Effect<ReadonlyArray<ScheduleSchema.Info>>
  readonly get: (id: string) => Effect.Effect<ScheduleSchema.Info, NotFoundError>
  readonly create: (input: ScheduleSchema.CreateInput) => Attempt<ScheduleSchema.Info>
  readonly update: (input: ScheduleSchema.UpdateInput) => Attempt<ScheduleSchema.Info>
  readonly remove: (id: string) => Effect.Effect<void, NotFoundError>
  readonly pause: (id: string) => Effect.Effect<ScheduleSchema.Info, NotFoundError>
  readonly resume: (id: string) => Effect.Effect<ScheduleSchema.Info, NotFoundError>
  readonly cancel: (id: string) => Effect.Effect<void, NotFoundError>
  readonly runNow: (id: string) => Attempt<ScheduleSchema.Run>
  readonly retry: (runID: string) => Effect.Effect<ScheduleSchema.Run, NotFoundError>
  readonly runs: (id: string, limit?: number) => Effect.Effect<ReadonlyArray<ScheduleSchema.Run>>
  /** Process liveness plus durable queue depth for this worker. */
  readonly health: () => Effect.Effect<ScheduleSchema.Health>
  /** Claims and dispatches every due schedule, returning how many runs started. */
  readonly tick: () => Effect.Effect<number>
  /** Records runs a stopped process left behind. */
  readonly reconcile: () => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/Schedule") {}

const DEFAULT_TIMEZONE = "UTC"
const RUN_TIMEOUT = "2 hours"
/** A tick later than this is a gap, not jitter: its backlog is recorded instead of replayed. */
const LATE_GRACE = 60_000
/** How many occurrences one gap may record, so a long shutdown cannot grow history without bound. */
export const MISSED_LIMIT = 50

/** Derived every time it is read, so `enabled`/`paused` stay the only stored switches. */
export function status(info: Pick<ScheduleSchema.Info, "enabled" | "paused">): ScheduleSchema.Status {
  if (!info.enabled) return "disabled"
  return info.paused ? "paused" : "active"
}

export type Timing = Pick<ScheduleSchema.Info, "kind" | "at" | "everyMinutes" | "cron" | "timezone">

/** The next due instant, or null when nothing remains (a finished one-time run, or a bad expression). */
export function nextRunAt(input: Timing, from: number): number | null {
  if (input.kind === "once") return input.at !== undefined && input.at > from ? input.at : null
  if (input.kind === "interval") return input.everyMinutes ? from + input.everyMinutes * 60_000 : null
  if (!input.cron) return null
  try {
    return ScheduleCron.next(input.cron, from, input.timezone) ?? null
  } catch {
    return null
  }
}

/**
 * The occurrences between `slot` and `now` that a late tick will not run.
 *
 * `slot` is the occurrence being claimed, so the range excludes it and excludes `now` itself.
 * Counting stops at `limit`; a shutdown measured in days must not produce an unbounded history.
 */
export function missedSlots(input: Timing, slot: number, now: number, limit: number): ReadonlyArray<number> {
  const missed: number[] = []
  let cursor = slot
  for (let index = 0; index < limit; index += 1) {
    const next = nextRunAt(input, cursor)
    if (next === null || next >= now) break
    missed.push(next)
    cursor = next
  }
  return missed
}

function fromRow(row: typeof ScheduleTable.$inferSelect): ScheduleSchema.Info {
  return {
    id: row.id,
    title: row.title,
    prompt: row.prompt,
    agent: row.agent ?? undefined,
    model: row.model ?? undefined,
    projectID: row.project_v2_id ?? undefined,
    kind: row.kind,
    at: row.at ?? undefined,
    everyMinutes: row.every_minutes ?? undefined,
    cron: row.cron ?? undefined,
    timezone: row.timezone,
    enabled: row.enabled,
    paused: row.paused,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at ?? undefined,
    sessionID: row.session_id ?? undefined,
    time: { created: row.time_created, updated: row.time_updated },
  }
}

function runFromRow(row: typeof ScheduleRunTable.$inferSelect): ScheduleSchema.Run {
  return {
    id: row.id,
    scheduleID: row.schedule_id,
    trigger: row.trigger,
    status: row.status,
    slot: row.slot,
    attempt: row.attempt,
    sessionID: row.session_id ?? undefined,
    error: row.error ?? undefined,
    time: { started: row.time_started, completed: row.time_completed ?? undefined },
  }
}

const describe = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

/** Reads a cron expression through the parser's throwing boundary once, returning a message instead. */
function cronFailure(expression: string) {
  try {
    ScheduleCron.parse(expression)
    return undefined
  } catch (cause) {
    return describe(cause)
  }
}
const scheduleID = (id: string) => ScheduleSchema.ID.make(id)
const sessionID = (id: string) => SessionSchema.ID.make(id)

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const sessions = yield* Session.Service
    const projects = yield* ProjectV2.Service
    // Run fibers belong to the server's scope, not to the request or tick that dispatched them.
    const scope = yield* Effect.scope
    // One in-process guard per schedule: "Run Now" while its previous run is still in flight is
    // refused instead of queueing a second agent turn behind the same conversation.
    const running = yield* Ref.make<ReadonlySet<string>>(new Set())
    // Liveness for clients: the ticker advances the heartbeat, so a live but idle worker still reads
    // as running while a stopped one goes stale.
    const startedAt = Date.now()
    const ticks = yield* Ref.make({ count: 0, last: null as number | null })

    const get = Effect.fn("Schedule.get")(function* (id: string) {
      const row = yield* db
        .select()
        .from(ScheduleTable)
        .where(eq(ScheduleTable.id, scheduleID(id)))
        .get()
        .pipe(Effect.orDie)
      if (!row) return yield* new NotFoundError({ id })
      return fromRow(row)
    })

    const list = Effect.fn("Schedule.list")(function* () {
      const rows = yield* db
        .select()
        .from(ScheduleTable)
        .orderBy(desc(ScheduleTable.time_created))
        .all()
        .pipe(Effect.orDie)
      return rows.map(fromRow)
    })

    /** Resolves the folder a run executes in; a schedule never runs outside its project's roots. */
    const directoryFor = Effect.fn("Schedule.directoryFor")(function* (projectID: string | undefined) {
      if (!projectID) return yield* new RejectedError({ message: "Choose a project for this schedule", field: "projectID" })
      const project = yield* projects.get(projectID as ProjectV2.ID).pipe(
        Effect.catchTag("ProjectV2.NotFoundError", () =>
          Effect.fail(new RejectedError({ message: "The selected project no longer exists", field: "projectID" })),
        ),
      )
      const directory = project.defaultRoot ?? project.roots[0]
      if (!directory) return yield* new RejectedError({ message: "This project has no folder to run in", field: "projectID" })
      return AbsolutePath.make(directory)
    })

    /** Validates the schedule-shaping fields and normalizes the unused ones away. */
    const validate = (input: {
      title: string
      prompt: string
      kind: ScheduleSchema.Kind
      at?: number
      everyMinutes?: number
      cron?: string
      timezone: string
    }): Attempt<{
      title: string
      prompt: string
      timezone: string
      at: number | null
      everyMinutes: number | null
      cron: string | null
    }> =>
      Effect.gen(function* () {
        const title = input.title.trim()
        if (!title) return yield* new RejectedError({ message: "Give the schedule a name", field: "title" })
        const prompt = input.prompt.trim()
        if (!prompt) return yield* new RejectedError({ message: "Write the prompt this schedule runs", field: "prompt" })
        const timezone = input.timezone.trim() || DEFAULT_TIMEZONE
        if (!ScheduleCron.isTimezone(timezone))
          return yield* new RejectedError({ message: "Choose a valid time zone", field: "timezone" })

        if (input.kind === "once" && input.at === undefined)
          return yield* new RejectedError({ message: "Choose when this schedule runs", field: "at" })
        if (input.kind === "interval" && (!input.everyMinutes || input.everyMinutes < 1))
          return yield* new RejectedError({ message: "An interval needs at least one minute", field: "everyMinutes" })
        if (input.kind === "cron") {
          if (!input.cron?.trim()) return yield* new RejectedError({ message: "Enter a cron expression", field: "cron" })
          const failure = cronFailure(input.cron)
          if (failure) return yield* new RejectedError({ message: failure, field: "cron" })
        }

        return {
          title,
          prompt,
          timezone,
          at: input.kind === "once" ? (input.at ?? null) : null,
          everyMinutes: input.kind === "interval" ? (input.everyMinutes ?? null) : null,
          cron: input.kind === "cron" ? (input.cron?.trim() ?? null) : null,
        }
      })

    const create = Effect.fn("Schedule.create")(function* (input: ScheduleSchema.CreateInput) {
      const valid = yield* validate({
        title: input.title,
        prompt: input.prompt,
        kind: input.kind,
        at: input.at,
        everyMinutes: input.everyMinutes,
        cron: input.cron,
        timezone: input.timezone ?? DEFAULT_TIMEZONE,
      })
      yield* directoryFor(input.projectID)

      const now = Date.now()
      const next = nextRunAt(
        {
          kind: input.kind,
          at: valid.at ?? undefined,
          everyMinutes: valid.everyMinutes ?? undefined,
          cron: valid.cron ?? undefined,
          timezone: valid.timezone,
        },
        now,
      )
      const info: ScheduleSchema.Info = {
        id: ScheduleSchema.ID.create(),
        title: valid.title,
        prompt: valid.prompt,
        agent: input.agent,
        model: input.model,
        projectID: input.projectID,
        kind: input.kind,
        at: valid.at ?? undefined,
        everyMinutes: valid.everyMinutes ?? undefined,
        cron: valid.cron ?? undefined,
        timezone: valid.timezone,
        enabled: true,
        paused: false,
        nextRunAt: next,
        time: { created: now, updated: now },
      }
      yield* db
        .insert(ScheduleTable)
        .values({
          id: info.id,
          title: info.title,
          prompt: info.prompt,
          agent: info.agent ?? null,
          model: info.model ?? null,
          project_v2_id: info.projectID ?? null,
          kind: info.kind,
          at: info.at ?? null,
          every_minutes: info.everyMinutes ?? null,
          cron: info.cron ?? null,
          timezone: info.timezone,
          enabled: true,
          paused: false,
          next_run_at: next,
          time_created: now,
          time_updated: now,
        })
        .run()
        .pipe(Effect.orDie)
      return info
    })

    const update = Effect.fn("Schedule.update")(function* (input: ScheduleSchema.UpdateInput) {
      const current = yield* get(input.id).pipe(
        Effect.catchTag("Schedule.NotFoundError", () =>
          Effect.fail(new RejectedError({ message: "That schedule no longer exists", field: "id" })),
        ),
      )
      const kind = input.kind ?? current.kind
      const valid = yield* validate({
        title: input.title ?? current.title,
        prompt: input.prompt ?? current.prompt,
        kind,
        at: input.at !== undefined ? (input.at ?? undefined) : current.at,
        everyMinutes: input.everyMinutes !== undefined ? (input.everyMinutes ?? undefined) : current.everyMinutes,
        cron: input.cron !== undefined ? (input.cron ?? undefined) : current.cron,
        timezone: input.timezone ?? current.timezone,
      })

      const next: ScheduleSchema.Info = {
        ...current,
        title: valid.title,
        prompt: valid.prompt,
        agent: input.agent !== undefined ? (input.agent ?? undefined) : current.agent,
        model: input.model !== undefined ? (input.model ?? undefined) : current.model,
        projectID: input.projectID !== undefined ? (input.projectID ?? undefined) : current.projectID,
        kind,
        at: valid.at ?? undefined,
        everyMinutes: valid.everyMinutes ?? undefined,
        cron: valid.cron ?? undefined,
        timezone: valid.timezone,
        enabled: input.enabled ?? current.enabled,
        time: { ...current.time, updated: Date.now() },
      }
      if (input.projectID !== undefined) yield* directoryFor(next.projectID)
      const due = !next.enabled || next.paused ? null : nextRunAt(next, Date.now())

      yield* db
        .update(ScheduleTable)
        .set({
          title: next.title,
          prompt: next.prompt,
          agent: next.agent ?? null,
          model: next.model ?? null,
          project_v2_id: next.projectID ?? null,
          kind: next.kind,
          at: next.at ?? null,
          every_minutes: next.everyMinutes ?? null,
          cron: next.cron ?? null,
          timezone: next.timezone,
          enabled: next.enabled,
          next_run_at: due,
          time_updated: next.time.updated,
        })
        .where(eq(ScheduleTable.id, next.id))
        .run()
        .pipe(Effect.orDie)
      return { ...next, nextRunAt: due }
    })

    const remove = Effect.fn("Schedule.remove")(function* (id: string) {
      const current = yield* get(id)
      if (current.sessionID) yield* sessions.interrupt(sessionID(current.sessionID)).pipe(Effect.ignore)
      yield* db.delete(ScheduleTable).where(eq(ScheduleTable.id, current.id)).run().pipe(Effect.orDie)
    })

    const setPaused = Effect.fn("Schedule.setPaused")(function* (id: string, paused: boolean) {
      const current = yield* get(id)
      // Resuming replans from now: a pause must not produce a burst of missed occurrences. A disabled
      // schedule stays unscheduled until it is enabled, even if its pause flag is cleared.
      const next = paused || !current.enabled ? null : nextRunAt(current, Date.now())
      const updated = Date.now()
      yield* db
        .update(ScheduleTable)
        .set({ paused, next_run_at: next, time_updated: updated })
        .where(eq(ScheduleTable.id, current.id))
        .run()
        .pipe(Effect.orDie)
      return { ...current, paused, nextRunAt: next, time: { ...current.time, updated } }
    })

    /** Claims one slot. The unique `(schedule, slot)` key makes a second claim a no-op. */
    const claim = (info: ScheduleSchema.Info, slot: number, trigger: ScheduleSchema.RunTrigger, attempt: number) =>
      Effect.gen(function* () {
        const run: ScheduleSchema.Run = {
          id: ScheduleSchema.RunID.make(`run_${crypto.randomUUID()}`),
          scheduleID: info.id,
          trigger,
          status: "queued",
          slot,
          attempt,
          time: { started: Date.now() },
        }
        const inserted = yield* db
          .insert(ScheduleRunTable)
          .values({
            id: run.id,
            schedule_id: run.scheduleID,
            trigger: run.trigger,
            status: run.status,
            slot: run.slot,
            attempt: run.attempt,
            time_started: run.time.started,
          })
          .onConflictDoNothing()
          .returning()
          .get()
          .pipe(Effect.orDie)
        return inserted ? run : undefined
      })

    const complete = (runID: ScheduleSchema.RunID, status: ScheduleSchema.RunStatus, error?: string) =>
      db
        .update(ScheduleRunTable)
        .set({ status, error: error ?? null, time_completed: Date.now() })
        .where(eq(ScheduleRunTable.id, runID))
        .run()
        .pipe(Effect.orDie, Effect.asVoid)

    const execute = Effect.fn("Schedule.execute")(function* (info: ScheduleSchema.Info, run: ScheduleSchema.Run) {
      const directory = yield* directoryFor(info.projectID)
      const existing = info.sessionID
        ? yield* sessions.get(sessionID(info.sessionID)).pipe(Effect.orElseSucceed(() => undefined))
        : undefined
      // A recurring job keeps one conversation, so its transcript and approvals accumulate in one
      // place instead of one throwaway session per occurrence.
      const target =
        existing?.id ??
        (
          yield* sessions.create({
            title: `Scheduled · ${info.title}`,
            projectV2ID: info.projectID,
            agent: info.agent,
            model: info.model,
            location: { directory },
          })
        ).id

      if (info.sessionID !== target)
        yield* db
          .update(ScheduleTable)
          .set({ session_id: target, time_updated: Date.now() })
          .where(eq(ScheduleTable.id, info.id))
          .run()
          .pipe(Effect.orDie)

      if (info.agent) yield* sessions.switchAgent({ sessionID: target, agent: info.agent }).pipe(Effect.ignore)
      if (info.model) yield* sessions.switchModel({ sessionID: target, model: info.model }).pipe(Effect.ignore)

      yield* sessions.prompt({
        sessionID: target,
        // The run ID is the prompt ID, so re-dispatching the same run cannot admit it twice.
        id: SessionMessage.ID.make(`msg_${run.id.slice(4).replace(/-/g, "")}`),
        text: info.prompt,
        delivery: "queue",
      })

      yield* db
        .update(ScheduleRunTable)
        .set({ status: "running", session_id: target })
        .where(eq(ScheduleRunTable.id, run.id))
        .run()
        .pipe(Effect.orDie)
      yield* db
        .update(ScheduleTable)
        .set({ last_run_at: Date.now(), time_updated: Date.now() })
        .where(eq(ScheduleTable.id, info.id))
        .run()
        .pipe(Effect.orDie)

      // Admission wakes execution asynchronously; the short pause lets the runner claim the turn
      // before `wait` starts observing idle.
      yield* Effect.sleep("1 second")
      const finished = yield* sessions.wait(target).pipe(Effect.timeoutOption(RUN_TIMEOUT))
      if (finished._tag === "None")
        return yield* complete(run.id, "interrupted", "The run did not finish within two hours.")
      const final = yield* sessions.get(target)
      yield* complete(
        run.id,
        final.outcome === "succeeded" ? "succeeded" : final.outcome === "failed" ? "failed" : "interrupted",
        final.outcome === "failed" ? "The agent run ended with an error." : undefined,
      )
    })

    const dispatch = (info: ScheduleSchema.Info, run: ScheduleSchema.Run) =>
      Effect.gen(function* () {
        yield* Ref.update(running, (set) => new Set(set).add(info.id))
        yield* execute(info, run).pipe(
          Effect.catchCause((cause) => complete(run.id, "failed", describe(Cause.squash(cause)))),
          Effect.ensuring(
            Ref.update(running, (set) => {
              const next = new Set(set)
              next.delete(info.id)
              return next
            }),
          ),
          Effect.forkScoped,
          Effect.provideService(Scope.Scope, scope),
        )
      })

    const reconcile = Effect.fn("Schedule.reconcile")(function* () {
      const now = Date.now()
      // A process that stopped mid-run leaves "running" behind. Recording it as interrupted keeps
      // the attempt visible without inventing a success or repeating work that may have happened.
      yield* db
        .update(ScheduleRunTable)
        .set({ status: "interrupted", error: "The server stopped before this run finished.", time_completed: now })
        .where(eq(ScheduleRunTable.status, "running"))
        .run()
        .pipe(Effect.orDie)

      // Recurring schedules keep running after a restart: a missing due time is replanned from now.
      const rows = yield* db
        .select()
        .from(ScheduleTable)
        .where(and(eq(ScheduleTable.enabled, true), eq(ScheduleTable.paused, false), isNotNull(ScheduleTable.session_id)))
        .all()
        .pipe(Effect.orDie)
      yield* Effect.forEach(
        rows.filter((row) => row.kind !== "once" && row.next_run_at === null),
        (row) => {
          const next = nextRunAt(fromRow(row), now)
          return db
            .update(ScheduleTable)
            .set({ next_run_at: next, time_updated: now })
            .where(eq(ScheduleTable.id, row.id))
            .run()
            .pipe(Effect.orDie)
        },
        { discard: true },
      )
    })

    const health = Effect.fn("Schedule.health")(function* () {
      const now = Date.now()
      const schedules = yield* db.select({ id: ScheduleTable.id }).from(ScheduleTable).all().pipe(Effect.orDie)
      const pending = yield* db
        .select({ id: ScheduleTable.id })
        .from(ScheduleTable)
        .where(
          and(
            eq(ScheduleTable.enabled, true),
            eq(ScheduleTable.paused, false),
            isNotNull(ScheduleTable.next_run_at),
            lte(ScheduleTable.next_run_at, now),
          ),
        )
        .all()
        .pipe(Effect.orDie)
      const active = yield* db
        .select({ id: ScheduleRunTable.id })
        .from(ScheduleRunTable)
        .where(eq(ScheduleRunTable.status, "running"))
        .all()
        .pipe(Effect.orDie)
      const ticked = yield* Ref.get(ticks)
      return {
        pid: process.pid,
        startedAt,
        heartbeatAt: ticked.last,
        tickCount: ticked.count,
        pending: pending.length,
        active: active.length,
        schedules: schedules.length,
      }
    })

    /** Records the occurrences a gap skipped, so the gap is visible instead of silently collapsed. */
    const recordMissed = (info: ScheduleSchema.Info, slot: number, now: number) =>
      Effect.gen(function* () {
        const missed = missedSlots(info, slot, now, MISSED_LIMIT)
        if (missed.length === 0) return

        yield* db
          .insert(ScheduleRunTable)
          .values(
            missed.map((at) => ({
              id: ScheduleSchema.RunID.make(`run_${crypto.randomUUID()}`),
              schedule_id: info.id,
              trigger: "scheduled" as const,
              status: "missed" as const,
              slot: at,
              attempt: 0,
              error: "The scheduler was not running when this occurrence was due.",
              time_started: at,
              time_completed: at,
            })),
          )
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie)
      })

    const tick = Effect.fn("Schedule.tick")(function* () {
      yield* Ref.update(ticks, (state) => ({ count: state.count + 1, last: Date.now() }))
      const now = Date.now()
      const due = yield* db
        .select()
        .from(ScheduleTable)
        .where(
          and(
            eq(ScheduleTable.enabled, true),
            eq(ScheduleTable.paused, false),
            isNotNull(ScheduleTable.next_run_at),
            lte(ScheduleTable.next_run_at, now),
          ),
        )
        .all()
        .pipe(Effect.orDie)

      let started = 0
      for (const row of due) {
        const info = fromRow(row)
        const slot = info.nextRunAt ?? now
        const run = yield* claim(info, slot, "scheduled", 0)
        // An on-time tick replans from its slot, so a short interval keeps its cadence instead of
        // drifting by however long the tick took. A tick that arrives after a gap must not replay the
        // whole backlog one tick at a time: it records the occurrences it skipped and resumes from
        // now. The claim above stops the same slot from firing twice either way.
        const late = now - slot > LATE_GRACE
        const next = info.kind === "once" ? null : nextRunAt(info, late ? now : slot)
        if (late && info.kind !== "once") yield* recordMissed(info, slot, now)
        yield* db
          .update(ScheduleTable)
          .set({ next_run_at: next, enabled: info.kind === "once" ? false : info.enabled, time_updated: now })
          .where(eq(ScheduleTable.id, info.id))
          .run()
          .pipe(Effect.orDie)
        if (!run) continue
        started += 1
        yield* dispatch(info, run)
      }
      return started
    })

    const runNow = Effect.fn("Schedule.runNow")(function* (id: string) {
      const info = yield* get(id).pipe(
        Effect.catchTag("Schedule.NotFoundError", () =>
          Effect.fail(new RejectedError({ message: "That schedule no longer exists", field: "id" })),
        ),
      )
      if ((yield* Ref.get(running)).has(info.id))
        return yield* new RejectedError({
          message: "This schedule is already running. Cancel it or wait for it to finish.",
        })
      const run = yield* claim(info, Date.now(), "manual", 0)
      if (!run) return yield* new RejectedError({ message: "Could not start the run. Try again." })
      yield* dispatch(info, run)
      return run
    })

    const retry = Effect.fn("Schedule.retry")(function* (runID: string) {
      const row = yield* db
        .select()
        .from(ScheduleRunTable)
        .where(eq(ScheduleRunTable.id, ScheduleSchema.RunID.make(runID)))
        .get()
        .pipe(Effect.orDie)
      if (!row) return yield* new NotFoundError({ id: runID })
      const info = yield* get(row.schedule_id)
      const run = yield* claim(info, Date.now(), "retry", row.attempt + 1)
      if (!run) return yield* new NotFoundError({ id: runID })
      yield* dispatch(info, run)
      return run
    })

    const cancel = Effect.fn("Schedule.cancel")(function* (id: string) {
      const info = yield* get(id)
      const active = yield* db
        .select()
        .from(ScheduleRunTable)
        .where(and(eq(ScheduleRunTable.schedule_id, info.id), eq(ScheduleRunTable.status, "running")))
        .all()
        .pipe(Effect.orDie)
      yield* Effect.forEach(
        active,
        (row) =>
          Effect.gen(function* () {
            if (row.session_id) yield* sessions.interrupt(sessionID(row.session_id)).pipe(Effect.ignore)
            yield* complete(row.id, "cancelled", "Stopped by the user.")
          }),
        { discard: true },
      )
      yield* Ref.update(running, (set) => {
        const next = new Set(set)
        next.delete(info.id)
        return next
      })
    })

    const runs = Effect.fn("Schedule.runs")(function* (id: string, limit = 25) {
      const rows = yield* db
        .select()
        .from(ScheduleRunTable)
        .where(eq(ScheduleRunTable.schedule_id, scheduleID(id)))
        .orderBy(desc(ScheduleRunTable.time_started))
        .limit(Math.min(100, Math.max(1, limit)))
        .all()
        .pipe(Effect.orDie)
      return rows.map(runFromRow)
    })

    // A restarted server is the normal case, not a failure: settle the bookkeeping before serving.
    yield* reconcile()

    return Service.of({
      list,
      get,
      create,
      update,
      remove,
      pause: (id) => setPaused(id, true),
      resume: (id) => setPaused(id, false),
      cancel,
      runNow,
      retry,
      runs,
      health,
      tick,
      reconcile,
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node, Session.node, ProjectV2.node] })
