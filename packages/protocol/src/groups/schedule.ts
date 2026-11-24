import { Schedule } from "@openbots/schema/schedule"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { InvalidRequestError } from "../errors.js"

const ListQuery = Schema.Struct({
  limit: Schema.optional(Schema.String),
})

const errors = [InvalidRequestError] as const

export const ScheduleGroup = HttpApiGroup.make("server.schedule")
  .add(
    HttpApiEndpoint.get("schedule.list", "/api/schedule", {
      success: Schema.Struct({ data: Schema.Array(Schedule.Info) }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.list",
        summary: "List schedules",
        description: "Every saved schedule on this server, newest first, with its next due time and status.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("schedule.create", "/api/schedule", {
      payload: Schedule.CreateInput,
      success: Schema.Struct({ data: Schedule.Info }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.create",
        summary: "Create schedule",
        description:
          "Save a one-time, interval, or cron schedule. Runs execute through the ordinary session runtime, so approvals and permissions still apply.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.patch("schedule.update", "/api/schedule/:scheduleID", {
      params: { scheduleID: Schema.String },
      payload: Schedule.UpdateInput,
      success: Schema.Struct({ data: Schedule.Info }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.update",
        summary: "Update schedule",
        description:
          "Change a schedule, including enabling or disabling it. The next due time is replanned from now; a paused or disabled schedule stays unscheduled.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("schedule.remove", "/api/schedule/:scheduleID", {
      params: { scheduleID: Schema.String },
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.remove",
        summary: "Delete schedule",
        description: "Delete a schedule and its run history. Conversations the schedule created are kept.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("schedule.pause", "/api/schedule/:scheduleID/pause", {
      params: { scheduleID: Schema.String },
      success: Schema.Struct({ data: Schedule.Info }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({ identifier: "schedule.pause", summary: "Pause schedule" }),
    ),
  )
  .add(
    HttpApiEndpoint.post("schedule.resume", "/api/schedule/:scheduleID/resume", {
      params: { scheduleID: Schema.String },
      success: Schema.Struct({ data: Schedule.Info }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.resume",
        summary: "Resume schedule",
        description: "Resume a paused schedule. Missed occurrences are not replayed in a burst.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("schedule.run", "/api/schedule/:scheduleID/run", {
      params: { scheduleID: Schema.String },
      success: Schema.Struct({ data: Schedule.Run }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.run",
        summary: "Run now",
        description: "Start one run immediately without changing the saved schedule. Refused while a run is active.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("schedule.cancel", "/api/schedule/:scheduleID/cancel", {
      params: { scheduleID: Schema.String },
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.cancel",
        summary: "Cancel active run",
        description: "Interrupt the schedule's active run through the session runtime.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("schedule.runs", "/api/schedule/:scheduleID/runs", {
      params: { scheduleID: Schema.String },
      query: ListQuery,
      success: Schema.Struct({ data: Schema.Array(Schedule.Run) }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.runs",
        summary: "List runs",
        description: "Execution history for one schedule, newest first, including errors.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("schedule.retry", "/api/schedule/runs/:runID/retry", {
      params: { runID: Schema.String },
      success: Schema.Struct({ data: Schedule.Run }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.retry",
        summary: "Retry a run",
        description: "Start a new attempt for a previous run, keeping the original attempt in history.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("schedule.health", "/api/scheduler/health", {
      success: Schema.Struct({ data: Schedule.Health }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "schedule.health",
        summary: "Scheduler health",
        description:
          "Liveness of the background worker that executes schedules: process id, heartbeat, tick count, and durable queue depth.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "schedule" }))
