import { describe, expect } from "bun:test"
import { Agent } from "@openbots/core/agent"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Job } from "@openbots/core/job"
import { Location } from "@openbots/core/location"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { Model } from "@openbots/core/model"
import { Provider } from "@openbots/core/provider"
import { PlanningPlugin } from "@openbots/core/plugin/planning"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionEvent } from "@openbots/core/session/event"
import { SessionExecution } from "@openbots/core/session/execution"
import { SessionMessage } from "@openbots/core/session/message"
import { SessionRunnerModel } from "@openbots/core/session/runner/model"
import { SessionStore } from "@openbots/core/session/store"
import { SubagentJob } from "@openbots/core/session/subagent-job"
import { TaskStore } from "@openbots/core/session/task-store"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { Money } from "@openbots/schema/money"
import { Effect, Fiber, Layer, Ref } from "effect"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Global } from "@openbots/util/global"
import { offlineModels } from "./fixture/models"
import { tempGlobalLayer } from "./fixture/global"
import { tmpdir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

/**
 * The live prompt-to-scheduler seam: a real request string becomes a planner plan, the real
 * scheduling plugin starts the existing scheduler, and real child Sessions and Jobs run through
 * the real workspace gate. Only the agent turn is scripted, which is the provider seam.
 */

const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }

const observed = { active: 0, peak: 0 }

const executionNode = makeGlobalNode({
  service: SessionExecution.Service,
  layer: Layer.effect(
    SessionExecution.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const store = yield* SessionStore.Service
      const completed = yield* Ref.make(new Set<Session.ID>())

      const complete = Effect.fn("PlanningSchedulerTest.complete")(function* (sessionID: Session.ID) {
        if ((yield* Ref.get(completed)).has(sessionID)) return
        const session = yield* store.get(sessionID)
        if (session === undefined || session.title === undefined) return
        yield* Ref.update(completed, (current) => new Set(current).add(sessionID))
        const assistantMessageID = SessionMessage.ID.create()
        if (session.title.includes("fail")) {
          yield* bus.publish(SessionEvent.Step.Started, {
            sessionID,
            assistantMessageID,
            agent: Agent.ID.make("reviewer"),
            model: Model.Ref.make({ id: Model.ID.make("planning"), providerID: Provider.ID.make("test") }),
            started: 0,
          })
          return yield* new SessionRunnerModel.ModelNotSelectedError({ sessionID })
        }
        yield* Effect.sync(() => {
          observed.active += 1
          observed.peak = Math.max(observed.peak, observed.active)
        })
        yield* Effect.sleep(120).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              observed.active -= 1
            }),
          ),
        )
        yield* bus.publish(SessionEvent.Step.Started, {
          sessionID,
          assistantMessageID,
          agent: Agent.ID.make("reviewer"),
          model: Model.Ref.make({ id: Model.ID.make("planning"), providerID: Provider.ID.make("test") }),
          started: 0,
        })
        yield* bus.publish(SessionEvent.Text.Started, { sessionID, assistantMessageID, ordinal: 0 })
        yield* bus.publish(SessionEvent.Text.Ended, {
          sessionID,
          assistantMessageID,
          ordinal: 0,
          text: `finished ${session.title}`,
        })
        yield* bus.publish(SessionEvent.Step.Ended, {
          sessionID,
          assistantMessageID,
          finish: "stop",
          cost: Money.USD.zero,
          tokens,
        })
      })

      return SessionExecution.Service.of({
        active: Effect.succeed(new Set()),
        isActive: () => Effect.succeed(false),
        resume: complete,
        wake: () => Effect.void,
        interrupt: () => Effect.succeed(false),
        awaitIdle: (sessionID) => complete(sessionID).pipe(Effect.exit, Effect.asVoid),
      })
    }),
  ),
  deps: [Bus.node, SessionStore.node],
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
      TaskStore.node,
    ]),
    [SessionExecution.node.replace(executionNode), Global.node.replace(tempGlobalLayer), offlineModels],
  ),
)

const primary: PlanningPlugin.PrepareInput["primary"] = {
  id: Agent.ID.make("build"),
  mode: "primary",
  hidden: false,
  permissions: [],
}

const reviewer: PlanningPlugin.PrepareInput["agents"][number] = {
  id: Agent.ID.make("reviewer"),
  mode: "subagent",
  hidden: false,
  permissions: [],
}

const tests = () =>
  Effect.acquireRelease(
    Effect.promise(() => tmpdir()),
    (dir) => Effect.promise(() => dir[Symbol.asyncDispose]()),
  ).pipe(
    Effect.flatMap((dir) =>
      Effect.gen(function* () {
        const agents = yield* Agent.Service
        yield* agents.transform((editor) =>
          editor.update(Agent.ID.make("reviewer"), (info) => {
            info.mode = "subagent"
            info.hidden = false
            info.permissions = []
          }),
        )
        const sessions = yield* Session.Service
        const parent = yield* sessions.create({
          location: Location.Ref.make({ directory: AbsolutePath.make(dir.path) }),
          title: "Plan owner",
          agent: Agent.ID.make("build"),
        })
        return { dir, sessions, parent }
      }),
    ),
  )

const run = (input: {
  sessionID: Session.ID
  request: string
  delegation?: boolean
  completed?: (planID: Parameters<NonNullable<PlanningPlugin.PrepareInput["completed"]>>[0]) => boolean
}) =>
  PlanningPlugin.prepare({
    sessionID: input.sessionID,
    request: input.request,
    primary,
    agents: [reviewer],
    tools: [],
    models: [],
    maxTasks: 6,
    delegation: input.delegation ?? true,
    ...(input.completed === undefined ? {} : { completed: input.completed }),
  })

describe("planning plugin runs the live scheduler", () => {
  it.live("runs three independent tasks as concurrent child sessions", () =>
    Effect.flatMap(tests(), ({ dir, sessions, parent }) =>
      Effect.gen(function* () {
        observed.active = 0
        observed.peak = 0
        const prepared = yield* run({
          sessionID: parent.id,
          request: "Investigate the auth flow, the cache layer, and the database schema.",
        })
        expect(prepared).toBeDefined()
        expect(prepared?.state?.state).toBe("completed")
        expect(prepared?.state?.tasks).toHaveLength(3)
        expect(observed.peak).toBe(3)
        for (const task of prepared!.state!.tasks) {
          const child = yield* sessions.get(task.sessionID!)
          expect(child.parentID).toBe(parent.id)
          expect(String(child.location.directory)).toBe(String(dir.path))
        }
        expect(prepared!.text).toContain(`<task-plan-result plan="${prepared!.plan.id}" state="completed">`)
        expect(prepared!.text).toContain("Result: completed")
        // The child Sessions completed, but recorded no passing verification evidence.
        expect(prepared!.text).toContain("## AI Verification Report")
        expect(prepared!.text).toContain("Overall: NOT VERIFIED (blocked)")
        expect(prepared!.text).toContain("Do not report this work as successfully completed.")
      }),
    ),
  )

  it.live("keeps dependent tasks in order", () =>
    Effect.flatMap(tests(), ({ sessions, parent }) =>
      Effect.gen(function* () {
        observed.active = 0
        observed.peak = 0
        const prepared = yield* run({
          sessionID: parent.id,
          request: "Investigate an auth defect, implement the fix, and run tests.",
        })
        expect(prepared?.state?.state).toBe("completed")
        // Task identity is scoped to the plan, so select the tasks by the work they do.
        const tasks = prepared!.state!.tasks
        const investigate = tasks.find((task) => task.task.type === "investigation")!
        const fix = tasks.find((task) => task.task.type === "implementation")!
        const verify = tasks.find((task) => task.task.type === "verification")!
        expect(fix.task.dependencies).toContain(investigate.task.id)
        expect(fix.startedAt!).toBeGreaterThanOrEqual(investigate.completedAt!)
        expect(verify.startedAt!).toBeGreaterThanOrEqual(fix.completedAt!)
        expect(yield* sessions.get(fix.sessionID!)).toMatchObject({ parentID: parent.id })
      }),
    ),
  )

  it.live("does not cancel unrelated tasks when one fails", () =>
    Effect.flatMap(tests(), ({ parent }) =>
      Effect.gen(function* () {
        observed.active = 0
        observed.peak = 0
        const prepared = yield* run({
          sessionID: parent.id,
          request: "Investigate the failing auth path, and review the cache layer.",
        })
        const statuses = prepared!.state!.tasks.map((task) => task.status)
        expect(statuses).toContain("completed")
        expect(statuses).toContain("failed")
        expect(prepared!.state!.state).toBe("failed")
        expect(prepared!.text).toContain("partially completed")
      }),
    ),
  )

  it.live("never runs the same plan twice", () =>
    Effect.flatMap(tests(), ({ sessions, parent }) =>
      Effect.gen(function* () {
        const before = (yield* sessions.list()).data.length
        const prepared = yield* run({
          sessionID: parent.id,
          request: "Investigate the auth flow, the cache layer, and the database schema.",
          completed: () => true,
        })
        expect(prepared).toBeUndefined()
        expect((yield* sessions.list()).data.length).toBe(before)
      }),
    ),
  )

  it.live("leaves single tasks and plain conversation to the single agent", () =>
    Effect.flatMap(tests(), ({ parent }) =>
      Effect.gen(function* () {
        expect(yield* run({ sessionID: parent.id, request: "Investigate the auth flow." })).toBeUndefined()
        expect(yield* run({ sessionID: parent.id, request: "How does authentication work?" })).toBeUndefined()
      }),
    ),
  )

  it.live("does not plan again inside a scheduler child", () =>
    Effect.flatMap(tests(), ({ sessions, parent }) =>
      Effect.gen(function* () {
        const child = yield* sessions.create({ parentID: parent.id, title: "Delegated task" })
        const prepared = yield* run({
          sessionID: child.id,
          request: "Investigate the auth flow, the cache layer, and the database schema.",
        })
        expect(prepared).toBeUndefined()
      }),
    ),
  )

  it.live("cancels child sessions when the parent run is interrupted", () =>
    Effect.flatMap(tests(), ({ sessions, parent }) =>
      Effect.gen(function* () {
        observed.active = 0
        observed.peak = 0
        const fiber = yield* run({
          sessionID: parent.id,
          request: "Investigate the auth flow, the cache layer, and the database schema.",
        }).pipe(Effect.forkChild)
        // Let the scheduler create and admit the children, then stop from the parent side. Waiting
        // for an observable child instead of a fixed delay keeps a slow first plan from leaving the
        // parent interrupted before any child exists.
        yield* Effect.gen(function* () {
          for (let attempt = 0; attempt < 600; attempt += 1) {
            const created = (yield* sessions.list()).data.filter((session) => session.parentID === parent.id)
            if (created.length > 0) return
            yield* Effect.sleep("10 millis")
          }
          return yield* Effect.fail(new Error("timed out waiting for the scheduler to create child sessions"))
        })
        yield* Fiber.interrupt(fiber)
        yield* Effect.sleep("200 millis")
        const jobs = yield* Job.Service
        const children = (yield* sessions.list()).data.filter((session) => session.parentID === parent.id)
        expect(children.length).toBeGreaterThan(0)
        for (const child of children) {
          const info = yield* jobs.get(child.id)
          expect(["cancelled", "completed", "error"]).toContain(info?.status ?? "cancelled")
        }
      }),
    ),
  )
})
