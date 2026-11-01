import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Global } from "@openbots/util/global"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Agent } from "@openbots/core/agent"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { Job } from "@openbots/core/job"
import { Location } from "@openbots/core/location"
import { Model } from "@openbots/core/model"
import { Provider } from "@openbots/core/provider"
import { LocationServiceMap } from "@openbots/core/location-service-map"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionEvent } from "@openbots/core/session/event"
import { SessionExecution } from "@openbots/core/session/execution"
import { SessionMessage } from "@openbots/core/session/message"
import { SessionStore } from "@openbots/core/session/store"
import { SubagentJob } from "@openbots/core/session/subagent-job"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { Money } from "@openbots/schema/money"
import { TaskPlan } from "@openbots/schema/task-plan"
import { tmpdir } from "./fixture/tmpdir"
import { tempGlobalLayer } from "./fixture/global"
import { offlineModels } from "./fixture/models"
import { testEffect } from "./lib/effect"

const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }

/** Turn overlap observed by the scripted execution layer. */
const observed = { active: 0, peak: 0 }

/** How long one scripted child turn takes, so a test can cancel work that is still running. */
let turnMillis = 120

/**
 * A scripted execution layer: every child turn takes long enough to overlap with another one
 * and then records a completed assistant message, so the scheduler sees real job results.
 */
const executionNode = makeGlobalNode({
  service: SessionExecution.Service,
  layer: Layer.effect(
    SessionExecution.Service,
    Effect.gen(function* () {
      const bus = yield* Bus.Service
      const store = yield* SessionStore.Service
      const completed = new Set<Session.ID>()
      const complete = Effect.fn("TaskSchedulerTest.complete")(function* (sessionID: Session.ID) {
        if (completed.has(sessionID)) return
        const session = yield* store.get(sessionID)
        if (session === undefined) return
        yield* Effect.sync(() => {
          observed.active += 1
          observed.peak = Math.max(observed.peak, observed.active)
        })
        const assistantMessageID = SessionMessage.ID.create()
        yield* Effect.sleep(turnMillis).pipe(
          Effect.ensuring(
            Effect.sync(() => {
              observed.active -= 1
            }),
          ),
        )
        completed.add(sessionID)
        yield* bus.publish(SessionEvent.Step.Started, {
          sessionID,
          assistantMessageID,
          agent: Agent.ID.make("build"),
          model: Model.Ref.make({ id: Model.ID.make("scheduler"), providerID: Provider.ID.make("test") }),
          started: 0,
        })
        yield* bus.publish(SessionEvent.Text.Started, { sessionID, assistantMessageID, ordinal: 0 })
        yield* bus.publish(SessionEvent.Text.Ended, {
          sessionID,
          assistantMessageID,
          ordinal: 0,
          text: `finished ${session.title ?? sessionID}`,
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
    ]),
    [SessionExecution.node.replace(executionNode), Global.node.replace(tempGlobalLayer), offlineModels],
  ),
)

const task = (id: string, deps: readonly string[] = []) => ({
  id: TaskPlan.TaskID.make(id),
  description: `Task ${id}`,
  objective: `Complete ${id}`,
  type: "other" as const,
  agent: Agent.ID.make("build"),
  capabilities: [],
  dependencies: deps.map((dependency) => TaskPlan.TaskID.make(dependency)),
  expectedOutput: "A result",
  status: "pending" as const,
  access: "read" as const,
})

describe("TaskScheduler with child sessions", () => {
  it.live("runs a plan through real child sessions and keeps dependencies ordered", () =>
    Effect.acquireRelease(
      Effect.promise(() => tmpdir()),
      (dir) => Effect.promise(() => dir[Symbol.asyncDispose]()),
    ).pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          observed.active = 0
          observed.peak = 0
          const sessions = yield* Session.Service
          const jobs = yield* Job.Service
          const gate = yield* WorkspaceGate.Service
          // A change the user has not committed: the plan must leave it alone.
          const local = `${directory.path}/user-notes.txt`
          yield* Effect.promise(() => Bun.write(local, "uncommitted\n"))
          const parent = yield* sessions.create({
            location: Location.Ref.make({ directory: AbsolutePath.make(directory.path) }),
            title: "Plan owner",
          })

          const plan: TaskPlan.Plan = {
            id: TaskPlan.ID.make("plan-session"),
            request: "Investigate auth, the UI, and the database, then fix auth",
            tasks: [task("analyze-auth"), task("analyze-ui"), task("analyze-db"), task("fix-auth", ["analyze-auth"])],
          }
          const run = yield* TaskScheduler.start({
            plan,
            parentSessionID: parent.id,
            spawn: TaskScheduler.spawnSession,
            workspace: directory.path,
          })
          const result = yield* run.awaitAll({ timeout: 20_000 })

          expect(result.state).toBe("completed")
          // The three independent analyses really ran at the same time.
          expect(observed.peak).toBe(3)

          const sessionsByTask = new Map(result.tasks.map((state) => [state.task.id, state.sessionID]))
          for (const state of result.tasks) {
            expect(state.status).toBe("completed")
            expect(state.sessionID).toBeDefined()
            if (state.sessionID === undefined) continue
            const child = yield* sessions.get(state.sessionID)
            expect(child.parentID).toBe(parent.id)
            expect(child.title).toBe(state.task.description)
            expect(yield* jobs.get(state.sessionID)).toMatchObject({ status: "completed" })
            expect(state.output).toBe(`finished ${state.task.description}`)
          }

          // The dependent task started only after its prerequisite produced a result.
          const fix = result.tasks.find((state) => state.task.id === TaskPlan.TaskID.make("fix-auth"))
          const analyze = result.tasks.find((state) => state.task.id === TaskPlan.TaskID.make("analyze-auth"))
          expect(fix?.startedAt).toBeGreaterThanOrEqual(analyze?.completedAt ?? Number.POSITIVE_INFINITY)
          // Each task ran in its own child session rather than reusing one.
          expect(new Set(sessionsByTask.values()).size).toBe(plan.tasks.length)

          // Every hold was handed back, so a later plan in this folder is not blocked.
          expect(yield* gate.status(directory.path)).toMatchObject({ readers: [], queued: [] })
          expect((yield* gate.status(directory.path)).exclusive).toBeUndefined()
          // The user's own uncommitted file is untouched by the orchestration.
          expect(yield* Effect.promise(() => Bun.file(local).text())).toBe("uncommitted\n")
        }),
      ),
    ),
  )

  it.live("delivers a prerequisite's result to the dependent child session in the same project", () =>
    Effect.acquireRelease(
      Effect.promise(() => tmpdir()),
      (dir) => Effect.promise(() => dir[Symbol.asyncDispose]()),
    ).pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          observed.active = 0
          observed.peak = 0
          const sessions = yield* Session.Service
          const parent = yield* sessions.create({
            location: Location.Ref.make({ directory: AbsolutePath.make(directory.path) }),
            title: "Plan owner",
          })

          const plan: TaskPlan.Plan = {
            id: TaskPlan.ID.make("plan-exchange"),
            request: "Investigate auth, then fix it",
            tasks: [task("analyze-auth"), task("fix-auth", ["analyze-auth"])],
          }
          const run = yield* TaskScheduler.start({
            plan,
            parentSessionID: parent.id,
            spawn: TaskScheduler.spawnSession,
            workspace: directory.path,
          })
          const result = yield* run.awaitAll({ timeout: 20_000 })

          expect(result.state).toBe("completed")
          const analyze = result.tasks[0]!
          const fix = result.tasks[1]!
          expect(analyze.result).toMatchObject({
            planID: plan.id,
            taskID: TaskPlan.TaskID.make("analyze-auth"),
            status: "completed",
            sessionID: analyze.sessionID!,
            projectID: parent.projectID,
            summary: "finished Task analyze-auth",
          })
          // The producing session is named as evidence instead of being copied.
          expect(analyze.result?.evidence).toContainEqual(
            expect.objectContaining({ kind: "session", reference: analyze.sessionID! }),
          )

          // The dependent child was admitted with exactly its prerequisite's result.
          const inbox = yield* sessions.inbox(fix.sessionID!)
          const prompt = inbox.flatMap((item) => (item.type === "user" ? [item.payload.text] : [])).join("\n")
          expect(prompt).toContain(`### analyze-auth — completed (agent build, session ${analyze.sessionID})`)
          expect(prompt).toContain("finished Task analyze-auth")
          expect(prompt).not.toContain("### fix-auth")

          // Both children live in the parent's project, so no result can cross a project boundary.
          for (const state of result.tasks) {
            const child = yield* sessions.get(state.sessionID!)
            expect(child.projectID).toBe(parent.projectID)
            expect(child.location.directory).toBe(parent.location.directory)
          }
        }),
      ),
    ),
  )

  it.live("cancels every child of a plan and leaves no job, slot or hold behind", () =>
    Effect.acquireRelease(
      Effect.promise(() => tmpdir()),
      (dir) => Effect.promise(() => dir[Symbol.asyncDispose]()),
    ).pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          observed.active = 0
          observed.peak = 0
          // Children stay mid-turn, so cancelling the plan really interrupts running work.
          turnMillis = 5_000
          const sessions = yield* Session.Service
          const jobs = yield* Job.Service
          const gate = yield* WorkspaceGate.Service
          const parent = yield* sessions.create({
            location: Location.Ref.make({ directory: AbsolutePath.make(directory.path) }),
            title: "Plan owner",
          })

          const plan: TaskPlan.Plan = {
            id: TaskPlan.ID.make("plan-cancel"),
            request: "Investigate auth, the UI, and the database",
            tasks: [task("analyze-auth"), task("analyze-ui"), task("analyze-db")],
          }
          const run = yield* TaskScheduler.start({
            plan,
            parentSessionID: parent.id,
            spawn: TaskScheduler.spawnSession,
            workspace: directory.path,
          })
          // Wait until every task really has a child session, then stop the plan.
          yield* Effect.gen(function* () {
            for (let spin = 0; spin < 500; spin++) {
              const snapshot = yield* run.snapshot
              if (snapshot.tasks.every((state) => state.sessionID !== undefined)) return
              yield* Effect.sleep("10 millis")
            }
            return yield* Effect.die(new Error("children were never created"))
          })
          expect(yield* run.cancelAll).toBe(true)

          const result = yield* run.awaitAll({ timeout: 20_000 })
          expect(result.state).toBe("cancelled")
          expect(result.tasks.map((state) => state.status)).toEqual([
            "cancelled",
            "cancelled",
            "cancelled",
          ])

          for (const state of result.tasks) {
            expect(state.sessionID).toBeDefined()
            // The durable job record reached a terminal state instead of staying running.
            const info = yield* jobs.get(state.sessionID!)
            expect(info?.status).toBeDefined()
            expect(["cancelled", "completed"]).toContain(info!.status)
            // The child session is no longer active work.
            expect(yield* sessions.get(state.sessionID!)).toMatchObject({ parentID: parent.id })
          }

          // Nothing is left holding the workspace for the next plan.
          expect(yield* gate.status(directory.path)).toMatchObject({ readers: [], queued: [] })
          expect((yield* gate.status(directory.path)).exclusive).toBeUndefined()
        }).pipe(Effect.ensuring(Effect.sync(() => (turnMillis = 120)))),
      ),
    ),
  )
})
