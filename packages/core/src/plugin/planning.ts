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
import { PlanProposal } from "../session/plan-proposal.js"
import { RequirementState } from "../requirement-state.js"
import { TaskScheduler } from "../session/task-scheduler.js"
import { TaskControl } from "../session/task-control.js"
import { TaskStore } from "../session/task-store.js"
import { VerificationReport } from "../session/verification.js"
import { WorkspaceGate } from "../session/workspace-gate.js"
import { Job } from "../job.js"
import { SubagentJob } from "../session/subagent-job.js"
import { Tool } from "../tool.js"
import { internal } from "./internal-message.js"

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
  /** Whether this plan's settled result already ran in the conversation, so it never runs again. */
  readonly completed?: (planID: TaskPlan.ID) => boolean
  /** Whether the conversation already carries this plan, so its task list is not injected again. */
  readonly announced?: (planID: TaskPlan.ID) => boolean
  /** Asks the Session's model for a task proposal. Absent keeps deterministic planning only. */
  readonly propose?: (request: string, maxTasks: number) => Effect.Effect<readonly Planner.Proposed[] | undefined>
}

export interface Prepared {
  readonly plan: TaskPlan.Plan
  /** Present when the plan really ran through the scheduler. */
  readonly state?: TaskScheduler.PlanState
  /** Present only when the conversation has not seen this plan yet; absent means inject nothing. */
  readonly text?: string
}

/**
 * Turns one live request into one durable plan, and runs it through the existing scheduler when
 * registered subagents may take the tasks.
 *
 * The stored plan row is the memo for the conversation, and its identity is derived from the
 * request before any model runs. A plan that already exists is never proposed, created or run
 * again: a settled plan returns nothing to inject, and an unfinished one resumes from what it
 * recorded instead of being planned twice. That is what keeps retries, repeated Steps and streaming
 * attempts idempotent.
 *
 * A plan is stored even when no child Session can take a task, because the plan is the
 * conversation's record of the work rather than a by-product of delegation.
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

    const store = yield* TaskStore.Service
    const plannerInput: Planner.Input = {
      request: input.request,
      sessionID: input.sessionID,
      primary: input.primary,
      agents: input.agents,
      tools: input.tools,
      models: input.models,
      maxTasks: input.maxTasks,
      delegation: input.delegation,
    }
    const planID = Planner.planIDFor(plannerInput)
    // A settled result already in the conversation is never planned again, even if its row was lost.
    if (input.completed?.(planID)) return undefined

    const stored = yield* store.stored({ sessionID: input.sessionID, planID })
    if (stored !== undefined) {
      const analysis = remembered(stored)
      const announced = input.announced?.(planID) === true
      const resumable =
        stored.status === "pending" &&
        session !== undefined &&
        input.delegation &&
        stored.tasks.some((task) => task.task.agent !== input.primary.id)
      if (resumable)
        return yield* execute({
          input,
          store,
          plan: stored.plan,
          analysis,
          workspace: session.location.directory,
          resume: stored.tasks,
        })
      return { plan: stored.plan, ...(announced ? {} : { text: Planner.render(analysis) }) }
    }

    // The conversation already carries this plan but its row is gone: never plan or run it twice.
    if (input.announced?.(planID) === true) return undefined

    const analysis = yield* analyse({ input, plannerInput })
    // One task needs no plan: the agent already handles a single task on its own.
    if (analysis === undefined || analysis.plan.tasks.length < 2) return undefined
    // Durable before the first task is dispatched, so a process that dies here leaves a graph to
    // account for instead of work nobody recorded.
    // A plan that cannot be recorded is not shown: the panel reads the durable row, so an
    // unrecorded plan would be a second progress surface that never updates. The request simply
    // continues without a plan instead of failing the turn.
    const created = yield* store.create({ sessionID: input.sessionID, plan: analysis.plan }).pipe(
      Effect.as(true),
      Effect.catchCause((cause) =>
        Effect.logWarning("failed to record task plan", { sessionID: input.sessionID, cause }).pipe(
          Effect.as(false),
        ),
      ),
    )
    if (!created) return undefined
    if (!analysis.delegatable || session === undefined) return { plan: analysis.plan, text: Planner.render(analysis) }
    return yield* execute({ input, store, plan: analysis.plan, analysis, workspace: session.location.directory })
  })

/** The proposal the model makes, with the deterministic planner as the fallback. */
const analyse = (args: { readonly input: PrepareInput; readonly plannerInput: Planner.Input }) =>
  Effect.gen(function* () {
    const deterministic = Planner.analyze(args.plannerInput)
    // A question or a remark is never sent to the model for decomposition: the request itself
    // decides whether there is work to plan, so no provider can invent a plan for a question.
    if (Result.isFailure(deterministic) && deterministic.failure._tag === "EmptyRequest") return undefined
    if (args.input.propose !== undefined) {
      const proposed = yield* args.input
        .propose(args.input.request, args.input.maxTasks)
        .pipe(Effect.catchCause(() => Effect.succeed(undefined)))
      if (proposed !== undefined && proposed.length > 0) {
        const analysis = Planner.proposal(args.plannerInput, proposed)
        if (Result.isSuccess(analysis)) return analysis.success
      }
    }
    if (Result.isSuccess(deterministic)) return deterministic.success
    yield* Effect.logDebug("the request was not decomposed into a plan", {
      request: args.plannerInput.request,
      failure: deterministic.failure._tag,
    })
    return undefined
  })

/** A stored plan as the renderer reads it: the durable row, not a fresh analysis, is the truth. */
const remembered = (stored: TaskStore.Stored): Planner.Analysis => ({
  plan: stored.plan,
  independent: TaskPlan.ready(stored.plan.tasks),
  delegatable: true,
  missing: [],
})

const execute = (args: {
  readonly input: PrepareInput
  readonly store: TaskStore.Interface
  readonly plan: TaskPlan.Plan
  readonly analysis: Planner.Analysis
  readonly workspace: string
  readonly resume?: readonly TaskScheduler.TaskState[]
}) =>
  Effect.scoped(
    Effect.gen(function* () {
      const run = yield* TaskScheduler.start({
        plan: args.plan,
        parentSessionID: args.input.sessionID,
        workspace: args.workspace,
        spawn: TaskScheduler.spawnSession,
        maxTasks: args.input.maxTasks,
        ...(args.resume === undefined ? {} : { resume: args.resume }),
        record: (change) =>
          args.store
            .record({
              sessionID: args.input.sessionID,
              change: {
                planID: args.plan.id,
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
                Effect.logWarning("failed to persist task state", { sessionID: args.input.sessionID, cause }),
              ),
            ),
      }).pipe(Effect.orDie)
      // Controls from the task panel or the API reach this run by plan ID. Register while the plan
      // is running, not when its scope closes, or every control during execution is refused.
      yield* Effect.acquireRelease(TaskControl.register(run), (release) => release)
      // A plan that outlives its barrier still has to report what settled; the scope then stops
      // whatever is left, so the caller never waits forever and nothing keeps running.
      const state = yield* run
        .awaitAll()
        .pipe(Effect.catchTag("TaskScheduler.WaitTimeout", () => run.snapshot))
      const report = PlanSummary.aggregate({ plan: args.plan, state })
      // Completion is gated by the durable verification report, not by a child task saying it
      // finished. The primary agent reads this before answering, so a plan without passing
      // mandatory evidence cannot be described as successfully completed.
      const verification = yield* args.store.verification({
        sessionID: args.input.sessionID,
        planID: args.plan.id,
      })
      return {
        plan: args.plan,
        state,
        text: [
          `<task-plan-result plan="${args.plan.id}" state="${state.state}">`,
          Planner.render(args.analysis),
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

/**
 * Adds the conversation's plan to the primary agent's request, once, and runs it through the
 * existing scheduler when subagents may take the tasks.
 *
 * A persisted plan is the authoritative progress surface, so the checklist tool stops being
 * advertised while one exists; its Markdown list and the plan would otherwise both claim to track
 * the same work. A request that produces no plan keeps today's single-agent behaviour and keeps
 * `todowrite` for its own working notes.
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
          announced: (planID) => announced(event.messages, planID),
          propose: (request, maxTasks) =>
            PlanProposal.propose({
              request,
              maxTasks,
              call: (prompt) => ctx.generate.text({ prompt }).pipe(Effect.map((output) => output.text)),
            }).pipe(Effect.map((result) => (Result.isSuccess(result) ? result.success : undefined))),
        }).pipe(Effect.provideContext(runtime))
        if (prepared === undefined) return
        // The plan graph is authoritative for this conversation: stop advertising the checklist
        // tool, so two surfaces never report different progress for the same work.
        delete event.tools.todowrite
        // A plan the conversation already carries is not injected again. Only a new plan, or one a
        // compaction dropped from history, adds its task list.
        if (prepared.text === undefined) return
        // Before the user's prompt, matching where other turn-scoped reminders land.
        const at = event.messages.at(-1)?.role === "user" ? event.messages.length - 1 : event.messages.length
        event.messages.splice(at, 0, Message.user(prepared.text))
        // Durable, so a later Step, a compaction or a restart reads the same plan instead of a new
        // one, and the model never re-reads the same task list on every Step.
        yield* ctx.session
          .synthetic({ sessionID: event.sessionID, text: prepared.text, resume: false })
          .pipe(
            Effect.catchCause((cause) =>
              Effect.logWarning("failed to persist task plan context", { sessionID: event.sessionID, cause }),
            ),
          )
      }),
    )
  }),
})

/** Whether this conversation already carries the settled result of one plan. */
export const scheduled = (messages: ReadonlyArray<Message>, planID: TaskPlan.ID) =>
  messages.some((message) =>
    message.content.some(
      (part) => part.type === "text" && part.text.includes(`<task-plan-result plan="${planID}"`),
    ),
  )

/** Whether this conversation already carries this plan, in proposal or settled form. */
export const announced = (messages: ReadonlyArray<Message>, planID: TaskPlan.ID) =>
  messages.some((message) =>
    message.content.some(
      (part) =>
        part.type === "text" &&
        (part.text.includes(`<task-plan id="${planID}"`) || part.text.includes(`<task-plan-result plan="${planID}"`)),
    ),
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
  // Planning a completion notice would decompose work the user never asked for; the parent already
  // resumes on the notice itself, so the only provider call it needs is the parent's own.
  if (internal(text)) return undefined
  return text
}
