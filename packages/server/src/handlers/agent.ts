import { Agent } from "@openbots/core/agent"
import { AgentManagement } from "@openbots/core/agent-management"
import { Session } from "@openbots/core/session"
import { Effect } from "effect"
import { HttpApiBuilder, HttpApiSchema } from "effect/http-api"
import { AgentNotFoundError, ConflictError, ForbiddenError, InvalidRequestError } from "@openbots/protocol/errors"
import { Api } from "../api"
import { response } from "../location"

type ProtocolFailure = InvalidRequestError | ConflictError | ForbiddenError | AgentNotFoundError

/** Maps management failures onto the protocol's tagged errors, keeping the original message. */
const attempt = <A, R>(agentID: string, effect: Effect.Effect<A, AgentManagement.Failure, R>) =>
  effect.pipe(
    Effect.catch((error): Effect.Effect<never, ProtocolFailure> => {
      switch (error.code) {
        case "INVALID":
          return Effect.fail(new InvalidRequestError({ message: error.message, field: error.field }))
        case "CONFLICT":
          return Effect.fail(new ConflictError({ message: error.message, resource: "agent" }))
        case "FORBIDDEN":
          return Effect.fail(new ForbiddenError({ message: error.message }))
        case "NOT_FOUND":
          return Effect.fail(new AgentNotFoundError({ agentID, message: error.message }))
      }
    }),
  )

export const AgentHandler = HttpApiBuilder.group(Api, "server.agent", (handlers) =>
  handlers
    .handle("agent.list", () =>
      Effect.gen(function* () {
        return yield* response(Agent.Service.use((agent) => agent.list()))
      }),
    )
    .handle(
      "agent.get",
      Effect.fn(function* (ctx) {
        const agent = yield* Agent.Service.use((service) => service.get(ctx.params.agentID))
        if (!agent)
          return yield* new AgentNotFoundError({
            agentID: ctx.params.agentID,
            message: `Agent not found: ${ctx.params.agentID}`,
          })
        return yield* response(Effect.succeed(agent))
      }),
    )
    .handle(
      "agent.managed",
      Effect.fn(function* () {
        const rows = yield* AgentManagement.Service.use((service) => attempt("", service.list()))
        const session = yield* Session.Service
        const recent = yield* session.list({ limit: 100 }).pipe(Effect.catch(() => Effect.succeed(undefined)))
        if (!recent) return rows
        // The list is newest first, so the first session seen for an agent is its last execution.
        const last = new Map<string, { at: number; outcome?: "succeeded" | "failed" | "interrupted" }>()
        for (const item of recent.data) {
          if (item.agent === undefined) continue
          const id = String(item.agent)
          if (last.has(id)) continue
          last.set(id, {
            at: Number(item.time.updated),
            ...(item.outcome === undefined ? {} : { outcome: item.outcome }),
          })
        }
        return rows.map((row) => {
          const value = last.get(String(row.id))
          return value ? { ...row, last: value } : row
        })
      }),
    )
    .handle(
      "agent.managedGet",
      Effect.fn(function* (ctx) {
        return yield* AgentManagement.Service.use((service) =>
          attempt(ctx.params.agentID, service.get(ctx.params.agentID)),
        )
      }),
    )
    .handle(
      "agent.create",
      Effect.fn(function* (ctx) {
        return yield* AgentManagement.Service.use((service) =>
          attempt(
            ctx.payload.id,
            service.create({ id: ctx.payload.id, scope: ctx.payload.scope, draft: ctx.payload }),
          ),
        )
      }),
    )
    .handle(
      "agent.update",
      Effect.fn(function* (ctx) {
        return yield* AgentManagement.Service.use((service) =>
          attempt(
            ctx.params.agentID,
            service.update({
              id: ctx.params.agentID,
              draft: ctx.payload,
              revision: ctx.payload.revision,
            }),
          ),
        )
      }),
    )
    .handle(
      "agent.duplicate",
      Effect.fn(function* (ctx) {
        return yield* AgentManagement.Service.use((service) =>
          attempt(
            ctx.params.agentID,
            service.duplicate({
              id: ctx.params.agentID,
              newID: ctx.payload.id,
              scope: ctx.payload.scope,
            }),
          ),
        )
      }),
    )
    .handle(
      "agent.enable",
      Effect.fn(function* (ctx) {
        return yield* AgentManagement.Service.use((service) =>
          attempt(
            ctx.params.agentID,
            service.setEnabled({
              id: ctx.params.agentID,
              enabled: true,
              revision: ctx.payload.revision,
            }),
          ),
        )
      }),
    )
    .handle(
      "agent.disable",
      Effect.fn(function* (ctx) {
        return yield* AgentManagement.Service.use((service) =>
          attempt(
            ctx.params.agentID,
            service.setEnabled({
              id: ctx.params.agentID,
              enabled: false,
              revision: ctx.payload.revision,
            }),
          ),
        )
      }),
    )
    .handle(
      "agent.reset",
      Effect.fn(function* (ctx) {
        return yield* AgentManagement.Service.use((service) =>
          attempt(
            ctx.params.agentID,
            service.reset({ id: ctx.params.agentID, revision: ctx.payload.revision }),
          ),
        )
      }),
    )
    .handle(
      "agent.delete",
      Effect.fn(function* (ctx) {
        yield* AgentManagement.Service.use((service) =>
          attempt(ctx.params.agentID, service.remove({ id: ctx.params.agentID, revision: ctx.query.revision })),
        )
        return HttpApiSchema.NoContent.make()
      }),
    )
    .handle(
      "agent.history",
      Effect.fn(function* (ctx) {
        // Reading the row first reports an unknown agent as 404 instead of an empty history.
        yield* AgentManagement.Service.use((service) => attempt(ctx.params.agentID, service.get(ctx.params.agentID)))
        const session = yield* Session.Service
        const result = yield* session.list({ limit: ctx.query.limit ?? 50 }).pipe(
          Effect.mapError(
            () => new InvalidRequestError({ message: "The execution history request is invalid." }),
          ),
        )
        return {
          data: result.data
            .filter((item) => item.agent !== undefined && String(item.agent) === ctx.params.agentID)
            .map((item) => ({
              id: String(item.id),
              ...(item.title ? { title: item.title } : {}),
              ...(item.model ? { model: item.model } : {}),
              created: Number(item.time.created),
              updated: Number(item.time.updated),
              ...(item.time.idle === undefined ? {} : { idle: Number(item.time.idle) }),
              ...(item.outcome ? { outcome: item.outcome } : {}),
              cost: item.cost,
              tokens: item.tokens,
            })),
        }
      }),
    ),
)
