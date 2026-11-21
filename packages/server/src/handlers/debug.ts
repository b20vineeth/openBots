import { LocationServiceMap } from "@openbots/core/location-service-map"
import { InvalidRequestError, UnknownError } from "@openbots/protocol/errors"
import { Global } from "@openbots/util/global"
import { HeapSnapshot } from "@openbots/util/heap-snapshot"
import { processTable } from "@openbots/util/process-table"
import { Effect, Option, RcMap } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import path from "node:path"
import { Api } from "../api"
import { requestRef } from "../location"

export const DebugHandler = HttpApiBuilder.group(Api, "server.debug", (handlers) =>
  Effect.gen(function* () {
    const global = yield* Global.Service
    return handlers
      .handle(
        "debug.heapDump",
        Effect.fn("server.debug.heapDump")(function* (ctx) {
          const directory = ctx.query.directory
          if (directory !== undefined && !path.isAbsolute(directory))
            return yield* new InvalidRequestError({ message: "directory must be an absolute path", field: "directory" })
          return yield* HeapSnapshot.write(directory ?? global.log).pipe(
            Effect.catch((cause) => {
              const ref = `err_${crypto.randomUUID().slice(0, 8)}`
              return Effect.logError("failed to write heap snapshot", { cause }).pipe(
                Effect.annotateLogs({ ref }),
                Effect.andThen(
                  // The reason (a missing permission, a file where the directory should be) is usually the caller's to fix.
                  Effect.fail(
                    new UnknownError({
                      message: `Failed to write heap snapshot: ${cause.cause instanceof Error ? cause.cause.message : cause.message}`,
                      ref,
                    }),
                  ),
                ),
              )
            }),
          )
        }),
      )
      .handle(
        "debug.location",
        Effect.fn(function* () {
          const locations = Option.getOrThrow(yield* Effect.serviceOption(LocationServiceMap.Service))
          return Array.from(yield* RcMap.keys(locations.rcMap))
        }),
      )
      .handle(
        "debug.processTable",
        Effect.fn("server.debug.processTable")(function* () {
          const table = processTable({ source: "server-tree" })

          if (!table.supported)
            return { supported: false, reason: table.unsupportedReason ?? "process table unavailable", entries: [] }

          // Read-only and bounded by the caller's request deadline; nothing is cached, so a later request always
          // observes the current process set.
          const entries = yield* Effect.promise(() => Promise.resolve(table.read()))

          return {
            supported: true,
            entries: entries.map((entry) => ({
              pid: entry.pid,
              parentPid: entry.parentPid,
              name: entry.name,
              startTime: entry.startTime,
              workingSetBytes: entry.workingSetBytes,
              privateBytes: entry.privateBytes,
              detail: entry.detail,
            })),
          }
        }),
      )
      .handle(
        "debug.location.evict",
        Effect.fn(function* (ctx) {
          const locations = Option.getOrThrow(yield* Effect.serviceOption(LocationServiceMap.Service))
          // Resolve through requestRef so the key matches the shape the location
          // middleware cached the services under.
          yield* locations.invalidate(
            yield* Effect.try({
              try: () => requestRef(ctx.request),
              catch: () => new InvalidRequestError({ message: "Conflicting header values", field: "request" }),
            }),
          )
        }),
      )
  }),
)
