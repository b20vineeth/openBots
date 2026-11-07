import { describe, expect } from "bun:test"
import { Message, SystemPart } from "@openbots/ai"
import { Agent } from "@openbots/core/agent"
import { Config } from "@openbots/core/config"
import { PlanningPlugin } from "@openbots/core/plugin/planning"
import { Plugin } from "@openbots/core/plugin"
import { PluginHooks } from "@openbots/core/plugin/hooks"
import { PluginHost } from "@openbots/core/plugin/host"
import { Session } from "@openbots/core/session"
import { Document, Info } from "@openbots/schema/config"
import { ConfigPlanning } from "@openbots/schema/config/planning"
import { Model } from "@openbots/schema/model"
import { Provider } from "@openbots/schema/provider"
import type { SessionHooks } from "@openbots/plugin/effect/session"
import { Effect } from "effect"
import { testEffect } from "../lib/effect"
import { PluginTestLayer } from "./fixture"

const it = testEffect(PluginTestLayer)

const request =
  "Investigate authentication security, fix the settings UI, analyze database performance, and review unit tests."

const context = (text: string | undefined, agent = "build"): SessionHooks["context"] => ({
  sessionID: Session.ID.make("ses_planning"),
  agent: Agent.ID.make(agent),
  model: Model.Ref.make({ providerID: Provider.ID.make("test"), id: Model.ID.make("test-model") }),
  system: [SystemPart.make("system")],
  messages: text === undefined ? [] : [Message.user(text)],
  tools: {},
  options: {},
})

const texts = (event: SessionHooks["context"]) =>
  event.messages.map((message) =>
    message.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n"),
  )

const setup = Effect.gen(function* () {
  const agents = yield* Agent.Service
  yield* agents.transform((editor) => {
    editor.update(Agent.ID.make("build"), (item) => {
      item.mode = "primary"
    })
    editor.update(Agent.ID.make("general"), (item) => {
      item.mode = "subagent"
    })
    editor.update(Agent.ID.make("explore"), (item) => {
      item.mode = "subagent"
      item.permissions = [
        { action: "*", resource: "*", effect: "deny" },
        { action: "read", resource: "*", effect: "allow" },
        { action: "grep", resource: "*", effect: "allow" },
        { action: "glob", resource: "*", effect: "allow" },
      ]
    })
  })
  const plugins = yield* Plugin.Service
  const host = yield* PluginHost.make(plugins)
  yield* PlanningPlugin.Plugin.effect(host)
  return yield* PluginHooks.Service
})

describe("PlanningPlugin", () => {
  it.effect("adds a proposed plan before a multi-part request", () =>
    Effect.gen(function* () {
      const hooks = yield* setup
      const event = context(request)

      yield* hooks.trigger("session", "context", event)

      expect(event.messages).toHaveLength(2)
      expect(texts(event)[0]).toContain("<task-plan")
      expect(texts(event)[0]).toContain("task-4 [review] Review unit tests")
      expect(texts(event)[1]).toBe(request)
      // Planning is context only: the system prompt and advertised tools stay as they were.
      expect(event.system.map((part) => part.text)).toEqual(["system"])
      expect(event.tools).toEqual({})
    }),
  )

  it.effect("plans the full delivery request without dropping Git steps", () =>
    Effect.gen(function* () {
      const hooks = yield* setup
      const event = context(
        "Fetch and inspect latest main, investigate the Settings issue, implement a verified fix, run relevant tests, review the changes, commit and push, verify the PR checks, merge into main, and verify the final main.",
      )

      yield* hooks.trigger("session", "context", event)

      const plan = texts(event)[0] ?? ""
      expect(plan).toContain("<task-plan")
      expect(plan).toContain("Commit")
      expect(plan).toContain("Push")
      expect(plan).toContain("Merge into main")
      expect(plan).toContain("task-11")
      expect(event.messages).toHaveLength(2)
    }),
  )

  it.effect("leaves a single-task request on the existing path", () =>
    Effect.gen(function* () {
      const hooks = yield* setup
      const event = context("Fix the login button styling.")

      yield* hooks.trigger("session", "context", event)

      expect(texts(event)).toEqual(["Fix the login button styling."])
    }),
  )

  it.effect("leaves a request that asks for no work alone", () =>
    Effect.gen(function* () {
      const hooks = yield* setup
      const event = context("Why is the login page slow?")

      yield* hooks.trigger("session", "context", event)

      expect(texts(event)).toEqual(["Why is the login page slow?"])
    }),
  )

  it.effect("does not plan a subagent's own prompt", () =>
    Effect.gen(function* () {
      const hooks = yield* setup
      const event = context(request, "general")

      yield* hooks.trigger("session", "context", event)

      expect(texts(event)).toEqual([request])
    }),
  )

  it.effect("follows the project's planning settings", () =>
    Effect.gen(function* () {
      const hooks = yield* setup
      const config = yield* Config.Test
      yield* config.setEntries([
        new Document({ type: "document", info: new Info({ planning: new ConfigPlanning.Info({ enabled: false }) }) }),
      ])

      const disabled = context(request)
      yield* hooks.trigger("session", "context", disabled)
      expect(texts(disabled)).toEqual([request])

      yield* config.setEntries([
        new Document({ type: "document", info: new Info({ planning: new ConfigPlanning.Info({ max_tasks: 1 }) }) }),
      ])
      const limited = context("Fix the alpha module and update the beta module.")
      yield* hooks.trigger("session", "context", limited)
      expect(texts(limited)).toEqual(["Fix the alpha module and update the beta module."])

      yield* config.setEntries([])
      const enabled = context(request)
      yield* hooks.trigger("session", "context", enabled)
      expect(texts(enabled)[0]).toContain("<task-plan")
    }),
  )
})
