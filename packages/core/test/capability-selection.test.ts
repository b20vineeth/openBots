import { beforeEach, describe, expect } from "bun:test"
import { Agent } from "@openbots/core/agent"
import { CapabilityCatalog } from "@openbots/core/capability"
import { CapabilityGuidance } from "@openbots/core/capability-guidance"
import { CapabilitySelection } from "@openbots/core/capability-selection"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Image } from "@openbots/core/image"
import { Mcp } from "@openbots/core/mcp/index"
import { OpenApiConnection } from "@openbots/core/openapi/connection"
import { Permission } from "@openbots/core/permission"
import { AbsolutePath } from "@openbots/core/schema"
import { Skill } from "@openbots/core/skill"
import { Tool } from "@openbots/core/tool"
import { UtcpConnection } from "@openbots/core/utcp/connection"
import { Capability } from "@openbots/schema/capability"
import type { Info } from "@openbots/schema/tool"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Effect, Layer, Schema } from "effect"
import { testEffect } from "./lib/effect"

const selectionLayer = AppNodeBuilder.build(LayerNode.group([CapabilitySelection.node]), [])

const mcpFixture: { tools: Mcp.Tool[]; servers: Mcp.ServerInfo[] } = { tools: [], servers: [] }

const mcpLayer = Layer.mock(Mcp.Service, {
  tools: () => Effect.sync(() => [...mcpFixture.tools]),
  servers: () => Effect.sync(() => [...mcpFixture.servers]),
})

// Tool.node normalizes tool images; no capability path reaches it, so the mock only has to exist.
const imageLayer = Layer.mock(Image.Service, { normalize: () => Effect.die(new Error("unused")) })

// This suite covers selection, not runtime connections, so the catalog sees an empty OpenAPI registry.
const openapiLayer = Layer.mock(OpenApiConnection.Service, {
  tools: () => Effect.succeed([]),
  connections: () => Effect.succeed([]),
})
const utcpLayer = Layer.mock(UtcpConnection.Service, {
  tools: () => Effect.succeed([]),
  connections: () => Effect.succeed([]),
})

// Selection never runs an agent; the catalog only needs the registered list to project it.
const agentLayer = Layer.mock(Agent.Service, { list: () => Effect.succeed([]) })

const projectionLayer = AppNodeBuilder.build(
  LayerNode.group([CapabilityCatalog.node, CapabilitySelection.node, Skill.node, Tool.node]),
  [
    Agent.node.replace(agentLayer),
    Mcp.node.replace(mcpLayer),
    OpenApiConnection.node.replace(openapiLayer),
    UtcpConnection.node.replace(utcpLayer),
    Image.node.replace(imageLayer),
  ],
)

const it = testEffect(selectionLayer)
const project = testEffect(projectionLayer)

const allow = Permission.merge([{ action: "*", resource: "*", effect: "allow" }])

const source = (identifier: string, state: Capability.SourceState = "ready"): Capability.SourceStatus => ({
  type: "mcp",
  identifier,
  state,
  revision: "v1:0:00000000",
  capabilities: state === "ready" ? 1 : 0,
})

const capability = (input: {
  name: string
  kind?: Capability.Kind
  description?: string
  namespace?: string
  origin?: { readonly type: Capability.SourceType; readonly identifier: string }
  permission?: Capability.PermissionState
  availability?: Capability.Availability
  pinned?: boolean
  autoinvoke?: boolean
  revision?: string
}): Capability.Info => {
  const kind = input.kind ?? "tool"
  const origin = input.origin ?? { type: "registry", identifier: "tool" }
  const state = input.permission ?? "allow"
  return {
    id: Capability.ID.make(`${kind}:${input.name}`),
    kind,
    name: input.name,
    description: input.description ?? `${input.name} capability`,
    source: origin,
    ...(input.namespace === undefined ? {} : { namespace: input.namespace }),
    scope: "location",
    permission: { action: input.name, resource: "*", state },
    availability: input.availability ?? "available",
    loadable: kind === "skill",
    executable: kind !== "skill",
    revision: input.revision ?? "v1:0:00000000",
    ranking: {
      ...(kind === "tool" ? { codemode: true } : {}),
      ...(input.pinned === undefined ? {} : { pinned: input.pinned }),
      ...(input.autoinvoke === undefined ? {} : { autoinvoke: input.autoinvoke }),
    },
    provenance: origin.type === "mcp" ? { server: origin.identifier } : {},
    ...(kind === "skill" ? {} : { target: input.name }),
  }
}

const select = (input: CapabilitySelection.Input) =>
  Effect.gen(function* () {
    const service = yield* CapabilitySelection.Service
    return yield* service.select(input)
  })

const info = (name: string, options: Tool.Options, description: string): Info => ({
  name,
  description,
  input: Schema.Struct({ text: Schema.String }),
  output: Schema.Struct({ text: Schema.String }),
  execute: ({ text }) => Effect.succeed({ output: { text }, content: text }),
  options,
})

const mcpTool = (server: string, name: string, description: string): Mcp.Tool => ({
  server: Mcp.ServerName.make(server),
  name,
  description,
  inputSchema: { type: "object", properties: {} },
})

const skill = (id: string, description: string, autoinvoke?: boolean): Skill.Info => ({
  id: Skill.ID.make(id),
  name: Skill.Name.make(id),
  path: AbsolutePath.make(`/skills/${id}/SKILL.md`),
  content: `# ${id}\n\nStep one: read the code.`,
  description,
  ...(autoinvoke === undefined ? {} : { autoinvoke }),
})

beforeEach(() => {
  mcpFixture.tools = []
  mcpFixture.servers = []
})

describe("CapabilitySelection", () => {
  it.effect("extracts request terms and expands known task categories", () =>
    Effect.sync(() => {
      const result = CapabilitySelection.intent("Review my Spring Boot REST API")
      expect(result.direct).toContain("review")
      expect(result.direct).toContain("spring")
      expect(result.direct).toContain("rest")
      expect(result.expanded).toContain("lint")
      expect(result.expanded).toContain("handler")
      // Expansion never repeats a term the request already carries.
      expect(result.expanded).not.toContain("review")
    }),
  )

  it.effect("ranks a task-relevant tool above unrelated ones", () =>
    Effect.gen(function* () {
      const selection = yield* select({
        capabilities: [
          capability({ name: "code_find_references", description: "Find references to a symbol in the project" }),
          capability({ name: "grep_search", description: "Search file contents with a regular expression" }),
          capability({ name: "deploy_app", description: "Deploy the application to a cluster" }),
        ],
        sources: [],
        task: "Find all references to this Java method",
      })
      expect(selection.candidates[0]?.name).toBe("code_find_references")
      expect(selection.candidates.map((entry) => entry.name)).not.toContain("deploy_app")
      expect(selection.candidates[0]?.score).toBeGreaterThan(selection.candidates[1]?.score ?? 0)
    }),
  )

  it.effect("prefers the namespace that matches the request", () =>
    Effect.gen(function* () {
      const selection = yield* select({
        capabilities: [
          capability({ name: "billing_customer", namespace: "billing", description: "Read a customer record" }),
          capability({ name: "acme_customer", namespace: "acme", description: "Read a customer record" }),
        ],
        sources: [],
        task: "look up the acme customer",
      })
      expect(selection.candidates.map((entry) => entry.name)).toEqual(["acme_customer", "billing_customer"])
    }),
  )

  it.effect("auto-discovers an installed skill without treating it as executable", () =>
    Effect.gen(function* () {
      const selection = yield* select({
        capabilities: [
          capability({
            kind: "skill",
            name: "java-code-review",
            description: "Reviews Java and Spring code for correctness, style and security",
            origin: { type: "skill", identifier: "project" },
          }),
          capability({
            kind: "skill",
            name: "release-notes",
            description: "Write release notes for a version",
            origin: { type: "skill", identifier: "project" },
          }),
          capability({ name: "read_file", description: "Read a file from the project" }),
        ],
        sources: [],
        task: "Review my Spring Boot REST API",
      })
      expect(selection.candidates[0]?.id).toBe(Capability.ID.make("skill:java-code-review"))
      expect(selection.candidates[0]?.executable).toBe(false)
      expect(selection.candidates[0]?.loadable).toBe(true)
      expect(selection.candidates.map((entry) => entry.name)).not.toContain("release-notes")
      const guidance = CapabilityGuidance.render(selection)
      expect(guidance).toContain("load it with the skill tool")
      // Discovery never copies SKILL.md, so its body stays out of the prompt.
      expect(guidance).not.toContain("Step one")
    }),
  )

  it.effect("never auto-selects a skill that opted out of automatic use", () =>
    Effect.gen(function* () {
      const selection = yield* select({
        capabilities: [
          capability({
            kind: "skill",
            name: "manual-audit",
            description: "Audit security of a service. This skill must be requested explicitly.",
            origin: { type: "skill", identifier: "project" },
            autoinvoke: false,
          }),
        ],
        sources: [],
        task: "audit the security of this service",
      })
      expect(selection.candidates).toEqual([])
    }),
  )

  it.effect("auto-discovers a connected MCP tool and keeps its approval requirement", () =>
    Effect.gen(function* () {
      const selection = yield* select({
        capabilities: [
          capability({
            name: "jira_search_issues",
            description: "Search Jira issues by status, assignee or sprint",
            namespace: "jira",
            origin: { type: "mcp", identifier: "jira" },
            permission: "ask",
          }),
        ],
        sources: [source("jira")],
        task: "Find my reopened Jira issues",
      })
      expect(selection.candidates[0]?.id).toBe(Capability.ID.make("tool:jira_search_issues"))
      expect(selection.candidates[0]?.permission).toBe("ask")
      expect(selection.candidates[0]?.reason).toContain("approval required")
      expect(CapabilityGuidance.render(selection)).toContain("ask, approval required")
    }),
  )

  it.effect("explains a missing integration from a source that is not ready", () =>
    Effect.gen(function* () {
      const selection = yield* select({
        capabilities: [capability({ name: "read_file", description: "Read a file from the project" })],
        sources: [source("jira", "unavailable")],
        task: "Find my reopened Jira issues",
      })
      expect(selection.missing[0]?.term).toBe("jira")
      expect(selection.missing[0]?.source).toEqual({ type: "mcp", identifier: "jira", state: "unavailable" })
      const guidance = CapabilityGuidance.render(selection)
      expect(guidance).toContain("jira")
      expect(guidance).toContain("unavailable")
      // Nothing verified a connection, so nothing claims one.
      expect(guidance).not.toContain("connected")
    }),
  )

  it.effect("names a closer capability as the alternative for a missing term", () =>
    Effect.gen(function* () {
      const selection = yield* select({
        capabilities: [
          capability({ name: "tracker_search", description: "Search the issue tracker by status and assignee" }),
        ],
        sources: [],
        task: "Find my reopened Jira issues",
      })
      expect(selection.missing[0]?.term).toBe("jira")
      expect(selection.missing[0]?.source).toBeUndefined()
      expect(selection.missing[0]?.alternative).toBe(Capability.ID.make("tool:tracker_search"))
    }),
  )

  it.effect("keeps denied and unavailable capabilities out of the shortlist", () =>
    Effect.gen(function* () {
      const selection = yield* select({
        capabilities: [
          capability({ name: "secret_deploy", description: "Deploy to production", permission: "deny" }),
          capability({ name: "offline_deploy", description: "Deploy to production", availability: "unavailable" }),
          capability({ name: "deploy_app", description: "Deploy the application to a cluster" }),
        ],
        sources: [],
        task: "deploy the application",
      })
      expect(selection.candidates.map((entry) => entry.name)).toEqual(["deploy_app"])
    }),
  )

  it.effect("orders equally ranked capabilities deterministically whatever the input order", () =>
    Effect.gen(function* () {
      const first = yield* select({
        capabilities: [
          capability({ name: "alpha_search", description: "Search the issue tracker" }),
          capability({ name: "beta_search", description: "Search the issue tracker" }),
        ],
        sources: [],
        task: "search the issue tracker",
      })
      const second = yield* select({
        capabilities: [
          capability({ name: "beta_search", description: "Search the issue tracker" }),
          capability({ name: "alpha_search", description: "Search the issue tracker" }),
        ],
        sources: [],
        task: "search the issue tracker",
      })
      expect(first.candidates.map((entry) => entry.id)).toEqual(second.candidates.map((entry) => entry.id))
      expect(first.candidates[0]?.score).toBe(first.candidates[1]?.score)
    }),
  )

  it.effect("fits the shortlist to the configured limit and token budget", () =>
    Effect.gen(function* () {
      const capabilities = Array.from({ length: 40 }, (_, index) =>
        capability({ name: `search_${index}`, description: "Search the project for references" }),
      )
      const selection = yield* select({ capabilities, sources: [], task: "find references", budget: 60, limit: 5 })
      expect(selection.candidates.length).toBeGreaterThan(0)
      expect(selection.candidates.length).toBeLessThanOrEqual(5)
      expect(Math.ceil(CapabilityGuidance.render(selection).length / 4)).toBeLessThanOrEqual(selection.budget + 40)
    }),
  )

  it.effect("reuses a cached selection until a source revision changes", () =>
    Effect.gen(function* () {
      const capabilities = [capability({ name: "read_file", description: "Read a file", revision: "v1:1:a" })]
      const input = { capabilities, sources: [], task: "read a file" }
      const first = yield* select(input)
      const second = yield* select(input)
      expect(second).toBe(first)

      const refreshed = yield* select({
        ...input,
        capabilities: [
          capability({ name: "read_file", description: "Read a file", revision: "v1:1:b" }),
          capability({ name: "read_many", description: "Read many files" }),
        ],
      })
      expect(refreshed).not.toBe(first)
      expect(refreshed.candidates.map((entry) => entry.name)).toContain("read_many")
    }),
  )

  it.effect("keeps concurrent selections independent", () =>
    Effect.gen(function* () {
      const capabilities = [
        capability({ name: "code_find_references", description: "Find references to a symbol" }),
        capability({ name: "git_commit", description: "Create a git commit" }),
        capability({ name: "jira_search_issues", description: "Search Jira issues", origin: { type: "mcp", identifier: "jira" } }),
      ]
      const tasks = ["find references", "create a git commit", "search jira issues", "find references"]
      const results = yield* Effect.all(
        tasks.map((task) => select({ capabilities, sources: [], task })),
        { concurrency: "unbounded" },
      )
      expect(results.map((selection) => selection.candidates[0]?.name)).toEqual([
        "code_find_references",
        "git_commit",
        "jira_search_issues",
        "code_find_references",
      ])
    }),
  )

  it.effect("ranks recently used capabilities higher", () =>
    Effect.gen(function* () {
      const capabilities = [
        capability({ name: "grep_search", description: "Search file contents with a pattern" }),
        capability({ name: "ripgrep_search", description: "Search file contents with a pattern" }),
      ]
      const plain = yield* select({ capabilities, sources: [], task: "search file contents" })
      const used = yield* select({
        capabilities,
        sources: [],
        task: "search file contents",
        usage: { [Capability.ID.make("tool:ripgrep_search")]: 2 },
      })
      expect(plain.candidates[0]?.name).toBe("grep_search")
      expect(used.candidates[0]?.name).toBe("ripgrep_search")
    }),
  )

  it.effect("stays responsive over a large catalog", () =>
    Effect.gen(function* () {
      const capabilities = Array.from({ length: 1_000 }, (_, index) =>
        capability({
          name: `capability_${index}`,
          description: `Capability ${index} for ${index % 3 === 0 ? "reviewing code" : index % 3 === 1 ? "running tests" : "querying the database"}`,
        }),
      )
      const tasks = Array.from({ length: 25 }, (_, index) => `task ${index} reviewing code`)
      const started = performance.now()
      yield* Effect.all(
        tasks.map((task) => select({ capabilities, sources: [], task })),
        { concurrency: "unbounded" },
      )
      const elapsed = performance.now() - started
      console.info(`capability selection: 25 selections over 1,000 capabilities in ${elapsed.toFixed(1)}ms`)
      expect(elapsed).toBeLessThan(1_000)

      // The selector caches one selection for the current task, so repeating the same task must return the
      // cached value itself. Comparing wall-clock times here would measure scheduler noise in a parallel
      // suite; returning the same object is the cache contract and does not depend on timing.
      const task = tasks[0]!
      const first = yield* select({ capabilities, sources: [], task })
      const repeated = yield* select({ capabilities, sources: [], task })
      expect(repeated).toBe(first)
    }),
  )
})

describe("CapabilitySelection over the projected catalog", () => {
  project.effect("selects a task-relevant skill, tool and MCP capability", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const skills = yield* Skill.Service
      const catalog = yield* CapabilityCatalog.Service
      const selector = yield* CapabilitySelection.Service

      mcpFixture.tools = [mcpTool("jira", "search_issues", "Search Jira issues by status or assignee")]
      mcpFixture.servers = [{ name: Mcp.ServerName.make("jira"), status: { status: "connected" } }]
      yield* tools.transform((editor) => {
        editor.add(info("find_references", { namespace: "code", codemode: true, pinned: true }, "Find references to a symbol"))
        editor.add(info("search_issues", { namespace: "jira", codemode: true }, "Search Jira issues by status or assignee"))
      })
      yield* skills.transform((editor) =>
        editor.add(skill("java-code-review", "Reviews Java and Spring code for correctness, style and security")),
      )

      const projected = yield* catalog.project({ permissions: allow })
      const review = yield* selector.select({
        capabilities: projected.capabilities,
        sources: projected.sources,
        task: "Review my Spring Boot REST API",
      })
      const issues = yield* selector.select({
        capabilities: projected.capabilities,
        sources: projected.sources,
        task: "Find my reopened Jira issues",
      })

      expect(review.candidates[0]?.id).toBe(Capability.ID.make("skill:java-code-review"))
      expect(issues.candidates[0]?.id).toBe(Capability.ID.make("tool:jira_search_issues"))
      expect(issues.candidates[0]?.permission).toBe("allow")
      expect(issues.missing).toEqual([])
      // Selection only reads the projection; nothing new is registered.
      expect((yield* tools.list()).map((tool) => tool.id).toSorted()).toEqual([
        "code_find_references",
        "jira_search_issues",
      ])
    }),
  )

  project.effect("reports a disconnected source instead of selecting its capabilities", () =>
    Effect.gen(function* () {
      const tools = yield* Tool.Service
      const catalog = yield* CapabilityCatalog.Service
      const selector = yield* CapabilitySelection.Service

      mcpFixture.servers = [
        { name: Mcp.ServerName.make("jira"), status: { status: "failed", error: "connection lost" } },
      ]
      yield* tools.transform((editor) => editor.add(info("read_file", { codemode: false }, "Read a file")))

      const projected = yield* catalog.project({ permissions: allow })
      const selection = yield* selector.select({
        capabilities: projected.capabilities,
        sources: projected.sources,
        task: "Find my reopened Jira issues",
      })
      expect(selection.candidates.map((entry) => entry.name)).toEqual([])
      expect(selection.missing[0]?.term).toBe("jira")
      expect(selection.missing[0]?.source?.state).toBe("unavailable")
    }),
  )
})
