import { describe, expect } from "bun:test"
import { Agent } from "@openbots/core/agent"
import { Bus } from "@openbots/core/bus"
import { Concurrency } from "@openbots/core/concurrency"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Job } from "@openbots/core/job"
import { Location } from "@openbots/core/location"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { Model } from "@openbots/core/model"
import { PlanningPlugin } from "@openbots/core/plugin/planning"
import { Provider } from "@openbots/core/provider"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionEvent } from "@openbots/core/session/event"
import { SessionExecution } from "@openbots/core/session/execution"
import { SessionMessage } from "@openbots/core/session/message"
import { SessionRunnerModel } from "@openbots/core/session/runner/model"
import { SessionStore } from "@openbots/core/session/store"
import { SubagentJob } from "@openbots/core/session/subagent-job"
import { TaskControl } from "@openbots/core/session/task-control"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { TaskStore } from "@openbots/core/session/task-store"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { Money } from "@openbots/schema/money"
import { TaskPlan } from "@openbots/schema/task-plan"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Global } from "@openbots/util/global"
import { Cause, Effect, Exit, Fiber, Layer, Ref } from "effect"
import { tempGlobalLayer } from "./fixture/global"
import { offlineModels } from "./fixture/models"
import { tmpdir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

/**
 * A plan running through the real orchestration path: real Session and Job records, the real
 * WorkspaceGate, and the real Concurrency governor deciding how many children may run at once.
 *
 * Only the agent turn is scripted, which is the seam a model provider sits behind. That keeps the
 * capacity, ordering and slot-release assertions deterministic instead of dependent on how a
 * machine or a provider happens to behave during the run.
 */

const GIB = 1024 ** 3
const MIB = 1024 ** 2

/**
 * A 4 GiB, four-CPU machine: low-memory mode, where two agents may run at once because one CPU is
 * held back for the session the user is talking to. A 4 GiB machine with two CPUs allows one.
 */
const machine = Layer.effect(
  Concurrency.Service,
  Concurrency.make({
    sample: () => ({
      totalMemory: 4 * GIB,
      availableMemory: 4 * GIB * 0.6,
      processMemory: 300 * MIB,
      cpus: 4,
      load: 0,
    }),
  }),
)

/** How long one scripted child turn takes, so overlap and cancellation are observable. */
const turn = 80

const observed = { peakActive: 0, turns: 0 }

const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }

type TurnState = { readonly fiber?: Fiber.Fiber<void, unknown>; done: boolean }

/**
 * The scripted turn: it takes a governor slot exactly as the real execution does, records what
 * the child reported, and gives the slot back on completion, failure, or interruption.
 *
 * A child whose title contains "fail" cannot finish, which is how a provider or a task failure
 * reaches the plan without any test-only branch inside the scheduler.
 */
const executionNode = makeGlobalNode({
  service: SessionExecution.Service,
  layer: Layer.effect(
    SessionExecution.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const store = yield* SessionStore.Service
      const governor = yield* Concurrency.Service
      const turns = yield* Ref.make(new Map<Session.ID, TurnState>())

      const answer = (sessionID: Session.ID, title: string) =>
        Effect.gen(function* () {
          const assistantMessageID = SessionMessage.ID.create()
          yield* bus.publish(SessionEvent.Step.Started, {
            sessionID,
            assistantMessageID,
            agent: Agent.ID.make("reviewer"),
            model: Model.Ref.make({ id: Model.ID.make("child"), providerID: Provider.ID.make("test") }),
            started: 0,
          })
          yield* bus.publish(SessionEvent.Text.Started, { sessionID, assistantMessageID, ordinal: 0 })
          yield* bus.publish(SessionEvent.Text.Ended, {
            sessionID,
            assistantMessageID,
            ordinal: 0,
            text: `finished ${title}`,
          })
          yield* bus.publish(SessionEvent.Step.Ended, {
            sessionID,
            assistantMessageID,
            finish: "stop",
            cost: Money.USD.zero,
            tokens,
          })
        })

      const run = (sessionID: Session.ID, title: string) =>
        Effect.gen(function* () {
          const status = yield* governor.status
          yield* Effect.sync(() => {
            observed.peakActive = Math.max(observed.peakActive, status.active.length)
            observed.turns += 1
          })
          yield* Effect.sleep(turn)
          if (title.includes("fail")) yield* Effect.fail(new Error(`the agent could not finish ${title}`))
          yield* answer(sessionID, title)
        }).pipe(Effect.ensuring(governor.release(sessionID)))

      /** Admits one child through the governor's fair queue, then runs its turn. */
      const complete = (sessionID: Session.ID) =>
        Effect.gen(function* () {
          const session = yield* store.get(sessionID)
          if (session === undefined || session.title === undefined) return
          if ((yield* Ref.get(turns)).has(sessionID)) return
          yield* Ref.update(turns, (current) => new Map(current).set(sessionID, { done: false }))
          const status = yield* governor.status
          const fiber = yield* governor
            .schedule(
              { sessionID, projectID: session.projectID, machine: status.machineLimit, limit: status.machineLimit },
              run(sessionID, session.title),
            )
            .pipe(Effect.forkChild)
          yield* Ref.update(turns, (current) =>
            new Map(current).set(sessionID, { fiber, done: current.get(sessionID)?.done ?? false }),
          )
          const exit = yield* Fiber.await(fiber)
          yield* Ref.update(turns, (current) => new Map(current).set(sessionID, { done: true }))
          if (Exit.isSuccess(exit)) return
          // The child stopped because the plan was stopped: keep it an interruption, not an error.
          if (Cause.hasInterrupts(exit.cause)) return yield* Effect.interrupt
          return yield* new SessionRunnerModel.ModelNotSelectedError({ sessionID })
        })

      return SessionExecution.Service.of({
        active: Ref.get(turns).pipe(
          Effect.map((current) => new Set([...current].filter(([, state]) => !state.done).map(([id]) => id))),
        ),
        isActive: (sessionID) =>
          Ref.get(turns).pipe(Effect.map((current) => current.get(sessionID)?.done === false)),
        resume: (sessionID) => complete(sessionID),
        wake: () => Effect.void,
        interrupt: (sessionID) =>
          Effect.gen(function* () {
            const state = (yield* Ref.get(turns)).get(sessionID)
            if (state?.fiber === undefined) return false
            yield* Fiber.interrupt(state.fiber)
            yield* governor.release(sessionID)
            return true
          }),
        awaitIdle: (sessionID) =>
          Effect.gen(function* () {
            const state = (yield* Ref.get(turns)).get(sessionID)
            if (state?.fiber !== undefined) yield* Fiber.await(state.fiber).pipe(Effect.asVoid)
          }),
      })
    }),
  ),
  deps: [Bus.node, SessionStore.node, Concurrency.node],
})

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Database.node,
      Bus.node,
      Agent.node,
      Job.node,
      WorkspaceGate.node,
      Session.node,
      SessionExecution.node,
      LocationServiceMap.node,
      SubagentJob.node,
      Concurrency.node,
      TaskStore.node,
    ]),
    [
      SessionExecution.node.replace(executionNode),
      Concurrency.node.replace(machine),
      Global.node.replace(tempGlobalLayer),
      offlineModels,
    ],
  ),
)

const workspace = () =>
  Effect.acquireRelease(
    Effect.promise(() => tmpdir()),
    (dir) => Effect.promise(() => dir[Symbol.asyncDispose]()),
  )

const parentOf = (directory: { path: string }) =>
  Session.Service.use((sessions) =>
    sessions.create({
      location: Location.Ref.make({ directory: AbsolutePath.make(directory.path) }),
      title: "Plan owner",
    }),
  )

const task = (id: string, dependencies: readonly string[] = []): TaskPlan.Task => ({
  id: TaskPlan.TaskID.make(id),
  description: `Task ${id}`,
  objective: `Complete ${id}`,
  type: "other",
  agent: Agent.ID.make("build"),
  capabilities: [],
  dependencies: dependencies.map((dependency) => TaskPlan.TaskID.make(dependency)),
  expectedOutput: "A result",
  status: "pending",
  access: "read",
})

const reset = () =>
  Effect.sync(() => {
    observed.peakActive = 0
    observed.turns = 0
  })

/**
 * Bounded waiting on the real clock, so a scheduler that never dispatches fails the test instead of
 * hanging it, while first-call latency on a slow machine (cold layers, child Session setup) never
 * turns a working scheduler into a failure.
 */
function waitFor(description: string, check: Effect.Effect<boolean>, timeout = 30_000): Effect.Effect<void, Error> {
  return Effect.gen(function* () {
    const deadline = Date.now() + timeout
    while (Date.now() < deadline) {
      if (yield* check) return
      yield* Effect.promise(() => Bun.sleep(10))
    }
    return yield* Effect.fail(new Error(`timed out waiting for ${description}`))
  })
}

describe("A plan running through the concurrency governor", () => {
  it.live("runs independent tasks at the low-memory limit and consolidates one answer", () =>
    workspace().pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          yield* reset()
          const parent = yield* parentOf(directory)
          const governor = yield* Concurrency.Service
          const plan: TaskPlan.Plan = {
            id: TaskPlan.ID.make("plan-independent"),
            request: "Analyze the authentication flow, the database, the UI, and the tests.",
            tasks: [task("analyze-auth"), task("analyze-db"), task("analyze-ui"), task("analyze-tests")],
          }
          const run = yield* TaskScheduler.start({
            plan,
            parentSessionID: parent.id,
            spawn: TaskScheduler.spawnSession,
            workspace: directory.path,
          })
          // Two agents hold a model stream; the other two wait in the queue rather than starting.
          yield* waitFor(
            "two running and two queued agents",
            governor.status.pipe(Effect.map((status) => status.active.length === 2 && status.queued.length === 2)),
          )

          const result = yield* run.awaitAll({ timeout: 60_000 })
          expect(result.state).toBe("completed")
          expect(result.tasks.map((state) => state.status)).toEqual([
            "completed",
            "completed",
            "completed",
            "completed",
          ])
          expect(observed.peakActive).toBe(2)
          // Every task ran its own child session exactly once.
          expect(observed.turns).toBe(4)
          expect(new Set(result.tasks.map((state) => state.sessionID)).size).toBe(4)
          expect((yield* governor.status).active).toEqual([])
          expect((yield* governor.status).queued).toEqual([])

          const report = yield* run.report
          expect(report.outcome).toBe("completed")
          expect(report.entries.map((entry) => entry.status)).toEqual([
            "completed",
            "completed",
            "completed",
            "completed",
          ])
          expect(report.unresolved).toEqual([])
        }),
      ),
    ),
    // The test waits on the plan itself; the budget only has to outlast four child sessions on a
    // cold or loaded machine instead of Bun's five-second default.
    60_000,
  )

  it.live("orders a chain and lets unrelated work finish while it waits", () =>
    workspace().pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          yield* reset()
          const parent = yield* parentOf(directory)
          const plan: TaskPlan.Plan = {
            id: TaskPlan.ID.make("plan-chain"),
            request: "Investigate the authentication defect, fix it, run the tests, and analyze the database.",
            tasks: [
              task("investigate-auth"),
              task("fix-auth", ["investigate-auth"]),
              task("test-auth", ["fix-auth"]),
              task("analyze-db"),
            ],
          }
          const run = yield* TaskScheduler.start({
            plan,
            parentSessionID: parent.id,
            spawn: TaskScheduler.spawnSession,
            workspace: directory.path,
          })
          const result = yield* run.awaitAll({ timeout: 60_000 })

          expect(result.state).toBe("completed")
          const [investigate, fix, tests, database] = result.tasks
          expect(fix!.startedAt).toBeGreaterThanOrEqual(investigate!.completedAt ?? Number.POSITIVE_INFINITY)
          expect(tests!.startedAt).toBeGreaterThanOrEqual(fix!.completedAt ?? Number.POSITIVE_INFINITY)
          // The unrelated analysis was not serialized behind the chain.
          expect(database!.startedAt).toBeLessThan(tests!.completedAt ?? Number.NEGATIVE_INFINITY)
          // Capacity was used, but never beyond the machine's limit.
          expect(observed.peakActive).toBeLessThanOrEqual(2)
        }),
      ),
    ),
  )

  it.live("keeps unrelated agents running when one fails and reports partial completion", () =>
    workspace().pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          yield* reset()
          const parent = yield* parentOf(directory)
          const failing: TaskPlan.Plan = {
            id: TaskPlan.ID.make("plan-failure"),
            request: "Investigate the authentication defect, fix it, and analyze the database.",
            tasks: [task("fail-auth"), task("fix-auth", ["fail-auth"]), task("analyze-db")],
          }
          const run = yield* TaskScheduler.start({
            plan: failing,
            parentSessionID: parent.id,
            spawn: TaskScheduler.spawnSession,
            workspace: directory.path,
          })
          const result = yield* run.awaitAll({ timeout: 60_000 })

          expect(result.state).toBe("failed")
          expect(result.tasks.map((state) => state.status)).toEqual(["failed", "skipped", "completed"])
          // The failing agent's own error is preserved rather than replaced by a plan-level one.
          expect(result.tasks[0]?.error).toBeTruthy()
          expect(result.tasks[1]?.error).toContain("fail-auth")

          const report = yield* run.report
          expect(report.outcome).toBe("partial")
          // The failed analysis is never presented as done, and its dependent is not "missing".
          expect(report.entries[0]?.status).toBe("failed")
          expect(report.entries[0]?.error).toBeTruthy()
          expect(report.entries[1]?.status).toBe("skipped")
          expect(report.entries[2]?.status).toBe("completed")
          expect(report.unresolved.join("\n")).toContain("fail-auth")
        }),
      ),
    ),
  )

  it.live("gives a slot back when an agent is cancelled and finishes the rest", () =>
    workspace().pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          yield* reset()
          const parent = yield* parentOf(directory)
          const governor = yield* Concurrency.Service
          const gate = yield* WorkspaceGate.Service
          const plan: TaskPlan.Plan = {
            id: TaskPlan.ID.make("plan-cancel"),
            request: "Analyze the authentication flow, the database, the UI, and the tests.",
            tasks: [task("analyze-auth"), task("analyze-db"), task("analyze-ui"), task("analyze-tests")],
          }
          const run = yield* TaskScheduler.start({
            plan,
            parentSessionID: parent.id,
            spawn: TaskScheduler.spawnSession,
            workspace: directory.path,
          })
          yield* waitFor(
            "two running and two queued agents",
            governor.status.pipe(Effect.map((status) => status.active.length === 2 && status.queued.length === 2)),
          )

          // The scheduler dispatches every ready task at once; the governor is what decides
          // which of those children actually hold a slot, so read the split from it.
          const busy = yield* governor.status
          const held = yield* run.snapshot
          const bySession = new Map(held.tasks.map((state) => [state.sessionID, state.task.id]))
          const running = busy.active.map((entry) => bySession.get(entry.sessionID)!)
          const queued = busy.queued.map((entry) => bySession.get(entry.sessionID)!)
          expect(running).toHaveLength(2)
          // One running agent and one that never started are stopped; the other two are not.
          expect(yield* run.cancel(running[0]!)).toBe(true)
          expect(yield* run.cancel(queued[0]!)).toBe(true)

          const result = yield* run.awaitAll({ timeout: 60_000 })
          const statuses = new Map(result.tasks.map((state) => [state.task.id, state.status]))
          expect(statuses.get(running[0]!)).toBe("cancelled")
          expect(statuses.get(queued[0]!)).toBe("cancelled")
          expect(result.tasks.filter((state) => state.status === "completed")).toHaveLength(2)

          // The cancelled agent's slot was handed on, so no capacity leaked away.
          expect((yield* governor.status).active).toEqual([])
          expect((yield* governor.status).queued).toEqual([])
          const workspaceStatus = yield* gate.status(directory.path)
          expect(workspaceStatus.readers).toEqual([])
          expect(workspaceStatus.exclusive).toBeUndefined()
          expect(workspaceStatus.queued).toEqual([])

          const report = yield* run.report
          expect(report.outcome).toBe("partial")
        }),
      ),
    ),
  )

  it.live("keeps a live plan addressable for controls while it runs", () =>
    workspace().pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          yield* reset()
          const parent = yield* parentOf(directory)
          const store = yield* TaskStore.Service
          // Twenty independent tasks give the plan a run long enough to control from outside the
          // effect that started it, exactly as the panel does through the server.
          const modules = Array.from({ length: 20 }, (_, index) => `Investigate module ${index + 1}`)
          const fiber = yield* PlanningPlugin.prepare({
            sessionID: parent.id,
            request: modules.join(" and "),
            primary: {
              id: Agent.ID.make("build"),
              mode: "primary",
              hidden: false,
              permissions: [
                { action: "*", resource: "*", effect: "deny" },
                { action: "read", resource: "*", effect: "allow" },
                { action: "grep", resource: "*", effect: "allow" },
                { action: "glob", resource: "*", effect: "allow" },
                { action: "subagent", resource: "*", effect: "allow" },
              ],
            },
            agents: [
              {
                id: Agent.ID.make("general"),
                mode: "subagent",
                hidden: false,
                permissions: [{ action: "*", resource: "*", effect: "allow" }],
              },
            ],
            tools: ["read", "grep", "glob"],
            models: [],
            maxTasks: modules.length,
            delegation: true,
          }).pipe(Effect.forkChild)

          yield* waitFor(
            "the plan to persist",
            store.plans(parent.id).pipe(Effect.map((plans) => plans.length > 0)),
          )
          const planID = (yield* store.plans(parent.id))[0]!.id
          yield* waitFor("the first task to start", Effect.sync(() => observed.turns > 0))

          // The run is reachable while it executes, not only once its scope closes.
          expect(TaskControl.active(planID)).toBe(true)
          expect((yield* TaskControl.control(planID, { action: "pause", actor: "user" })).changed).toBe(true)
          expect((yield* TaskControl.control(planID, { action: "resume", actor: "user" })).changed).toBe(true)

          const prepared = yield* Fiber.join(fiber)
          expect(prepared?.state?.state).toBe("completed")
          expect(prepared?.state?.tasks.map((state) => state.status)).toEqual(modules.map(() => "completed"))
          // The registration ends with the plan, so a finished plan is no longer addressable.
          expect(TaskControl.active(planID)).toBe(false)
        }),
      ),
    ),
    // Twenty child sessions take longer than the default budget on a cold, loaded machine; the
    // assertions above still wait on the plan itself rather than on elapsed time.
    60_000,
  )
})
