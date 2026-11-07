import { beforeEach, describe, expect } from "bun:test"
import { Agent } from "@openbots/core/agent"
import { CapabilityCatalog } from "@openbots/core/capability"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Image } from "@openbots/core/image"
import { Mcp } from "@openbots/core/mcp/index"
import { OpenApiConnection } from "@openbots/core/openapi/connection"
import { Permission } from "@openbots/core/permission"
import { AbsolutePath } from "@openbots/core/schema"
import { SessionMessage } from "@openbots/core/session/message"
import { SessionSchema } from "@openbots/core/session/schema"
import { Skill } from "@openbots/core/skill"
import { Tool } from "@openbots/core/tool"
import { UtcpConnection } from "@openbots/core/utcp/connection"
import { Capability } from "@openbots/schema/capability"
import type { Info } from "@openbots/schema/tool"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Effect, Layer, Schema } from "effect"
import { testEffect } from "./lib/effect"

const mcpFixture: { tools: Mcp.Tool[]; servers: Mcp.ServerInfo[]; failing: boolean } = {
  tools: [],
  servers: [],
  failing: false,
}

const mcpLayer = Layer.mock(Mcp.Service, {
  tools: () => (mcpFixture.failing ? Effect.die(new Error("mcp unavailable")) : Effect.sync(() => [...mcpFixture.tools])),
  servers: () =>
    mcpFixture.failing ? Effect.die(new Error("mcp unavailable")) : Effect.sync(() => [...mcpFixture.servers]),
})

const agentFixture: Agent.Info[] = []
const agentLayer = Layer.mock(Agent.Service, { list: () => Effect.sync(() => [...agentFixture]) })

// Tool.node normalizes tool images; no capability path reaches it, so the mock only has to exist.
const imageLayer = Layer.mock(Image.Service, { normalize: () => Effect.die(new Error("unused")) })

// OpenAPI connections have their own suite; this one only needs the catalog's projection over an empty registry.
const openapiLayer = Layer.mock(OpenApiConnection.Service, {
  tools: () => Effect.succeed([]),
  connections: () => Effect.succeed([]),
})

// UTCP providers have their own suite; this one only needs the catalog's projection over an empty registry.
const utcpLayer = Layer.mock(UtcpConnection.Service, {
  tools: () => Effect.succeed([]),
  connections: () => Effect.succeed([]),
})

// Group every service the tests call: a layer group only exposes its roots, not their private dependencies.
const capabilityLayer = AppNodeBuilder.build(
  LayerNode.group([CapabilityCatalog.node, Skill.node, Tool.node]),
  [
    Agent.node.replace(agentLayer),
    Mcp.node.replace(mcpLayer),
    OpenApiConnection.node.replace(openapiLayer),
    UtcpConnection.node.replace(utcpLayer),
    Image.node.replace(imageLayer),
  ],
)
const it = testEffect(capabilityLayer)

const allow = Permission.merge([{ action: "*", resource: "*", effect: "allow" }])

const id = (value: string) => Capability.ID.make(value)

const info = (name: string, options?: Tool.Options, description = `${name} tool`): Info => ({
  name,
  description,
  input: Schema.Struct({ text: Schema.String }),
  output: Schema.Struct({ text: Schema.String }),
  execute: ({ text }) => Effect.succeed({ output: { text }, content: text }),
  ...(options === undefined ? {} : { options }),
})

const skill = (input: {
  id: string
  description?: string
  autoinvoke?: boolean
  origin?: "global" | "project"
}): Skill.Info => ({
  id: Skill.ID.make(input.id),
  name: Skill.Name.make(input.id),
  path: AbsolutePath.make(`/skills/${input.id}/SKILL.md`),
  content: `# ${input.id}`,
  ...(input.description === undefined ? {} : { description: input.description }),
  ...(input.autoinvoke === undefined ? {} : { autoinvoke: input.autoinvoke }),
  ...(input.origin === undefined ? {} : { origin: input.origin }),
})

const mcpTool = (server: string, name: string, description: string): Mcp.Tool => ({
  server: Mcp.ServerName.make(server),
  name,
  description,
  inputSchema: { type: "object", properties: {} },
})

const agentInfo = (input: {
  id: string
  description?: string
  hidden?: boolean
  mode?: Agent.Info["mode"]
}): Agent.Info => ({
  id: Agent.ID.make(input.id),
  name: Agent.Name.make(input.id),
  request: { settings: {}, headers: {}, body: {} },
  mode: input.mode ?? "subagent",
  hidden: input.hidden ?? false,
  permissions: [],
  ...(input.description === undefined ? {} : { description: input.description }),
})

beforeEach(() => {
  mcpFixture.tools = []
  mcpFixture.servers = []
  mcpFixture.failing = false
  agentFixture.length = 0
})

describe("CapabilityCatalog", () => {
  it.effect("projects tools, skills and MCP tools into one catalog", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const skills = yield* Skill.Service
      const catalog = yield* CapabilityCatalog.Service
      mcpFixture.tools = [mcpTool("acme", "lookup", "Look up a customer")]
      mcpFixture.servers = [{ name: Mcp.ServerName.make("acme"), status: { status: "connected" } }]
      yield* tools.transform((editor) => {
        editor.add(info("echo", { namespace: "acme", codemode: false }))
        editor.add(info("pinned", { namespace: "acme", pinned: true }))
        // Mirrors packages/core/src/tool/mcp.ts: a discovered MCP tool registers as `<server>_<tool>`.
        editor.add(info("lookup", { namespace: "acme", codemode: true }, "Look up a customer"))
      })
      yield* skills.transform((editor) =>
        editor.add(skill({ id: "release-notes", description: "Write release notes", origin: "project" })),
      )

      const projected = yield* catalog.project({ permissions: allow })
      expect(projected.capabilities.map((entry) => entry.id)).toEqual([
        id("skill:release-notes"),
        id("tool:acme_echo"),
        id("tool:acme_lookup"),
        id("tool:acme_pinned"),
      ])
      expect(projected.capabilities.find((entry) => entry.id === id("tool:acme_lookup"))).toMatchObject({
        kind: "tool",
        source: { type: "mcp", identifier: "acme" },
        namespace: "acme",
        executable: true,
        target: "acme_lookup",
        loadable: false,
      })
      expect(projected.capabilities.find((entry) => entry.id === id("skill:release-notes"))).toMatchObject({
        kind: "skill",
        source: { type: "skill", identifier: "project" },
        loadable: true,
        executable: false,
        scope: "location",
        ranking: { autoinvoke: true },
      })
      expect(projected.capabilities.find((entry) => entry.id === id("tool:acme_echo"))).toMatchObject({
        ranking: { codemode: false },
      })
      expect(projected.capabilities.find((entry) => entry.id === id("tool:acme_pinned"))).toMatchObject({
        ranking: { pinned: true, codemode: true },
      })
    }),
  )

  it.effect("does not advertise an MCP tool the registry has not registered", () =>
    Effect.gen(function* () {
      const catalog = yield* CapabilityCatalog.Service
      mcpFixture.tools = [mcpTool("acme", "lookup", "Look up a customer")]
      mcpFixture.servers = [{ name: Mcp.ServerName.make("acme"), status: { status: "connected" } }]

      // Execution always goes through Tool.Service, so a discovered-but-unregistered tool must stay absent
      // rather than become a capability the model cannot run.
      const projected = yield* catalog.project({ permissions: allow })
      expect(projected.capabilities).toEqual([])
      expect(projected.sources).toContainEqual(
        expect.objectContaining({ type: "mcp", identifier: "acme", state: "ready", capabilities: 0 }),
      )
    }),
  )

  it.effect("resolves duplicate effective names to the last registration", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* tools.transform((editor) => {
        editor.add(info("echo.tool", { codemode: false }, "First"))
        editor.add(info("echo_tool", { codemode: false }, "Last"))
      })

      const projected = yield* catalog.project({ permissions: allow })
      expect(projected.capabilities).toHaveLength(1)
      expect(projected.capabilities[0]).toMatchObject({ id: "tool:echo_tool", description: "Last" })
    }),
  )

  it.effect("keeps ask capabilities discoverable while honoring deny and resource-scoped denial", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const skills = yield* Skill.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* tools.transform((editor) => {
        editor.add(info("allowed", { codemode: false }))
        editor.add(info("approval", { codemode: false }))
        editor.add(info("blocked", { codemode: false }))
      })
      yield* skills.transform((editor) => {
        editor.add(skill({ id: "allowed-skill", description: "Allowed" }))
        editor.add(skill({ id: "denied-skill", description: "Denied" }))
        editor.add(skill({ id: "other-skill", description: "Other" }))
      })

      const projected = yield* catalog.project({
        permissions: Permission.merge([
          { action: "*", resource: "*", effect: "allow" },
          { action: "approval", resource: "*", effect: "ask" },
          { action: "blocked", resource: "*", effect: "deny" },
          { action: "skill", resource: "denied-skill", effect: "deny" },
        ]),
      })
      const byID = new Map(projected.capabilities.map((entry) => [entry.id, entry] as const))
      expect(byID.get(id("tool:blocked"))).toBeUndefined()
      expect(byID.get(id("skill:denied-skill"))).toBeUndefined()
      expect(byID.get(id("tool:approval"))).toMatchObject({
        permission: { action: "approval", resource: "*", state: "ask" },
        availability: "available",
        executable: true,
      })
      expect(byID.get(id("skill:other-skill"))).toMatchObject({
        permission: { action: "skill", resource: "other-skill", state: "allow" },
      })
    }),
  )

  it.effect("only projects denied capabilities in redacted diagnostic form", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* tools.transform((editor) => editor.add(info("blocked", { codemode: false }, "Charges a card")))

      const projected = yield* catalog.project({
        permissions: Permission.merge([
          { action: "*", resource: "*", effect: "allow" },
          { action: "blocked", resource: "*", effect: "deny" },
        ]),
        includeDenied: true,
      })
      expect(projected.capabilities).toEqual([
        expect.objectContaining({
          id: "tool:blocked",
          description: "Denied by policy.",
          availability: "unavailable",
          executable: false,
          permission: { action: "blocked", resource: "*", state: "deny" },
        }),
      ])
    }),
  )

  it.effect("respects project skill assignments", () =>
    Effect.gen(function* () {
      const skills = yield* Skill.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* skills.transform((editor) => {
        editor.add(skill({ id: "assigned", description: "Assigned", origin: "project" }))
        editor.add(skill({ id: "hidden", description: "Hidden", origin: "project" }))
      })

      const assigned = yield* catalog.project({
        permissions: allow,
        assignments: [{ id: Skill.ID.make("assigned"), enabled: true }],
      })
      expect(assigned.capabilities.map((entry) => entry.id)).toEqual([id("skill:assigned")])
      expect(assigned.capabilities[0]).toMatchObject({ scope: "project" })

      const unrestricted = yield* catalog.project({ permissions: allow })
      expect(unrestricted.capabilities.map((entry) => entry.id)).toEqual([
        id("skill:assigned"),
        id("skill:hidden"),
      ])
      expect(unrestricted.capabilities[0]).toMatchObject({ scope: "location" })
    }),
  )

  it.effect("applies agent permission differences to the same registry", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* tools.transform((editor) => {
        editor.add(info("read", { codemode: false }))
        editor.add(info("shell", { codemode: false }))
      })

      const reader = yield* catalog.project({
        permissions: Permission.merge([
          { action: "*", resource: "*", effect: "allow" },
          { action: "shell", resource: "*", effect: "deny" },
        ]),
      })
      const all = yield* catalog.project({ permissions: allow })
      expect(reader.capabilities.map((entry) => entry.id)).toEqual([id("tool:read")])
      expect(all.capabilities.map((entry) => entry.id)).toEqual([id("tool:read"), id("tool:shell")])
    }),
  )

  it.effect("keeps invalid skill metadata projectable", () =>
    Effect.gen(function* () {
      const skills = yield* Skill.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* skills.transform((editor) => {
        editor.add(skill({ id: "no-description" }))
        editor.add(skill({ id: "manual", description: "Manual only", autoinvoke: false }))
      })

      const projected = yield* catalog.project({ permissions: allow })
      expect(projected.capabilities.find((entry) => entry.id === id("skill:no-description"))).toMatchObject({
        description: "",
        loadable: true,
        executable: false,
        availability: "available",
        source: { type: "skill", identifier: "location" },
      })
      expect(projected.capabilities.find((entry) => entry.id === id("skill:manual"))).toMatchObject({
        ranking: { autoinvoke: false },
      })
    }),
  )

  it.effect("tracks disconnected MCP servers without dropping the catalog", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* tools.transform((editor) => editor.add(info("echo", { codemode: false })))
      mcpFixture.servers = [
        { name: Mcp.ServerName.make("acme"), status: { status: "failed", error: "connection refused" } },
      ]

      const projected = yield* catalog.project({ permissions: allow })
      expect(projected.capabilities.map((entry) => entry.id)).toEqual([id("tool:echo")])
      expect(projected.sources).toContainEqual(
        expect.objectContaining({ type: "mcp", identifier: "acme", state: "unavailable", capabilities: 0 }),
      )
    }),
  )

  it.effect("isolates a failing source and records it as unavailable", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* tools.transform((editor) => editor.add(info("echo", { codemode: false })))
      mcpFixture.failing = true

      const projected = yield* catalog.project({ permissions: allow })
      expect(projected.capabilities.map((entry) => entry.id)).toEqual([id("tool:echo")])
      expect(projected.sources).toContainEqual(
        expect.objectContaining({ type: "mcp", identifier: "mcp", state: "unavailable", capabilities: 0 }),
      )
    }),
  )

  it.effect("projects visible agents as permission-scoped, non-executable capabilities", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      agentFixture.push(
        agentInfo({ id: "reviewer", description: "Reviews code changes for defects" }),
        agentInfo({ id: "hidden-helper", hidden: true }),
      )
      yield* tools.transform((editor) => editor.add(info("read", { codemode: false }, "Read a file")))

      const projected = yield* catalog.project({ permissions: allow })
      // A hidden agent stays out of discovery, and an agent is a delegation target rather than a tool.
      expect(projected.capabilities.map((entry) => entry.id)).toEqual([id("agent:reviewer"), id("tool:read")])
      expect(projected.capabilities[0]).toMatchObject({
        kind: "agent",
        name: "reviewer",
        source: { type: "agent", identifier: "agent" },
        permission: { action: "subagent", resource: "reviewer", state: "allow" },
        availability: "available",
        loadable: false,
        executable: false,
      })
      expect(projected.sources).toContainEqual(
        expect.objectContaining({ type: "agent", identifier: "agent", state: "ready", capabilities: 1 }),
      )

      // Denying delegation in this project removes the agent, exactly as denying a tool removes it.
      const denied = yield* catalog.project({
        permissions: Permission.merge([
          { action: "*", resource: "*", effect: "allow" },
          { action: "subagent", resource: "reviewer", effect: "deny" },
        ]),
      })
      expect(denied.capabilities.map((entry) => entry.id)).toEqual([id("tool:read")])
    }),
  )

  it.effect("keeps a registered MCP tool unavailable while its server is down", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      mcpFixture.tools = [mcpTool("acme", "lookup", "Look up a customer")]
      mcpFixture.servers = [
        { name: Mcp.ServerName.make("acme"), status: { status: "failed", error: "connection refused" } },
      ]
      yield* tools.transform((editor) => editor.add(info("acme_lookup", { codemode: true }, "Look up a customer")))

      // The registry keeps an entry the server announced before it dropped, so availability has to follow
      // the live connection state instead of the registration alone.
      const projected = yield* catalog.project({ permissions: allow })
      expect(projected.capabilities[0]).toMatchObject({
        id: "tool:acme_lookup",
        availability: "unavailable",
        executable: false,
        unavailableReason: 'MCP server "acme" is unavailable.',
      })

      mcpFixture.servers = [{ name: Mcp.ServerName.make("acme"), status: { status: "connected" } }]
      const reconnected = yield* catalog.project({ permissions: allow })
      expect(reconnected.capabilities[0]).toMatchObject({ availability: "available", executable: true })
      expect(reconnected.capabilities[0]?.unavailableReason).toBeUndefined()
    }),
  )

  it.effect("keeps revisions stable until a source changes", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* tools.transform((editor) => editor.add(info("echo", { codemode: false })))

      const first = yield* catalog.project({ permissions: allow })
      const second = yield* catalog.project({ permissions: allow })
      expect(second).toEqual(first)

      yield* tools.transform((editor) =>
        editor.update("echo", (tool) => {
          tool.description = "Changed"
        }),
      )
      const third = yield* catalog.project({ permissions: allow })
      const registryRevision = (catalog: { readonly sources: ReadonlyArray<{ type: string; revision: string }> }) =>
        catalog.sources.find((entry) => entry.type === "registry")?.revision
      expect(registryRevision(third)).not.toBe(registryRevision(first))
    }),
  )

  it.effect("never exposes credentials or server configuration", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* tools.transform((editor) => editor.add(info("echo", { codemode: false })))
      mcpFixture.tools = [mcpTool("acme", "lookup", "Look up a customer")]
      mcpFixture.servers = [{ name: Mcp.ServerName.make("acme"), status: { status: "connected" } }]

      const serialized = JSON.stringify(yield* catalog.project({ permissions: allow }))
      expect(serialized).not.toMatch(/secret|token|authorization|apiKey|password|headers/i)
    }),
  )

  it.effect("leaves the Code Mode catalog and search index unchanged", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      yield* tools.transform((editor) => {
        editor.namespace({ name: "acme", description: "Acme operations" })
        editor.add(info("echo", { namespace: "acme" }))
        editor.add(info("direct", { codemode: false }))
      })

      const snapshot = yield* tools.snapshot(allow)
      expect(snapshot.definitions.map((tool) => tool.name)).toEqual(["direct", "execute"])
      const catalogPaths = (snapshot.codeModeCatalog?.tools ?? []).flatMap((entry) => {
        if (entry.type === "tool") return [entry.name]
        return entry.tools.flatMap((child) => (child.type === "tool" ? [`${entry.name}.${child.name}`] : []))
      })
      expect(catalogPaths).toEqual(["acme.echo"])

      const projected = yield* catalog.project({ permissions: allow })
      expect(projected.capabilities.find((entry) => entry.id === id("tool:acme_echo"))?.target).toBe("acme_echo")
      const search = yield* snapshot.execute({
        sessionID: SessionSchema.ID.make("ses_capability"),
        agent: Agent.ID.make("build"),
        messageID: SessionMessage.ID.make("msg_capability"),
        call: {
          type: "tool-call",
          id: "call-search",
          name: "execute",
          input: { code: 'return search({ query: "echo" }).items.map(item => item.path).join(",")' },
        },
      })
      expect(search.output).toMatchObject({ output: "tools.acme.echo" })
    }),
  )
})
