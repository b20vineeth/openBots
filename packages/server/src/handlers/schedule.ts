import { Schedule as ScheduleService } from "@openbots/core/schedule"
import { InvalidRequestError } from "@openbots/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"

const invalid = (error: { readonly message: string; readonly field?: string }) =>
  new InvalidRequestError({ message: error.message, field: error.field })

const missing = (id: string) => new InvalidRequestError({ message: `No schedule with id ${id}`, field: "id" })

const parseLimit = (value: string | undefined) => {
  if (value === undefined) return undefined
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

export const ScheduleHandler = HttpApiBuilder.group(Api, "server.schedule", (handlers) =>
  handlers
    .handle(
      "schedule.list",
      Effect.fn("ScheduleHandler.list")(function* () {
        const schedule = yield* ScheduleService.Service
        return { data: yield* schedule.list() }
      }),
    )
    .handle(
      "schedule.create",
      Effect.fn("ScheduleHandler.create")(function* (ctx) {
        const schedule = yield* ScheduleService.Service
        return { data: yield* schedule.create(ctx.payload).pipe(Effect.mapError(invalid)) }
      }),
    )
    .handle(
      "schedule.update",
      Effect.fn("ScheduleHandler.update")(function* (ctx) {
        const schedule = yield* ScheduleService.Service
        return {
          data: yield* schedule
            .update({ ...ctx.payload, id: ctx.params.scheduleID })
            .pipe(Effect.mapError(invalid)),
        }
      }),
    )
    .handle(
      "schedule.remove",
      Effect.fn("ScheduleHandler.remove")(function* (ctx) {
        const schedule = yield* ScheduleService.Service
        yield* schedule
          .remove(ctx.params.scheduleID)
          .pipe(Effect.catchTag("Schedule.NotFoundError", () => Effect.fail(missing(ctx.params.scheduleID))))
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle(
      "schedule.pause",
      Effect.fn("ScheduleHandler.pause")(function* (ctx) {
        const schedule = yield* ScheduleService.Service
        return {
          data: yield* schedule
            .pause(ctx.params.scheduleID)
            .pipe(Effect.catchTag("Schedule.NotFoundError", () => Effect.fail(missing(ctx.params.scheduleID)))),
        }
      }),
    )
    .handle(
      "schedule.resume",
      Effect.fn("ScheduleHandler.resume")(function* (ctx) {
        const schedule = yield* ScheduleService.Service
        return {
          data: yield* schedule
            .resume(ctx.params.scheduleID)
            .pipe(Effect.catchTag("Schedule.NotFoundError", () => Effect.fail(missing(ctx.params.scheduleID)))),
        }
      }),
    )
    .handle(
      "schedule.run",
      Effect.fn("ScheduleHandler.run")(function* (ctx) {
        const schedule = yield* ScheduleService.Service
        return { data: yield* schedule.runNow(ctx.params.scheduleID).pipe(Effect.mapError(invalid)) }
      }),
    )
    .handle(
      "schedule.cancel",
      Effect.fn("ScheduleHandler.cancel")(function* (ctx) {
        const schedule = yield* ScheduleService.Service
        yield* schedule
          .cancel(ctx.params.scheduleID)
          .pipe(Effect.catchTag("Schedule.NotFoundError", () => Effect.fail(missing(ctx.params.scheduleID))))
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle(
      "schedule.runs",
      Effect.fn("ScheduleHandler.runs")(function* (ctx) {
        const schedule = yield* ScheduleService.Service
        return { data: yield* schedule.runs(ctx.params.scheduleID, parseLimit(ctx.query.limit)) }
      }),
    )
    .handle(
      "schedule.health",
      Effect.fn("ScheduleHandler.health")(function* () {
        const schedule = yield* ScheduleService.Service
        return { data: yield* schedule.health() }
      }),
    )
    .handle(
      "schedule.retry",
      Effect.fn("ScheduleHandler.retry")(function* (ctx) {
        const schedule = yield* ScheduleService.Service
        return {
          data: yield* schedule
            .retry(ctx.params.runID)
            .pipe(Effect.catchTag("Schedule.NotFoundError", () => Effect.fail(missing(ctx.params.runID)))),
        }
      }),
    ),
)
