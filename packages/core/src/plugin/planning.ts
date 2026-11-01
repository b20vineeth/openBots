export * as PlanningPlugin from "./planning.js"

import { Message } from "@openbots/ai"
import { define } from "@openbots/plugin/effect/plugin"
import { Effect, Result } from "effect"
import { Agent } from "../agent.js"
import { Config } from "../config.js"
import { Model } from "../model.js"
import { Planner } from "../session/planner.js"
import { Tool } from "../tool.js"

const DEFAULT_MAX_TASKS = 6

/**
 * Adds a proposed task plan to the primary agent's request when the user asks for several
 * pieces of work. The plan is context for the model, not a scheduler: the agent still runs
 * through SessionRunCoordinator and reaches for SubagentTool on its own, and a plan that
 * cannot be produced leaves the single-agent request untouched.
 */
export const Plugin = define({
  id: "opencode.planning",
  effect: Effect.fn("PlanningPlugin.Plugin")(function* (ctx) {
    const config = yield* Config.Service
    const agents = yield* Agent.Service
    const tools = yield* Tool.Service
    const models = yield* Model.Service

    yield* ctx.session.hook("context", (event) =>
      Effect.gen(function* () {
        const entries = yield* config.entries()
        const planning = Config.latest(entries, "planning")
        if (planning?.enabled === false) return
        const request = latestRequest(event.messages)
        if (request === undefined) return
        const selected = yield* agents.get(event.agent)
        // A subagent already works on one delegated task; planning its prompt again only adds noise.
        if (selected === undefined || selected.mode === "subagent") return
        const registered = yield* agents.list()
        const available = yield* models.available()
        const analysis = Planner.analyze({
          request,
          primary: selected,
          agents: registered,
          tools: (yield* tools.list()).map((tool) => tool.name),
          models: available.map((model) => ({ providerID: model.providerID, id: model.id })),
          maxTasks: planning?.max_tasks ?? DEFAULT_MAX_TASKS,
          // Depth 0 keeps every task with the current agent; it still gets the plan.
          delegation: (Config.latest(entries, "experimental")?.subagent_depth ?? 1) > 0,
        })
        if (Result.isFailure(analysis)) return
        // One task needs no plan: the agent already handles a single task on its own.
        if (analysis.success.plan.tasks.length < 2) return
        // Before the user's prompt, matching where other turn-scoped reminders land.
        const at = event.messages.at(-1)?.role === "user" ? event.messages.length - 1 : event.messages.length
        event.messages.splice(at, 0, Message.user(Planner.render(analysis.success)))
      }),
    )
  }),
})

/** The newest thing the user asked for, ignoring reminders and delegated subagent prompts. */
function latestRequest(messages: ReadonlyArray<Message>): string | undefined {
  const message = messages.findLast((message) => message.role === "user")
  if (message === undefined) return undefined
  const text = message.content
    .flatMap((part) => (part.type === "text" ? [part.text] : []))
    .join("\n")
    .trim()
  if (text.length === 0) return undefined
  if (text.startsWith("<system-reminder>") || text.startsWith("<task-plan")) return undefined
  if (text.startsWith("You are a subagent spawned by another session.")) return undefined
  return text
}
