export * as PlanningPlugin from "./planning.js"

import { Message } from "@openbots/ai"
import { define } from "@openbots/plugin/effect/plugin"
import { TaskPlan } from "@openbots/schema/task-plan"
import { Effect, Result } from "effect"
import { Agent } from "../agent.js"
import { Config } from "../config.js"
import { Model } from "../model.js"
import { Session } from "../session.js"
import { PlanSummary } from "../session/plan-summary.js"
import { Planner } from "../session/planner.js"
import { RequirementState } from "../requirement-state.js"
import { TaskScheduler } from "../session/task-scheduler.js"
import { TaskControl } from "../session/task-control.js"
import { TaskStore } from "../session/task-store.js"
import { VerificationReport } from "../session/verification.js"
import { WorkspaceGate } from "../session/workspace-gate.js"
import { Job } from "../job.js"
import { SubagentJob } from "../session/subagent-job.js"
import { Tool } from "../tool.js"

const DEFAULT_MAX_TASKS = 12

export interface PrepareInput {
  readonly sessionID: Session.ID
  readonly request: string
  readonly primary: Planner.Candidate
  readonly agents: readonly Planner.Candidate[]
  readonly tools: readonly string[]
  readonly models: readonly Planner.ModelRef[]
  readonly maxTasks: number
  /** Whether the project allows a child session at all (`experimental.subagent_depth`). */
  readonly delegation: boolean
  /** Whether this plan already ran in the conversation, so a later step never repeats it. */
  readonly completed?: (planID: TaskPlan.ID) => boolean
}

export interface Prepared {
  readonly plan: TaskPlan.Plan
  /** Present when the plan really ran through the scheduler. */
  readonly state?: TaskScheduler.PlanState
  /** The message the primary agent reads: the plan, and the settled results when it ran. */
  readonly text: string
}

/**
 * Turns one live request into either plan context or one scheduled run.
 *
 * Planning stays advisory unless the planner produced several tasks that registered subagents may
 * take: then the existing scheduler runs them as child Sessions through `spawnSession`, with the
 * existing workspace gate, concurrency governor, permissions and jobs deciding what happens. The
 * primary session waits for the aggregate here, in its own scope, so cancelling it cancels the
 * plan. A plan that already ran is never started again.
 */
export const prepare = (
  input: PrepareInput,
): Effect.Effect<
  Prepared | undefined,
  never,
  Session.Service | WorkspaceGate.Service | Job.Service | SubagentJob.Service | Agent.Service | TaskStore.Service
> =>
  Effect.gen(function* () {
  const sessions = yield* Session.Service
  const session = yield* sessions.get(input.sessionID).pipe(Effect.orElseSucceed(() => undefined))
  // A child already works one delegated task; planning there would nest orchestration.
  if (session?.parentID !== undefined) return undefined

  const analysis = Planner.analyze({
    request: input.request,
    primary: input.primary,
    agents: input.agents,
    tools: input.tools,
    models: input.models,
    maxTasks: input.maxTasks,
    delegation: input.delegation,
  })
  if (Result.isFailure(analysis)) return undefined
  // One task needs no plan: the agent already handles a single task on its own.
  if (analysis.success.plan.tasks.length < 2) return undefined
  if (input.completed?.(analysis.success.plan.id)) return undefined

  // No subagent may take a task, or there is nowhere to create a child: keep the proposal as
  // context and let the single agent work.
  if (!analysis.success.delegatable || session === undefined)
    return { plan: analysis.success.plan, text: Planner.render(analysis.success) }

  return yield* Effect.scoped(
    Effect.gen(function* () {
      const store = yield* TaskStore.Service
      // The plan is durable before the first task is dispatched, so a process that dies here
      // leaves a graph to restore instead of work nobody can account for. A plan that already
      // ran in this conversation is returned above, so this only stores a new run.
      yield* store.create({ sessionID: input.sessionID, plan: analysis.success.plan })
      // A plan this Session already began resumes from what it recorded: settled tasks are not
      // repeated, and a task that had started comes back interrupted rather than running twice.
      const stored = yield* store.stored({ sessionID: input.sessionID, planID: analysis.success.plan.id })
      const run = yield* TaskScheduler.start({
        plan: analysis.success.plan,
        parentSessionID: input.sessionID,
        workspace: session.location.directory,
        spawn: TaskScheduler.spawnSession,
        maxTasks: input.maxTasks,
        ...(stored === undefined ? {} : { resume: stored.tasks }),
        record: (change) =>
          store
            .record({
              sessionID: input.sessionID,
              change: {
                planID: analysis.success.plan.id,
                taskID: change.task,
                status: change.status,
                ...(change.reason === undefined ? {} : { reason: change.reason }),
                ...(change.error === undefined ? {} : { error: change.error }),
                ...(change.attempts === undefined ? {} : { attempts: change.attempts }),
                ...(change.startedAt === undefined ? {} : { startedAt: change.startedAt }),
                ...(change.completedAt === undefined ? {} : { completedAt: change.completedAt }),
                ...(change.sessionID === undefined ? {} : { taskSessionID: change.sessionID }),
                ...(change.result === undefined ? {} : { result: change.result }),
              },
            })
            .pipe(
              Effect.catchCause((cause) =>
                Effect.logWarning("failed to persist task state", { sessionID: input.sessionID, cause }),
              ),
            ),
      }).pipe(Effect.orDie)
      // Controls from the task panel or the API reach this run by plan ID. Register while the plan
      // is running, not when its scope closes, or every control during execution is refused. The
      // release ends with the scope, so a stopped plan stops accepting controls instead of acting
      // on a handle nobody owns.
      yield* Effect.acquireRelease(TaskControl.register(run), (release) => release)
      // A plan that outlives its barrier still has to report what settled; the scope then stops
      // whatever is left, so the caller never waits forever and nothing keeps running.
      const state = yield* run
        .awaitAll()
        .pipe(Effect.catchTag("TaskScheduler.WaitTimeout", () => run.snapshot))
      const report = PlanSummary.aggregate({ plan: analysis.success.plan, state })
      // Completion is gated by the durable verification report, not by a child task saying it
      // finished. The primary agent reads this before answering, so a plan without passing
      // mandatory evidence cannot be described as successfully completed.
      const verification = yield* store.verification({
        sessionID: input.sessionID,
        planID: analysis.success.plan.id,
      })
      return {
        plan: analysis.success.plan,
        state,
        text: [
          `<task-plan-result plan="${analysis.success.plan.id}" state="${state.state}">`,
          Planner.render(analysis.success),
          "",
          PlanSummary.render(report),
          ...(verification === undefined ? [] : ["", VerificationReport.render(verification)]),
          "",
          verification?.decision === "verified"
            ? "The verification decision is `verified`; every mandatory check has passing evidence."
            : "Do not report this work as successfully completed. State the failed, blocked, or missing evidence from the verification report above.",
          "</task-plan-result>",
        ].join("\n"),
      }
    }),
  )
  })

/**
 * Adds a proposed task plan to the primary agent's request when the user asks for several
 * pieces of work, and runs it through the existing scheduler when subagents may take the tasks.
 * A plan that cannot be produced, or that only one agent can do, leaves today's single-agent
 * request untouched apart from the advisory plan it already added.
 */
export const Plugin = define({
  id: "tool.planning",
  effect: Effect.fn("PlanningPlugin.Plugin")(function* (ctx) {
    const config = yield* Config.Service
    const agents = yield* Agent.Service
    const tools = yield* Tool.Service
    const models = yield* Model.Service
    // Hooks run in a narrower context than the plugin effect, so the scheduling services are
    // captured here and supplied to the run explicitly.
    const runtime = yield* Effect.context<
      Session.Service | WorkspaceGate.Service | Job.Service | SubagentJob.Service | Agent.Service | TaskStore.Service
    >()

    yield* ctx.session.hook("context", (event) =>
      Effect.gen(function* () {
        const entries = yield* config.entries()
        const planning = Config.latest(entries, "planning")
        if (planning?.enabled === false) return
        const request = latestRequest(event.messages)
        if (request === undefined) return
        // A request whose requirements are unresolved is never decomposed into tasks: a plan would
        // schedule work the user has not decided yet. The requirement gate owns that decision and is
        // derived from the stored specification, not from anything a model said.
        const requirement = RequirementState.current()?.decision(event.sessionID)
        if (requirement !== undefined && !requirement.allowed) return
        const selected = yield* agents.get(event.agent)
        // A subagent already works on one delegated task; planning its prompt again only adds noise.
        if (selected === undefined || selected.mode === "subagent") return
        const registered = yield* agents.list()
        const available = yield* models.available()
        const prepared = yield* prepare({
          sessionID: event.sessionID,
          request,
          primary: selected,
          agents: registered,
          tools: (yield* tools.list()).map((tool) => tool.name),
          models: available.map((model) => ({ providerID: model.providerID, id: model.id })),
          maxTasks: planning?.max_tasks ?? DEFAULT_MAX_TASKS,
          // Depth 0 keeps every task with the current agent; it still gets the plan.
          delegation: (Config.latest(entries, "experimental")?.subagent_depth ?? 1) > 0,
          completed: (planID) => scheduled(event.messages, planID),
        }).pipe(Effect.provideContext(runtime))
        if (prepared === undefined) return
        // Before the user's prompt, matching where other turn-scoped reminders land.
        const at = event.messages.at(-1)?.role === "user" ? event.messages.length - 1 : event.messages.length
        event.messages.splice(at, 0, Message.user(prepared.text))
        // A plan that ran is a durable result, so a later step or a restart never runs it again.
        if (prepared.state === undefined) return
        yield* ctx.session
          .synthetic({ sessionID: event.sessionID, text: prepared.text, resume: false })
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("failed to persist capability plan result", { sessionID: event.sessionID, cause }),
            ),
          )
      }),
    )
  }),
})

/** Whether this conversation already carries the settled result of one plan. */
export const scheduled = (messages: ReadonlyArray<Message>, planID: TaskPlan.ID) =>
  messages.some((message) =>
    message.content.some((part) => part.type === "text" && part.text.includes(`<task-plan-result plan="${planID}"`)),
  )

/** The newest thing the user asked for, ignoring reminders, plans and delegated subagent prompts. */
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
