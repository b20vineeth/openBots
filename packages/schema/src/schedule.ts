export * as Schedule from "./schedule.js"

import { Schema } from "effect"
import { NonNegativeInt, optional, statics } from "./schema.js"
import { ascending } from "./identifier.js"
import { Agent } from "./agent.js"
import { Model } from "./model.js"
import { ProjectV2ID } from "./project-v2-id.js"

export const ID = Schema.String.check(Schema.isStartingWith("sch_")).pipe(
  Schema.brand("Schedule.ID"),
  Schema.annotate({ identifier: "Schedule.ID" }),
  statics((schema) => ({ create: () => schema.make("sch_" + ascending()) })),
)
export type ID = typeof ID.Type

export const RunID = Schema.String.check(Schema.isStartingWith("run_")).pipe(
  Schema.brand("Schedule.Run.ID"),
  Schema.annotate({ identifier: "Schedule.Run.ID" }),
)
export type RunID = typeof RunID.Type

/** A one-time run, a fixed interval, or a five-field cron expression. */
export const Kind = Schema.Literals(["once", "interval", "cron"]).annotate({ identifier: "Schedule.Kind" })
export type Kind = typeof Kind.Type

/** Derived from `enabled` and `paused`; never stored on its own. */
export const Status = Schema.Literals(["active", "paused", "disabled"]).annotate({ identifier: "Schedule.Status" })
export type Status = typeof Status.Type

export const RunStatus = Schema.Literals([
  "queued",
  "running",
  "succeeded",
  "failed",
  "cancelled",
  "interrupted",
  /** The scheduler was not running at this occurrence; recorded so a gap stays visible. */
  "missed",
]).annotate({ identifier: "Schedule.RunStatus" })
export type RunStatus = typeof RunStatus.Type

export const RunTrigger = Schema.Literals(["scheduled", "manual", "retry"]).annotate({
  identifier: "Schedule.RunTrigger",
})
export type RunTrigger = typeof RunTrigger.Type

const Time = Schema.Struct({ created: NonNegativeInt, updated: NonNegativeInt })

/**
 * One saved schedule.
 *
 * `sessionID` is the conversation this schedule keeps prompting, so a recurring job accumulates one
 * auditable transcript instead of scattering single messages. It is only set after the first run.
 */
export const Info = Schema.Struct({
  id: ID,
  title: Schema.String,
  prompt: Schema.String,
  agent: optional(Agent.ID),
  model: optional(Model.Ref),
  projectID: optional(ProjectV2ID),
  kind: Kind,
  /** Epoch milliseconds for a one-time schedule. */
  at: optional(NonNegativeInt),
  everyMinutes: optional(NonNegativeInt),
  cron: optional(Schema.String),
  /** IANA zone name; cron fields are read in this zone. */
  timezone: Schema.String,
  enabled: Schema.Boolean,
  paused: Schema.Boolean,
  nextRunAt: optional(Schema.NullOr(NonNegativeInt)),
  lastRunAt: optional(NonNegativeInt),
  sessionID: optional(Schema.String),
  time: Time,
}).annotate({ identifier: "Schedule.Info" })
export interface Info extends Schema.Schema.Type<typeof Info> {}

/**
 * Liveness of the process that executes schedules, so a client can tell a stopped worker from an
 * idle one. Times are epoch milliseconds; a missing heartbeat means no tick has completed yet.
 */
export const Health = Schema.Struct({
  pid: NonNegativeInt,
  startedAt: NonNegativeInt,
  /** Last completed tick; null until the first one, so a fresh worker is distinguishable from a stalled one. */
  heartbeatAt: Schema.NullOr(NonNegativeInt),
  tickCount: NonNegativeInt,
  /** Enabled, unpaused schedules whose next run time has arrived. */
  pending: NonNegativeInt,
  /** Run rows currently executing in this server (a crashed run is reconciled to interrupted). */
  active: NonNegativeInt,
  schedules: NonNegativeInt,
}).annotate({ identifier: "Schedule.Health" })
export interface Health extends Schema.Schema.Type<typeof Health> {}

export const CreateInput = Schema.Struct({
  title: Schema.String,
  prompt: Schema.String,
  agent: optional(Agent.ID),
  model: optional(Model.Ref),
  projectID: optional(ProjectV2ID),
  kind: Kind,
  at: optional(NonNegativeInt),
  everyMinutes: optional(NonNegativeInt),
  cron: optional(Schema.String),
  timezone: optional(Schema.String),
}).annotate({ identifier: "Schedule.CreateInput" })
export interface CreateInput extends Schema.Schema.Type<typeof CreateInput> {}

export const UpdateInput = Schema.Struct({
  /** The route's schedule id; kept as a plain string so the transport input stays portable. */
  id: Schema.String,
  title: optional(Schema.String),
  prompt: optional(Schema.String),
  agent: optional(Schema.NullOr(Agent.ID)),
  model: optional(Schema.NullOr(Model.Ref)),
  projectID: optional(Schema.NullOr(ProjectV2ID)),
  kind: optional(Kind),
  at: optional(Schema.NullOr(NonNegativeInt)),
  everyMinutes: optional(Schema.NullOr(NonNegativeInt)),
  cron: optional(Schema.NullOr(Schema.String)),
  timezone: optional(Schema.String),
  enabled: optional(Schema.Boolean),
}).annotate({ identifier: "Schedule.UpdateInput" })
export interface UpdateInput extends Schema.Schema.Type<typeof UpdateInput> {}

/** One execution attempt, kept as history rather than overwritten state. */
export const Run = Schema.Struct({
  id: RunID,
  scheduleID: ID,
  trigger: RunTrigger,
  status: RunStatus,
  /** The slot this run answers; a scheduled slot is claimed once. */
  slot: NonNegativeInt,
  attempt: NonNegativeInt,
  sessionID: optional(Schema.String),
  error: optional(Schema.String),
  time: Schema.Struct({ started: NonNegativeInt, completed: optional(NonNegativeInt) }),
}).annotate({ identifier: "Schedule.Run" })
export interface Run extends Schema.Schema.Type<typeof Run> {}
