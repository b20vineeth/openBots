import { Location } from "@openbots/schema/location"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { InvalidRequestError, UnknownError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

// One OS process as the memory accounting walks it. Deliberately narrow: identity, parentage and byte counters.
// No paths, command lines or environment reach the wire.
export const ProcessTableEntry = Schema.Struct({
  pid: Schema.Int,
  parentPid: Schema.Int,
  name: Schema.String,
  startTime: Schema.NullOr(Schema.Int),
  workingSetBytes: Schema.NullOr(Schema.Int),
  privateBytes: Schema.NullOr(Schema.Int),
  detail: Schema.NullOr(Schema.String),
}).annotate({ identifier: "Debug.ProcessTableEntry" })
export type ProcessTableEntry = typeof ProcessTableEntry.Type

export const ProcessTable = Schema.Struct({
  supported: Schema.Boolean,
  reason: Schema.optional(Schema.String),
  entries: Schema.Array(ProcessTableEntry),
}).annotate({ identifier: "Debug.ProcessTable" })
export type ProcessTable = typeof ProcessTable.Type

export const DebugGroup = HttpApiGroup.make("server.debug")
  .add(
    HttpApiEndpoint.post("debug.heapDump", "/api/debug/heap-dump", {
      query: Schema.Struct({
        directory: Schema.String.pipe(
          Schema.optional,
          Schema.annotate({
            description:
              "Absolute server-local directory to write the snapshot into, created when missing. Defaults to the server's log directory.",
          }),
        ),
      }),
      success: Schema.Struct({
        path: Schema.String,
        pid: Schema.Int,
        memory: Schema.Struct({
          rss: Schema.Number,
          heapTotal: Schema.Number,
          heapUsed: Schema.Number,
          external: Schema.Number,
          arrayBuffers: Schema.Number,
        }).annotate({
          description:
            "The server process's memory in bytes, read just before the snapshot (Node's process.memoryUsage()). rss covers native memory the snapshot cannot show.",
        }),
      }),
      error: [InvalidRequestError, UnknownError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "debug.heapDump",
        summary: "Write a heap snapshot",
        description:
          "Write a JavaScript heap snapshot of the server process into its log directory, or the requested directory, and return the server-local path once the file is complete. Pauses the server while the heap serializes and can temporarily increase its memory use. The snapshot can contain credentials, prompts, and file contents.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("debug.location", "/api/debug/location", {
      success: Schema.Array(Location.PublicRef),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "debug.location.list",
        summary: "List loaded locations",
        description: "List locations currently loaded by the server.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("debug.location.evict", "/api/debug/location", {
      query: LocationQuery,
      success: HttpApiSchema.NoContent,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "debug.location.evict",
          summary: "Evict a loaded location",
          description: "Dispose the requested location's cached services so its next use boots them fresh.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("debug.processTable", "/api/debug/process-table", {
      success: ProcessTable,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "debug.processTable",
        summary: "Read the OS process table",
        description:
          "Return the read-only process table the memory accounting walks: pid, parent pid, executable name, creation time and resident/private byte counters. Contains no paths or command lines. Platforms without a provider answer supported: false with a reason.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "debug" }))
