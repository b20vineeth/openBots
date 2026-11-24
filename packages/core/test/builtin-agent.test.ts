import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { Agent } from "@openbots/core/agent"
import { AgentSelection } from "@openbots/core/agent-selection"
import { Permission } from "@openbots/core/permission"
import { BuiltinAgent } from "@openbots/core/builtin-agent"
import { Delegation } from "@openbots/core/delegation"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Bus } from "@openbots/core/bus"
import { Location } from "@openbots/core/location"
import { AgentPlugin } from "@openbots/core/plugin/agent"
import { AbsolutePath } from "@openbots/core/schema"
import { Agent as AgentSchema } from "@openbots/schema/agent"
import { Global } from "@openbots/util/global"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Schema } from "effect"
import { location } from "./fixture/location"
import { testEffect } from "./lib/effect"
import { agentHost, host } from "./plugin/host"

const testLocation = location({ directory: AbsolutePath.make("/project") })
const locationLayer = Layer.succeed(Location.Service, Location.Service.of(testLocation))
const global = Global.make({ data: "/data", config: "/config", tmp: "/tmp/openbots" })
const globalLayer = Layer.succeed(Global.Service, Global.Service.of(global))

const it = testEffect(
  AppNodeBuilder.build(LayerNode.group([Agent.node, Bus.node, Location.node]), [
    Global.node.replace(globalLayer),
    Location.node.replace(locationLayer),
  ]) as unknown as Layer.Layer<unknown, never>,
)

describe("built-in specialist agents", () => {
  it.effect("registers all thirteen with unique ids and their profile", () =>
    Effect.gen(function* () {
      const agent = yield* Agent.Service
      yield* AgentPlugin.Plugin.effect(host({ agent: agentHost(agent) }))

      expect(BuiltinAgent.ids).toHaveLength(13)
      expect(new Set(BuiltinAgent.ids).size).toBe(13)
      expect(BuiltinAgent.ids).toEqual([
        "coding",
        "testing",
        "code-review",
        "debugging",
        "security",
        "devops",
        "database",
        "browser-automation",
        "document-excel",
        "business-analyst",
        "research",
        "verification",
        "orchestrator",
      ])

      for (const definition of BuiltinAgent.definitions) {
        const info = yield* agent.get(Agent.ID.make(definition.id))
        expect(info).toBeDefined()
        expect(String(info!.id)).toBe(definition.id)
        expect(String(info!.name)).toBe(definition.name)
        expect(info!.description).toBe(definition.description)
        expect(info!.icon).toBe(definition.icon)
        expect(info!.mode).toBe("all")
        expect(info!.hidden).toBe(false)
        expect(info!.capabilities).toEqual([...definition.capabilities])
        expect(info!.tools).toEqual([...definition.tools])
        expect(info!.skills).toEqual([...definition.skills])
        expect(info!.delegation).toEqual(definition.delegation)
        expect(info!.routing?.mode).toBe("automatic")
        expect(info!.system).toContain(definition.prompt)
        expect(info!.system).toContain("Recommended tools are not permissions")
      }
    }),
  )

  it.effect("is idempotent across plugin activation", () =>
    Effect.gen(function* () {
      const agent = yield* Agent.Service
      yield* AgentPlugin.Plugin.effect(host({ agent: agentHost(agent) }))
      yield* AgentPlugin.Plugin.effect(host({ agent: agentHost(agent) }))

      const ids = (yield* agent.list()).map((info) => String(info.id))
      expect(ids.filter((id) => BuiltinAgent.ids.includes(id))).toHaveLength(13)
    }),
  )

  it.effect("keeps the existing runtime agents registered alongside the specialists", () =>
    Effect.gen(function* () {
      const agent = yield* Agent.Service
      yield* AgentPlugin.Plugin.effect(host({ agent: agentHost(agent) }))
      const ids = (yield* agent.list()).map((info) => String(info.id))
      for (const id of ["build", "general", "explore", "compaction", "title", "summary"])
        expect(ids).toContain(id)
    }),
  )

  test("protects exactly the runtime-critical agents", () => {
    expect([...BuiltinAgent.protectedIDs].sort()).toEqual(["build", "compaction", "summary", "title"])
    for (const id of BuiltinAgent.ids) expect(BuiltinAgent.protectedIDs.has(id)).toBe(false)
  })
})

const info = (definition: BuiltinAgent.Definition) =>
  Schema.decodeUnknownSync(AgentSchema.Info)({
    id: definition.id,
    name: definition.name,
    description: definition.description,
    request: { settings: {}, headers: {}, body: {} },
    mode: definition.mode,
    hidden: false,
    permissions: [...definition.permissions],
    capabilities: [...definition.capabilities],
    tools: [...definition.tools],
    skills: [...definition.skills],
    delegation: definition.delegation,
  })

const agents = BuiltinAgent.definitions.map(info)

describe("automatic agent selection", () => {
  const pick = (text: string) => String(AgentSelection.select({ text, agents })?.agent.id)

  test("ranks specialists by their declared capabilities", () => {
    expect(pick("Generate JUnit tests for the checkout service")).toBe("testing")
    expect(pick("Review this pull request for concurrency problems")).toBe("code-review")
    expect(pick("Optimize this SQL query and recommend an index")).toBe("database")
    expect(pick("Automate a website login form")).toBe("browser-automation")
    expect(pick("Write an Excel report with charts")).toBe("document-excel")
    expect(pick("Research and compare React frameworks")).toBe("research")
    expect(pick("Scan the API for authentication vulnerabilities")).toBe("security")
  })

  test("ignores agents that cannot act as a subagent", () => {
    const primary = { ...agents[0]!, mode: "primary" as const }
    expect(AgentSelection.select({ text: "implement a feature", agents: [primary] })).toBeUndefined()
    expect(AgentSelection.select({ text: "", agents })).toBeUndefined()
  })

  test("honors an exclusion for the current agent", () => {
    const result = AgentSelection.select({ text: "write JUnit tests", agents, exclude: "testing" })
    expect(String(result?.agent.id)).not.toBe("testing")
  })
})

describe("delegation policy", () => {
  const coding = info(BuiltinAgent.get("coding")!)
  const testing = info(BuiltinAgent.get("testing")!)
  const security = info(BuiltinAgent.get("security")!)

  test("allows only declared targets", () => {
    expect(Delegation.authorize(coding, testing)).toBeUndefined()
    expect(Delegation.authorize(coding, security)).toContain("not authorized")
    expect(Delegation.authorize(undefined, security)).toBeUndefined()
  })

  test("permits every declared delegation target", () => {
    for (const definition of BuiltinAgent.definitions) {
      const source = info(definition)
      for (const target of definition.delegation.allow)
        expect({
          agent: definition.id,
          target,
          effect: Permission.evaluate("subagent", target, source.permissions).effect,
        }).toEqual({ agent: definition.id, target, effect: "allow" })
    }
    expect(Permission.evaluate("subagent", "coding", info(BuiltinAgent.get("research")!).permissions).effect).toBe(
      "deny",
    )
  })

  test("narrows the runtime depth limit", () => {
    expect(Delegation.depthLimit(info(BuiltinAgent.get("orchestrator")!), 1)).toBe(1)
    expect(Delegation.depthLimit(info(BuiltinAgent.get("orchestrator")!), 5)).toBe(3)
    expect(Delegation.depthLimit(undefined, 2)).toBe(2)
  })
})
