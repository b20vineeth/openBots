export * as CapabilityCatalog from "./capability.js"

import { Capability } from "@openbots/schema/capability"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Context, Effect, Exit, Layer } from "effect"
import { Agent } from "./agent.js"
import { Mcp } from "./mcp/index.js"
import { OpenApiConnection } from "./openapi/connection.js"
import { Permission } from "./permission.js"
import { Skill } from "./skill.js"
import { SkillInstructions } from "./skill/instructions.js"
import { Tool } from "./tool.js"
import { McpTool } from "./tool/mcp.js"
import { UtcpConnection } from "./utcp/connection.js"

export const Info = Capability.Info
export type Info = Capability.Info
export const SourceStatus = Capability.SourceStatus
export type SourceStatus = Capability.SourceStatus
export const Catalog = Capability.Catalog
export type Catalog = Capability.Catalog

export type Projection = {
  readonly permissions: Permission.Ruleset
  /** A project's skill assignments; an undefined list leaves the location's skills unrestricted. */
  readonly assignments?: ReadonlyArray<SkillInstructions.Assignment>
  /**
   * Diagnostic projections keep denied capabilities in redacted form so callers can explain a denial.
   * Model-facing projections must leave this unset: a denied capability is then absent, not hidden.
   */
  readonly includeDenied?: boolean
  /** Restricts the projection to capabilities visible in one project; unset keeps every project's. */
  readonly projectID?: string
}

export interface Interface {
  readonly project: (input: Projection) => Effect.Effect<Catalog>
}

/** A read-only projection over Tool.Service, Skill.Service and the MCP lifecycle; it never registers anything. */
export class Service extends Context.Service<Service, Interface>()("@openbots/CapabilityCatalog") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const agentRegistry = yield* Agent.Service
    const tools = yield* Tool.Service
    const skills = yield* Skill.Service
    const mcp = yield* Mcp.Service
    const openapi = yield* OpenApiConnection.Service
    const utcp = yield* UtcpConnection.Service

    return Service.of({
      project: Effect.fn("CapabilityCatalog.project")(function* (input: Projection) {
        const loaded = yield* Effect.all(
          {
            agents: attempt(agentRegistry.list()),
            registered: attempt(tools.list()),
            installed: attempt(skills.list()),
            discovered: attempt(mcp.tools()),
            servers: attempt(mcp.servers()),
            openapiTools: attempt(openapi.tools()),
            openapiConnections: attempt(openapi.connections()),
            utcpTools: attempt(utcp.tools()),
            utcpConnections: attempt(utcp.connections()),
          },
          { concurrency: "unbounded" },
        )
        // The registry already resolved name collisions; this map only attributes a registered tool to
        // the server that announced it, so one MCP tool is not projected twice.
        const owners = new Map(
          (loaded.discovered ?? []).map((tool) => [McpTool.name(tool.server, tool.name), tool.server] as const),
        )
        const openapiTools = loaded.openapiTools ?? []
        const openapiConnections = loaded.openapiConnections ?? []
        const openapiOwners = new Map(openapiTools.map((tool) => [tool.name, tool.connection] as const))
        const openapiProjects = new Map(openapiConnections.map((connection) => [connection.id, connection.projectID] as const))
        const openapiRevisions = new Map(
          openapiConnections.map((connection) => [connection.id, connection.revision ?? revision([])] as const),
        )
        const utcpTools = loaded.utcpTools ?? []
        const utcpConnections = loaded.utcpConnections ?? []
        const utcpOwners = new Map(utcpTools.map((tool) => [tool.name, tool.connection] as const))
        const utcpProjects = new Map(utcpConnections.map((connection) => [connection.id, connection.projectID] as const))
        const utcpRevisions = new Map(
          utcpConnections.map((connection) => [connection.id, connection.revision ?? revision([])] as const),
        )
        const visibleOpenApi = (id: string) => {
          const connection = openapiOwners.get(id)
          if (connection === undefined || input.projectID === undefined) return true
          const projectID = openapiProjects.get(connection)
          return projectID === undefined || projectID === input.projectID
        }
        const visibleUtcp = (id: string) => {
          const connection = utcpOwners.get(id)
          if (connection === undefined || input.projectID === undefined) return true
          const projectID = utcpProjects.get(connection)
          return projectID === undefined || projectID === input.projectID
        }
        const visible = SkillInstructions.visible(loaded.installed ?? [], input.assignments)
        const skillGroups = [...Map.groupBy(visible, (skill) => skill.origin ?? "location")]
        const serverGroups = Map.groupBy(loaded.discovered ?? [], (tool) => tool.server)
        const registryRevision = revision((loaded.registered ?? []).map((tool) => `${tool.id}:${tool.description}`))
        const skillRevisions = new Map(
          skillGroups.map(
            ([origin, group]) =>
              [
                origin,
                revision(group.map((skill) => `${skill.id}:${skill.description ?? ""}:${skill.autoinvoke !== false}`)),
              ] as const,
          ),
        )
        const serverRevisions = new Map<string, string>(
          [...serverGroups].map(
            ([server, group]) =>
              [server, revision(group.map((tool) => `${tool.name}:${tool.description ?? ""}`))] as const,
          ),
        )
        const serverStates = new Map<string, Capability.SourceState>(
          (loaded.servers ?? []).map((server) => [server.name, serverState(server.status)] as const),
        )
        const openapiStates = new Map<string, Capability.SourceState>(
          openapiConnections.map((connection) => [connection.id, openapiState(connection.state)] as const),
        )
        const utcpStates = new Map<string, Capability.SourceState>(
          utcpConnections.map((connection) => [connection.id, openapiState(connection.state)] as const),
        )
        // A registration outlives the connection that announced it. Availability has to follow the
        // source's live state, or discovery offers a tool that execution would fail to reach.
        const outage = (id: string) => {
          const server = owners.get(id)
          const connection = openapiOwners.get(id)
          const provider = utcpOwners.get(id)
          return (
            unreachable("MCP server", server, server === undefined ? undefined : serverStates.get(server)) ??
            unreachable(
              "OpenAPI connection",
              connection,
              connection === undefined ? undefined : openapiStates.get(connection),
            ) ??
            unreachable("UTCP provider", provider, provider === undefined ? undefined : utcpStates.get(provider))
          )
        }

        const toolCapabilities = (loaded.registered ?? []).flatMap((tool) => {
          if (!visibleOpenApi(tool.id) || !visibleUtcp(tool.id)) return []
          const server = owners.get(tool.id)
          const connection = openapiOwners.get(tool.id)
          const provider = utcpOwners.get(tool.id)
          const origin =
            connection !== undefined
              ? {
                  source: { type: "openapi" as const, identifier: connection },
                  scope: openapiProjects.get(connection) === undefined ? ("location" as const) : ("project" as const),
                  revision: openapiRevisions.get(connection) ?? registryRevision,
                }
              : provider !== undefined
                ? {
                    source: { type: "utcp" as const, identifier: provider },
                    scope: utcpProjects.get(provider) === undefined ? ("location" as const) : ("project" as const),
                    revision: utcpRevisions.get(provider) ?? registryRevision,
                  }
                : {
                    source:
                      server === undefined
                        ? { type: "registry" as const, identifier: "tool" }
                        : { type: "mcp" as const, identifier: server },
                    scope: "location" as const,
                    revision: server === undefined ? registryRevision : (serverRevisions.get(server) ?? registryRevision),
                  }
          const capability = toolCapability(tool, origin, input, outage(tool.id))
          return capability === undefined ? [] : [capability]
        })
        const skillCapabilities = visible.flatMap((skill) => {
          const capability = skillCapability(
            skill,
            input,
            skillRevisions.get(skill.origin ?? "location") ?? revision([]),
          )
          return capability === undefined ? [] : [capability]
        })
        const agentRevision = revision(
          (loaded.agents ?? []).map(
            (agent) => `${agent.id}:${agent.name}:${agent.mode}:${agent.hidden}:${agent.description ?? ""}`,
          ),
        )
        // An agent is a delegation target, not a tool: it is discoverable and permission-scoped here, and
        // the subagent tool still decides whether a child session may run it.
        const agentCapabilities = (loaded.agents ?? []).flatMap((agent) => {
          if (agent.hidden) return []
          const state = Permission.evaluate("subagent", agent.id, input.permissions).effect
          if (state === "deny" && input.includeDenied !== true) return []
          const denied = state === "deny"
          const capability: Info = {
            id: Capability.ID.make(`agent:${agent.id}`),
            kind: "agent",
            name: agent.name,
            description: denied ? "Denied by policy." : (agent.description ?? `The ${agent.name} agent.`),
            source: { type: "agent", identifier: "agent" },
            scope: "location",
            permission: { action: "subagent", resource: agent.id, state },
            availability: denied ? "unavailable" : "available",
            ...(denied ? { unavailableReason: "Denied by policy." } : {}),
            loadable: false,
            executable: false,
            revision: agentRevision,
            provenance: {},
          }
          return [capability]
        })
        const sources: ReadonlyArray<SourceStatus> = [
          {
            type: "agent",
            identifier: "agent",
            state: loaded.agents === undefined ? "unavailable" : "ready",
            revision: agentRevision,
            capabilities: agentCapabilities.length,
          },
          {
            type: "registry",
            identifier: "tool",
            state: loaded.registered === undefined ? "unavailable" : "ready",
            revision: registryRevision,
            capabilities: toolCapabilities.filter((entry) => entry.source.type === "registry").length,
          },          ...openapiConnections
            .filter(
              (connection) =>
                input.projectID === undefined ||
                connection.projectID === undefined ||
                connection.projectID === input.projectID,
            )
            .map((connection) => ({
              type: "openapi" as const,
              identifier: connection.id,
              state: openapiState(connection.state),
              revision: connection.revision ?? revision([]),
              capabilities: toolCapabilities.filter(
                (entry) => entry.source.type === "openapi" && entry.source.identifier === connection.id,
              ).length,
            })),
          ...utcpConnections
            .filter(
              (connection) =>
                input.projectID === undefined ||
                connection.projectID === undefined ||
                connection.projectID === input.projectID,
            )
            .map((connection) => ({
              type: "utcp" as const,
              identifier: connection.id,
              state: openapiState(connection.state),
              revision: connection.revision ?? revision([]),
              capabilities: toolCapabilities.filter(
                (entry) => entry.source.type === "utcp" && entry.source.identifier === connection.id,
              ).length,
            })),
          ...skillGroups.map(([origin]) => ({
            type: "skill" as const,
            identifier: origin,
            state: "ready" as const,
            revision: skillRevisions.get(origin) ?? revision([]),
            capabilities: skillCapabilities.filter(
              (entry) => entry.source.type === "skill" && entry.source.identifier === origin,
            ).length,
          })),
          ...(loaded.servers === undefined && loaded.discovered === undefined
            ? // A source that could not even be listed stays visible as unavailable instead of disappearing.
              [{ type: "mcp" as const, identifier: "mcp", state: "unavailable" as const, revision: revision([]), capabilities: 0 }]
            : Array.from(new Set([...(loaded.servers ?? []).map((server) => server.name), ...serverGroups.keys()]))
                .toSorted(compare)
                .map((name) => ({
                  type: "mcp" as const,
                  identifier: name,
                  state: serverState((loaded.servers ?? []).find((server) => server.name === name)?.status),
                  revision: serverRevisions.get(name) ?? revision([]),
                  capabilities: toolCapabilities.filter(
                    (entry) => entry.source.type === "mcp" && entry.source.identifier === name,
                  ).length,
                }))),
        ]

        return {
          capabilities: [...toolCapabilities, ...agentCapabilities, ...skillCapabilities].toSorted((left, right) =>
            compare(left.id, right.id),
          ),
          sources,
        }
      }),
    })
  }),
)

function toolCapability(
  tool: { readonly id: string; readonly description: string; readonly options?: Tool.Options },
  origin: {
    readonly source: Info["source"]
    readonly scope: Info["scope"]
    readonly revision: string
  },
  input: Projection,
  outage: string | undefined,
): Info | undefined {
  const action = tool.options?.permission ?? tool.id
  const state = Permission.evaluate(action, "*", input.permissions).effect
  if (state === "deny" && input.includeDenied !== true) return undefined
  const denied = state === "deny"
  const availability = denied || outage !== undefined ? ("unavailable" as const) : ("available" as const)
  return {
    id: Capability.ID.make(`tool:${tool.id}`),
    kind: "tool",
    name: tool.id,
    description: denied ? "Denied by policy." : tool.description,
    source: origin.source,
    ...(tool.options?.namespace === undefined ? {} : { namespace: tool.options.namespace }),
    scope: origin.scope,
    permission: { action, resource: "*", state },
    availability,
    ...(denied || outage === undefined ? {} : { unavailableReason: outage }),
    loadable: false,
    executable: availability === "available",
    target: tool.id,
    revision: origin.revision,
    ranking: {
      ...(tool.options?.pinned === undefined ? {} : { pinned: tool.options.pinned }),
      codemode: tool.options?.codemode !== false,
    },
    provenance: origin.source.type === "mcp" ? { server: origin.source.identifier } : {},
  }
}

function skillCapability(skill: Skill.Info, input: Projection, revision: string): Info | undefined {
  const state = Permission.evaluate("skill", skill.id, input.permissions).effect
  if (state === "deny" && input.includeDenied !== true) return undefined
  const denied = state === "deny"
  return {
    id: Capability.ID.make(`skill:${skill.id}`),
    kind: "skill",
    name: skill.name,
    description: denied ? "Denied by policy." : (skill.description ?? ""),
    source: { type: "skill", identifier: skill.origin ?? "location" },
    scope: input.assignments === undefined ? "location" : "project",
    permission: { action: "skill", resource: skill.id, state },
    availability: denied ? "unavailable" : "available",
    loadable: !denied,
    executable: false,
    revision,
    ranking: { autoinvoke: skill.autoinvoke !== false },
    provenance: { path: skill.path },
  }
}

const unreachable = (label: string, source: string | undefined, state: Capability.SourceState | undefined) =>
  source !== undefined && state !== undefined && state !== "ready" ? `${label} "${source}" is ${state}.` : undefined

function openapiState(state: OpenApiConnection.ConnectionState["state"]): Capability.SourceState {
  if (state === "ready") return "ready"
  if (state === "loading") return "pending"
  if (state === "disabled") return "disabled"
  return "unavailable"
}

function serverState(status: Mcp.ServerInfo["status"] | undefined): Capability.SourceState {
  if (status === undefined) return "ready"
  if (status.status === "connected") return "ready"
  if (status.status === "pending") return "pending"
  if (status.status === "disabled") return "disabled"
  return "unavailable"
}

/** One source failing must not take the catalog or the step down with it. */
const attempt = <A>(effect: Effect.Effect<A>) =>
  effect.pipe(
    Effect.exit,
    Effect.map((exit) => (Exit.isSuccess(exit) ? exit.value : undefined)),
  )

const revision = (parts: ReadonlyArray<string>) => `v1:${parts.length}:${digest(parts.join("\0"))}`

// FNV-1a over the projected fields: cheap, dependency-free, and identical in Bun, Node and workerd.
const digest = (value: string) =>
  Array.from(value)
    .reduce((hash, character) => Math.imul(hash ^ (character.codePointAt(0) ?? 0), 0x01000193) >>> 0, 0x811c9dc5)
    .toString(16)
    .padStart(8, "0")

const compare = (left: string, right: string) => (left < right ? -1 : left > right ? 1 : 0)

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Agent.node, Mcp.node, OpenApiConnection.node, Skill.node, Tool.node, UtcpConnection.node],
})
