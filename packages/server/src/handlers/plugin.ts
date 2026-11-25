import { ExtensionApproval } from "@openbots/core/extension-repository/approval"
import { PluginManagement } from "@openbots/core/plugin/management"
import { PluginUpdate } from "@openbots/core/plugin/update"
import {
  ConflictError,
  ForbiddenError,
  InvalidRequestError,
  ServiceUnavailableError,
} from "@openbots/protocol/errors"
import { Cause, Effect, Exit, Option, Schema } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Api } from "../api"
import { acting } from "../identity"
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

const decodeID = Schema.decodeUnknownOption(ExtensionApproval.ID)

/** The request an update approval is bound to, stated exactly as the approval path states it. */
const updateRequest = (target: string): ExtensionApproval.Request => ({
  operation: "update",
  kind: "plugin",
  target,
  scope: { type: "global" },
  source: PluginManagement.describeTarget(target),
  permissions: ["server"],
  dependencies: [],
  scripts: [],
  credentials: [],
})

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
        const caller = yield* acting()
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
        const unapproved = ctx.payload.targets.filter((target) => !ctx.payload.approvals[target])
        if (unapproved.length)
          return yield* new ForbiddenError({
            message: `Updating a plugin needs a server-issued approval per package: ${unapproved.join(", ")}`,
          })
        const approvals = yield* ExtensionApproval.Service
        // Spend every approval before any update starts, so a target cannot be updated twice with one answer.
        yield* Effect.forEach(
          ctx.payload.targets,
          (target) =>
            Effect.gen(function* () {
              const id = yield* decode(ctx.payload.approvals[target]!)
              yield* approvals
                .consume({ id, request: updateRequest(target), actor: caller.actor, projectID: caller.projectID })
                .pipe(
                  Effect.mapError((error) =>
                    error.code === "CHANGED"
                      ? new ConflictError({ message: error.message, resource: "extension-approval" })
                      : new ForbiddenError({ message: error.message }),
                  ),
                )
            }),
          { concurrency: 1 },
        )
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
    .handle("plugin.approval", (ctx) =>
      Effect.gen(function* () {
        const caller = yield* acting()
        const management = yield* PluginManagement.Service
        const view = yield* attempt(
          management.requestApproval({
            action: ctx.payload.action,
            ...(ctx.payload.source === undefined ? {} : { source: ctx.payload.source }),
            ...(ctx.payload.options === undefined ? {} : { options: ctx.payload.options }),
            ...(ctx.payload.target === undefined ? {} : { target: ctx.payload.target }),
            actor: caller.actor,
            projectID: caller.projectID,
          }),
        )
        return yield* response(Effect.succeed(view))
      }),
    )
    .handle("plugin.preview", (ctx) =>
      PluginManagement.Service.use((plugin) => attempt(plugin.preview(ctx.payload))).pipe(response),
    )
    .handle("plugin.install", (ctx) =>
      Effect.gen(function* () {
        const caller = yield* acting()
        const management = yield* PluginManagement.Service
        yield* attempt(
          management.install({
            source: ctx.payload.source,
            approval: ctx.payload.approval,
            ...(ctx.payload.options === undefined ? {} : { options: ctx.payload.options }),
            actor: caller.actor,
            projectID: caller.projectID,
          }),
        )
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle("plugin.remove", (ctx) =>
      Effect.gen(function* () {
        const caller = yield* acting()
        const management = yield* PluginManagement.Service
        yield* attempt(
          management.remove({ target: ctx.payload.target, approval: ctx.payload.approval, actor: caller.actor, projectID: caller.projectID }),
        )
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle("plugin.enabled", (ctx) =>
      Effect.gen(function* () {
        const caller = yield* acting()
        const management = yield* PluginManagement.Service
        yield* attempt(
          management.setEnabled({
            target: ctx.payload.target,
            enabled: ctx.payload.enabled,
            ...(ctx.payload.approval === undefined ? {} : { approval: ctx.payload.approval }),
            actor: caller.actor,
            projectID: caller.projectID,
          }),
        )
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle("plugin.configure", (ctx) =>
      Effect.gen(function* () {
        const caller = yield* acting()
        const management = yield* PluginManagement.Service
        yield* attempt(
          management.configure({
            target: ctx.payload.target,
            options: ctx.payload.options,
            actor: caller.actor,
            projectID: caller.projectID,
          }),
        )
        return HttpApiSchema.NoContent.make()
      }),
    ),
)

/** A stored approval id that this build recognizes; anything else is a bad request, not a denial. */
function decode(value: string) {
  const decoded = decodeID(value)
  return Option.isSome(decoded)
    ? Effect.succeed(decoded.value)
    : Effect.fail(new InvalidRequestError({ message: "That approval id is not valid.", field: "approvals" }))
}
