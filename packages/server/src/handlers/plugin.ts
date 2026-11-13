import { PluginManagement } from "@openbots/core/plugin/management"
import { PluginUpdate } from "@openbots/core/plugin/update"
import {
  ConflictError,
  ForbiddenError,
  InvalidRequestError,
  ServiceUnavailableError,
} from "@openbots/protocol/errors"
import { Cause, Effect, Exit } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { response } from "../location"

const attempt = <A>(effect: Effect.Effect<A, PluginManagement.Failure>) =>
  effect.pipe(
    Effect.mapError((error) => {
      switch (error.code) {
        case "CONFLICT":
          return new ConflictError({ message: error.message, resource: "plugin" })
        case "FORBIDDEN":
          return new ForbiddenError({ message: error.message })
        case "UNAVAILABLE":
          return new ServiceUnavailableError({ message: error.message, service: "plugin" })
        case "INVALID":
        case "NOT_FOUND":
          return new InvalidRequestError({ message: error.message, field: error.field, kind: error.code })
      }
    }),
  )

export const PluginHandler = HttpApiBuilder.group(Api, "server.plugin", (handlers) =>
  handlers
    .handle("plugin.list", () =>
      Effect.gen(function* () {
        return yield* response(PluginManagement.Service.use((plugin) => plugin.list()))
      }),
    )
    .handle("plugin.check", (ctx) =>
      Effect.gen(function* () {
        const plugins = yield* PluginManagement.Service
        const inventory = yield* plugins.list()
        const targets = [
          ...new Set(
            inventory.flatMap((plugin) =>
              plugin.source.type === "package" && plugin.state.status !== "disabled" ? [plugin.source.target] : [],
            ),
          ),
        ].filter((target) => ctx.payload.target === undefined || target === ctx.payload.target)
        if (ctx.payload.target !== undefined && !targets.length)
          return yield* new InvalidRequestError({
            message: `Plugin package is not in the current server inventory: ${ctx.payload.target}`,
            field: "target",
          })
        const updates = yield* PluginUpdate.Service
        const outdated = new Map(
          yield* Effect.forEach(
            targets,
            (target) => updates.check(target, { refresh: true }).pipe(Effect.map((value) => [target, value] as const)),
            { concurrency: "unbounded" },
          ),
        )
        return yield* response(
          Effect.succeed(
            inventory.map((plugin) => {
              if (plugin.source.type !== "package" || !outdated.has(plugin.source.target)) return plugin
              return {
                ...plugin,
                source: {
                  type: "package" as const,
                  target: plugin.source.target,
                  ...(plugin.source.version ? { version: plugin.source.version } : {}),
                  ...(outdated.get(plugin.source.target) ? { outdated: true as const } : {}),
                  ...(plugin.source.updating ? { updating: true as const } : {}),
                },
              }
            }),
          ),
        )
      }),
    )
    .handle("plugin.update", (ctx) =>
      Effect.gen(function* () {
        const management = yield* PluginManagement.Service
        const inventory = new Set(
          (yield* management.list()).flatMap((plugin) =>
            plugin.source.type === "package" && plugin.state.status !== "disabled" ? [plugin.source.target] : [],
          ),
        )
        const unknown = ctx.payload.targets.filter((target) => !inventory.has(target))
        if (unknown.length)
          return yield* new InvalidRequestError({
            message: `Plugin packages are not in the current server inventory: ${unknown.join(", ")}`,
            field: "targets",
          })
        const updates = yield* PluginUpdate.Service
        // Let every update run to completion instead of interrupting the rest on the first failure.
        const failures = yield* Effect.forEach(
          ctx.payload.targets,
          (target) =>
            updates.update(target).pipe(
              Effect.exit,
              Effect.map((exit) => (Exit.isFailure(exit) ? [`${target}: ${Cause.pretty(exit.cause)}`] : [])),
            ),
          { concurrency: "unbounded" },
        ).pipe(Effect.map((results) => results.flat()))
        if (failures.length)
          return yield* new ServiceUnavailableError({
            message: `Failed to update plugin packages: ${failures.join("; ")}`,
            service: "plugin",
          })
      }),
    )
    .handle("plugin.preview", (ctx) =>
      PluginManagement.Service.use((plugin) => attempt(plugin.preview(ctx.payload))).pipe(response),
    )
    .handle("plugin.install", (ctx) =>
      PluginManagement.Service.use((plugin) => attempt(plugin.install(ctx.payload))).pipe(
        Effect.as(HttpApiSchema.NoContent.make()),
      ),
    )
    .handle("plugin.remove", (ctx) =>
      PluginManagement.Service.use((plugin) => attempt(plugin.remove(ctx.payload))).pipe(
        Effect.as(HttpApiSchema.NoContent.make()),
      ),
    )
    .handle("plugin.enabled", (ctx) =>
      PluginManagement.Service.use((plugin) => attempt(plugin.setEnabled(ctx.payload))).pipe(
        Effect.as(HttpApiSchema.NoContent.make()),
      ),
    )
    .handle("plugin.configure", (ctx) =>
      PluginManagement.Service.use((plugin) => attempt(plugin.configure(ctx.payload))).pipe(
        Effect.as(HttpApiSchema.NoContent.make()),
      ),
    ),
)
