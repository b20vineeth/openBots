import { Agent } from "@openbots/schema/agent"
import { Location } from "@openbots/schema/location"
import { Model } from "@openbots/schema/model"
import { ModelRouting } from "@openbots/schema/model-routing"
import { Money } from "@openbots/schema/money"
import { Permission } from "@openbots/schema/permission"
import { PositiveInt } from "@openbots/schema/schema"
import { TokenUsage } from "@openbots/schema/token-usage"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { LocationQuery, locationQueryOpenApi } from "./location.js"
import { AgentNotFoundError, ConflictError, ForbiddenError, InvalidRequestError } from "../errors.js"

const Scope = Schema.Literals(["global", "project"]).annotate({
  description: "The configuration document the agent is written to.",
})

const Draft = Schema.Struct({
  description: Schema.String.pipe(Schema.optional),
  mode: Schema.Literals(["subagent", "primary", "all"]),
  system: Schema.String.pipe(Schema.optional),
  hidden: Schema.Boolean.pipe(Schema.optional),
  color: Schema.String.pipe(Schema.optional),
  steps: PositiveInt.pipe(Schema.optional),
  routing: ModelRouting.Policy.pipe(Schema.optional),
  permissions: Permission.Ruleset.pipe(Schema.optional),
  icon: Schema.String.pipe(Schema.optional),
  capabilities: Schema.Array(Schema.String).pipe(Schema.optional),
  tools: Schema.Array(Schema.String).pipe(Schema.optional),
  skills: Schema.Array(Schema.String).pipe(Schema.optional),
  delegation: Agent.Delegation.pipe(Schema.optional),
}).annotate({ identifier: "Agent.Draft" })

const CreatePayload = Schema.Struct({
  id: Schema.String,
  scope: Scope,
  ...Draft.fields,
}).annotate({ identifier: "Agent.CreatePayload" })

const UpdatePayload = Schema.Struct({
  ...Draft.fields,
  revision: Schema.String.annotate({ description: "The revision of the list row this edit started from." }),
}).annotate({ identifier: "Agent.UpdatePayload" })

const DuplicatePayload = Schema.Struct({
  id: Schema.String.annotate({ description: "The new agent id." }),
  scope: Scope,
}).annotate({ identifier: "Agent.DuplicatePayload" })

const RevisionPayload = Schema.Struct({
  revision: Schema.String.annotate({ description: "The revision of the list row this action started from." }),
}).annotate({ identifier: "Agent.RevisionPayload" })

const HistoryEntry = Schema.Struct({
  id: Schema.String,
  title: Schema.String.pipe(Schema.optional),
  model: Model.Ref.pipe(Schema.optional),
  created: Schema.Number,
  updated: Schema.Number,
  idle: Schema.Number.pipe(Schema.optional),
  outcome: Schema.Literals(["succeeded", "failed", "interrupted"]).pipe(Schema.optional),
  cost: Money.USD,
  tokens: TokenUsage.Info,
}).annotate({ identifier: "Agent.HistoryEntry" })

const HistoryQuery = Schema.Struct({
  ...LocationQuery.fields,
  limit: Schema.NumberFromString.pipe(Schema.decodeTo(PositiveInt), Schema.optional),
}).annotate({ identifier: "Agent.HistoryQuery" })

const DeleteQuery = Schema.Struct({
  ...LocationQuery.fields,
  revision: Schema.String,
}).annotate({ identifier: "Agent.DeleteQuery" })

const errors = [AgentNotFoundError, InvalidRequestError, ConflictError, ForbiddenError] as const

export const AgentGroup = HttpApiGroup.make("server.agent")
  .add(
    HttpApiEndpoint.get("agent.list", "/api/agent", {
      query: LocationQuery,
      success: Location.response(Schema.Array(Agent.Info)),
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "agent.list",
          summary: "List agents",
          description: "Retrieve currently registered agents.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("agent.managed", "/api/agent/managed", {
      query: LocationQuery,
      success: Schema.Array(Agent.Managed),
      error: errors,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
      OpenApi.annotations({
        identifier: "agent.managed",
        summary: "List agents for management",
        description:
          "Retrieve registered agents with their origin, enabled state, and configuration revision, including disabled agents.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("agent.get", "/api/agent/:agentID", {
      params: { agentID: Agent.ID },
      query: LocationQuery,
      success: Location.response(Agent.Info),
      error: AgentNotFoundError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "agent.get",
          summary: "Get agent",
          description: "Retrieve a single currently registered agent.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.get("agent.managedGet", "/api/agent/:agentID/managed", {
      params: { agentID: Agent.ID },
      query: LocationQuery,
      success: Agent.Managed,
      error: errors,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
      OpenApi.annotations({
        identifier: "agent.managedGet",
        summary: "Get an agent for management",
        description: "Retrieve one agent, including a disabled custom agent, with its configuration revision.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("agent.create", "/api/agent", {
      query: LocationQuery,
      payload: CreatePayload,
      success: Agent.Managed,
      error: errors,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
      OpenApi.annotations({
        identifier: "agent.create",
        summary: "Create an agent",
        description: "Validate and write a custom agent into the selected configuration document.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.patch("agent.update", "/api/agent/:agentID", {
      params: { agentID: Agent.ID },
      query: LocationQuery,
      payload: UpdatePayload,
      success: Agent.Managed,
      error: errors,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
      OpenApi.annotations({
        identifier: "agent.update",
        summary: "Update an agent",
        description: "Rewrite an editable custom agent when its configuration revision still matches.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("agent.duplicate", "/api/agent/:agentID/duplicate", {
      params: { agentID: Agent.ID },
      query: LocationQuery,
      payload: DuplicatePayload,
      success: Agent.Managed,
      error: errors,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
      OpenApi.annotations({
        identifier: "agent.duplicate",
        summary: "Duplicate an agent",
        description: "Copy an agent's routing, instructions, and permissions into a new custom agent.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("agent.enable", "/api/agent/:agentID/enable", {
      params: { agentID: Agent.ID },
      query: LocationQuery,
      payload: RevisionPayload,
      success: Agent.Managed,
      error: errors,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
      OpenApi.annotations({
        identifier: "agent.enable",
        summary: "Enable an agent",
        description: "Remove the disabled override so the agent registers again.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("agent.disable", "/api/agent/:agentID/disable", {
      params: { agentID: Agent.ID },
      query: LocationQuery,
      payload: RevisionPayload,
      success: Agent.Managed,
      error: errors,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
      OpenApi.annotations({
        identifier: "agent.disable",
        summary: "Disable an agent",
        description: "Write a disabled override so the agent no longer registers; its definition is kept.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("agent.reset", "/api/agent/:agentID/reset", {
      params: { agentID: Agent.ID },
      query: LocationQuery,
      payload: RevisionPayload,
      success: Agent.Managed,
      error: errors,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
      OpenApi.annotations({
        identifier: "agent.reset",
        summary: "Reset a built-in agent",
        description: "Delete the built-in agent's configuration override so its immutable defaults return.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("agent.delete", "/api/agent/:agentID", {
      params: { agentID: Agent.ID },
      query: DeleteQuery,
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "agent.delete",
        summary: "Delete an agent",
        description: "Remove an editable custom agent from its configuration document. Session history is kept.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("agent.history", "/api/agent/:agentID/history", {
      params: { agentID: Agent.ID },
      query: HistoryQuery,
      success: Schema.Struct({ data: Schema.Array(HistoryEntry) }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "agent.history",
        summary: "Get agent execution history",
        description: "Recent sessions that ran under this agent, newest first.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "agent" }))
