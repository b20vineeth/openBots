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
import { ConfigExperimental } from "@openbots/schema/config/experimental"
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

const context = (text: string | undefined, sessionID: Session.ID, agent = "build"): SessionHooks["context"] => ({
  sessionID,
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

/**
 * Delegation stays off in this suite: it covers the context hook, while running a plan through
 * real child Sessions has its own live suite (`plugin-planning-scheduler`).
 */
const undelegated = (info: Info = new Info()) =>
  new Document({
    type: "document",
    info: new Info({ ...info, experimental: new ConfigExperimental.Info({ subagent_depth: 0 }) }),
  })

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
  const config = yield* Config.Test
  yield* config.setEntries([undelegated()])
  const plugins = yield* Plugin.Service
  const host = yield* PluginHost.make(plugins)
  yield* PlanningPlugin.Plugin.effect(host)
  // A plan is durable, so it references a real Session row like any other plan in a conversation.
  const session = yield* host.session.create({ title: "Planning" })
  return { hooks: yield* PluginHooks.Service, sessionID: session.id }
})

describe("PlanningPlugin", () => {
  it.effect("adds a proposed plan before a multi-part request", () =>
    Effect.gen(function* () {
      const { hooks, sessionID } = yield* setup
      const event = context(request, sessionID)

      yield* hooks.trigger("session", "context", event)

      expect(event.messages).toHaveLength(2)
      expect(texts(event)[0]).toContain("<task-plan")
      expect(texts(event)[0]).toContain("task-4 [review] Review unit tests")
      expect(texts(event)[1]).toBe(request)
      // Planning is context only: the system prompt stays as it was, and no checklist tool is
      // advertised beside the plan that now tracks the work.
      expect(event.system.map((part) => part.text)).toEqual(["system"])
      expect(event.tools).toEqual({})
    }),
  )

  it.effect("plans the full delivery request without dropping Git steps", () =>
    Effect.gen(function* () {
      const { hooks, sessionID } = yield* setup
      const event = context(
        "Fetch and inspect latest main, investigate the Settings issue, implement a verified fix, run relevant tests, review the changes, commit and push, verify the PR checks, merge into main, and verify the final main.",
        sessionID,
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

  it.effect("plans a request once, even when the same request is triggered again", () =>
    Effect.gen(function* () {
      const { hooks, sessionID } = yield* setup
      const first = context(request, sessionID)

      yield* hooks.trigger("session", "context", first)
      expect(first.messages).toHaveLength(2)

      // A retry of the same turn reloads the request from history; the stored plan is the memo, so
      // the task list is neither proposed nor injected a second time.
      yield* hooks.trigger("session", "context", first)
      expect(first.messages).toHaveLength(2)

      // A retry that reloads the conversation already carrying this plan gets no second task list,
      // and the durable plan is never created again.
      const retry = context(request, sessionID)
      retry.messages.unshift(Message.user(texts(first)[0] ?? ""))
      yield* hooks.trigger("session", "context", retry)
      expect(retry.messages).toHaveLength(2)
      expect(texts(retry)[1]).toBe(request)
    }),
  )

  it.effect("leaves a single-task request on the existing path", () =>
    Effect.gen(function* () {
      const { hooks, sessionID } = yield* setup
      const event = context("Fix the login button styling.", sessionID)

      yield* hooks.trigger("session", "context", event)

      expect(texts(event)).toEqual(["Fix the login button styling."])
    }),
  )

  it.effect("leaves a request that asks for no work alone", () =>
    Effect.gen(function* () {
      const { hooks, sessionID } = yield* setup
      const event = context("Why is the login page slow?", sessionID)

      yield* hooks.trigger("session", "context", event)

      expect(texts(event)).toEqual(["Why is the login page slow?"])
    }),
  )

  it.effect("does not plan a subagent's own prompt", () =>
    Effect.gen(function* () {
      const { hooks, sessionID } = yield* setup
      const event = context(request, sessionID, "general")

      yield* hooks.trigger("session", "context", event)

      expect(texts(event)).toEqual([request])
    }),
  )

  it.effect("follows the project's planning settings", () =>
    Effect.gen(function* () {
      const { hooks, sessionID } = yield* setup
      const config = yield* Config.Test
      yield* config.setEntries([
        undelegated(new Info({ planning: new ConfigPlanning.Info({ enabled: false }) })),
      ])

      const disabled = context(request, sessionID)
      yield* hooks.trigger("session", "context", disabled)
      expect(texts(disabled)).toEqual([request])

      yield* config.setEntries([undelegated(new Info({ planning: new ConfigPlanning.Info({ max_tasks: 1 }) }))])
      const limited = context("Fix the alpha module and update the beta module.", sessionID)
      yield* hooks.trigger("session", "context", limited)
      expect(texts(limited)).toEqual(["Fix the alpha module and update the beta module."])

      yield* config.setEntries([undelegated()])
      const enabled = context(request, sessionID)
      yield* hooks.trigger("session", "context", enabled)
      expect(texts(enabled)[0]).toContain("<task-plan")
    }),
  )
})
