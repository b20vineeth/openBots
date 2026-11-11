import { EnvironmentVariables } from "@openbots/core/environment-variables"
import { InvalidRequestError } from "@openbots/protocol/errors"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"

const invalid = (error: EnvironmentVariables.Failure) =>
  new InvalidRequestError({ message: error.message, kind: error.code, field: error.field })

const parsePage = (value: string | undefined) => {
  if (value === undefined) return undefined
  const parsed = Number(value)
  return Number.isInteger(parsed) && parsed > 0 ? parsed : undefined
}

export const EnvironmentHandler = HttpApiBuilder.group(Api, "server.environment", (handlers) =>
  handlers
    .handle(
      "environment.list",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return {
          data: yield* environment.list({
            search: ctx.query.search,
            type: ctx.query.type,
            filter: ctx.query.filter,
            projectID: ctx.query.projectID,
            profile: ctx.query.profile,
            integration: ctx.query.integration,
            page: parsePage(ctx.query.page),
            pageSize: parsePage(ctx.query.pageSize),
          }),
        }
      }),
    )
    .handle(
      "environment.get",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return {
          data: yield* environment.get(ctx.params.variableID).pipe(Effect.mapError(invalid)),
        }
      }),
    )
    .handle(
      "environment.create",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return {
          data: yield* environment.create(ctx.payload).pipe(Effect.mapError(invalid)),
        }
      }),
    )
    .handle(
      "environment.update",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return {
          data: yield* environment
            .update({ ...ctx.payload, variableID: ctx.params.variableID })
            .pipe(Effect.mapError(invalid)),
        }
      }),
    )
    .handle(
      "environment.remove",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        yield* environment.remove(ctx.params.variableID).pipe(Effect.mapError(invalid))
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle(
      "environment.options",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return { data: yield* environment.options({ projectID: ctx.query.projectID }) }
      }),
    )
    .handle(
      "environment.defaults",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return { data: yield* environment.defaults({ projectID: ctx.query.projectID }) }
      }),
    )
    .handle(
      "environment.setDefaults",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return { data: yield* environment.setDefaults(ctx.payload).pipe(Effect.mapError(invalid)) }
      }),
    )
    .handle(
      "environment.export",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return { data: yield* environment.exportVariables(ctx.payload) }
      }),
    )
    .handle(
      "environment.import",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return { data: yield* environment.importVariables(ctx.payload).pipe(Effect.mapError(invalid)) }
      }),
    )
    .handle(
      "environment.reveal",
      Effect.fn(function* (ctx) {
        const environment = yield* EnvironmentVariables.Service
        return { data: { value: yield* environment.reveal(ctx.params.variableID).pipe(Effect.mapError(invalid)) } }
      }),
    ),
)
