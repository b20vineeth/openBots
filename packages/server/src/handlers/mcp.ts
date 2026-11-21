import { Config } from "@openbots/core/config"
import { Location } from "@openbots/core/location"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { Mcp } from "@openbots/core/mcp/index"
import { PtyTicket } from "@openbots/core/pty/ticket"
import { ForbiddenError, InvalidRequestError, McpServerNotFoundError } from "@openbots/protocol/errors"
import { PTY_CONNECT_TOKEN_HEADER, PTY_CONNECT_TOKEN_HEADER_VALUE } from "@openbots/protocol/groups/pty"
import { Effect, Queue } from "effect"
import { HttpServerResponse } from "effect/http"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { Socket } from "effect/socket"
import { Api } from "../api"
import { CorsConfig, isAllowedRequestOrigin } from "../cors"
import { headerOrUndefined } from "../headers"
import { locationErrors, requestRef, response } from "../location"
import { type Outbound, runPtySocket } from "./pty-socket"

const notFound = <A, R>(effect: Effect.Effect<A, Mcp.NotFoundError, R>) =>
  effect.pipe(Effect.mapError((error) => new McpServerNotFoundError({ server: error.server, message: error.message })))

/**
 * Summarizes a discovered tool. Tool schemas come from the MCP server, so they are read defensively rather than
 * trusted: an unusual or missing schema still lists the tool, with no parameters.
 */
function toolInfo(tool: Mcp.Tool): Mcp.ToolInfo {
  const schema = tool.inputSchema as { properties?: unknown; required?: unknown }
  const properties = typeof schema?.properties === "object" && schema.properties ? schema.properties : undefined
  const required = Array.isArray(schema?.required) ? schema.required : []

  return {
    name: tool.name,
    description: tool.description,
    parameters: properties
      ? Object.entries(properties).map(([name, value]) => {
          const property = (typeof value === "object" && value ? value : {}) as { type?: unknown; description?: unknown }

          return {
            name,
            type: typeof property.type === "string" ? property.type : "unknown",
            required: required.includes(name),
            description: typeof property.description === "string" ? property.description : undefined,
          }
        })
      : [],
  }
}

export const McpHandler = HttpApiBuilder.group(Api, "server.mcp", (handlers) =>
  Effect.gen(function* () {
    const locations = yield* LocationServiceMap.Service
    const cors = yield* CorsConfig
    const tickets = yield* PtyTicket.Service

    return handlers
      .handle(
        "mcp.list",
        Effect.fn(function* () {
          const service = yield* Mcp.Service
          return yield* response(service.servers())
        }),
      )
      .handle(
        "mcp.add",
        Effect.fn(function* (ctx) {
          const service = yield* Mcp.Service
          yield* service.add(ctx.params.server, ctx.payload.config)
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.remove",
        Effect.fn(function* (ctx) {
          const service = yield* Mcp.Service
          yield* notFound(service.remove(ctx.params.server))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.connect",
        Effect.fn(function* (ctx) {
          const service = yield* Mcp.Service
          yield* notFound(service.connect(ctx.params.server))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.disconnect",
        Effect.fn(function* (ctx) {
          const service = yield* Mcp.Service
          yield* notFound(service.disconnect(ctx.params.server))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.tools",
        Effect.fn(function* () {
          const service = yield* Mcp.Service
          const [servers, tools] = yield* Effect.all([service.servers(), service.tools()])
          return yield* response(
            Effect.succeed(
              servers.map((server) => ({
                server: server.name,
                tools: tools.filter((tool) => tool.server === server.name).map(toolInfo),
              })),
            ),
          )
        }),
      )
      .handle(
        "mcp.save",
        Effect.fn(function* (ctx) {
          const config = yield* Config.Service
          const service = yield* Mcp.Service
          if (!config.updateMcp) return yield* Effect.die(new Error("MCP configuration updates are unavailable"))
          yield* config
            .updateMcp({ scope: ctx.payload.scope, servers: { [ctx.params.server]: ctx.payload.config } })
            .pipe(Effect.orDie)
          // Writing config is asynchronous for other listeners; reload here so the response reflects the new set.
          yield* service.reload()
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.delete",
        Effect.fn(function* (ctx) {
          const config = yield* Config.Service
          const service = yield* Mcp.Service
          if (!config.updateMcp) return yield* Effect.die(new Error("MCP configuration updates are unavailable"))
          yield* config
            .updateMcp({ scope: ctx.query.scope, servers: { [ctx.params.server]: null } })
            .pipe(Effect.orDie)
          // Removing the definition also drops a runtime-only entry under the same name; nothing to remove is fine.
          yield* service.remove(ctx.params.server).pipe(Effect.catchTag("MCP.NotFoundError", () => Effect.void))
          return HttpApiSchema.NoContent.make()
        }),
      )
      .handle(
        "mcp.resource.catalog",
        Effect.fn(function* () {
          const service = yield* Mcp.Service
          return yield* response(service.resourceCatalog())
        }),
      )
      .handle(
        "mcp.clientToken",
        Effect.fn(function* (ctx) {
          // The custom header forces a CORS preflight, so cross-origin pages cannot mint tickets.
          if (
            headerOrUndefined(ctx.headers, PTY_CONNECT_TOKEN_HEADER) !== PTY_CONNECT_TOKEN_HEADER_VALUE ||
            !isAllowedRequestOrigin(ctx.request.headers.origin, ctx.request.headers.host, cors)
          )
            return yield* new ForbiddenError({ message: "Invalid client MCP connect token request" })
          const location = yield* Location.Service
          return yield* response(
            tickets.issue({
              mcpClient: ctx.query.name,
              directory: location.directory,
              workspaceID: location.workspaceID,
            }),
          )
        }),
      )
      .handleRaw(
        "mcp.client",
        Effect.fn("McpHandler.client")(function* (ctx) {
          if (!isAllowedRequestOrigin(ctx.request.headers.origin, ctx.request.headers.host, cors))
            return HttpServerResponse.empty({ status: 403 })

          const name = ctx.query.name
          const ref = LocationServiceMap.canonical(
            yield* Effect.try({
              try: () => requestRef(ctx.request),
              catch: () => new InvalidRequestError({ message: "Conflicting header values", field: "request" }),
            }),
          )
          if (
            ctx.query.ticket &&
            !(yield* tickets.consume({
              ticket: ctx.query.ticket,
              mcpClient: name,
              directory: ref.directory,
              workspaceID: ref.workspaceID,
            }))
          )
            return HttpServerResponse.empty({ status: 403 })

          return yield* Effect.gen(function* () {
            const mcp = yield* Mcp.Service
            const { McpSocketClient } = yield* Effect.promise(() => import("@openbots/core/mcp/socket-client"))
            const socket = yield* Effect.orDie(ctx.request.upgrade)
            const outbox = yield* Queue.unbounded<Outbound>()
            const state = { attached: false, disconnected: false }
            const transport = McpSocketClient.make({
              send: (text) => Queue.offerUnsafe(outbox, text),
              // A failed attach closes the transport before reporting the error; ignore that close so the
              // socket closes with 1011 below instead of a normal 1000.
              close: (code, reason) => {
                if (state.attached) Queue.offerUnsafe(outbox, new Socket.CloseEvent(code, reason))
              },
            })
            const decoder = new TextDecoder()
            // The attachment lives in this scope, so it ends with the socket.
            yield* mcp.attach(name, transport).pipe(
              Effect.tap(() =>
                Effect.sync(() => {
                  state.attached = true
                }),
              ),
              Effect.catch((error) =>
                state.disconnected
                  ? Effect.logInfo("client MCP disconnected during initialize", { name, error: error.message })
                  : Effect.logError("client MCP attach failed", { name, error: error.message }).pipe(
                      Effect.andThen(
                        Effect.sync(() => Queue.offerUnsafe(outbox, new Socket.CloseEvent(1011, "attach failed"))),
                      ),
                    ),
              ),
              Effect.forkScoped,
            )
            yield* runPtySocket({
              socket,
              outbox,
              // Frames should be text, but binary frames are accepted and decoded as UTF-8.
              onMessage: (message) =>
                Effect.sync(() => transport.deliver(typeof message === "string" ? message : decoder.decode(message))),
              detach: () => {
                state.disconnected = true
                transport.ended()
              },
            })
            return HttpServerResponse.empty()
          }).pipe(Effect.scoped, Effect.provide(locations.get(ref)), locationErrors)
        }),
      )
  }),
)
