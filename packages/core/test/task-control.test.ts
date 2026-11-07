import { describe, expect } from "bun:test"
import { Deferred, Effect, Ref } from "effect"
import { Session } from "@openbots/core/session"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import { testEffect } from "./lib/effect"

const it = testEffect(WorkspaceGate.layer)

const parent = Session.ID.make("ses_task_control")
const workspace = "/work/control"
const id = (value: string) => TaskPlan.TaskID.make(value)

type Spec = { readonly id: string; readonly deps?: readonly string[] }

const planOf = (specs: readonly Spec[]): TaskPlan.Plan => ({
  id: TaskPlan.ID.make("plan-control"),
  request: "Drive a plan through every control",
  tasks: specs.map((spec) => ({
    id: id(spec.id),
    description: `Task ${spec.id}`,
    objective: `Complete ${spec.id}`,
    type: "other" as const,
    agent: Agent.ID.make("build"),
    capabilities: ["read"],
    dependencies: (spec.deps ?? []).map(id),
    expectedOutput: "A result",
    status: "pending" as const,
    access: "read" as const,
  })),
})

/** Each attempt is its own Deferred, so a retry is observed as a distinct spawn. */
const fixture = (specs: readonly Spec[]) =>
  Effect.gen(function* () {
    const plan = planOf(specs)
    const attempts = new Map(plan.tasks.map((task) => [task.id, [Deferred.makeUnsafe<TaskScheduler.Outcome>()]]))
    const starts = new Map(plan.tasks.map((task) => [task.id, [Deferred.makeUnsafe<void>()]]))
    const counts = new Map<TaskPlan.TaskID, number>()
    const cancelled = yield* Ref.make<readonly string[]>([])
    const corrections = yield* Ref.make<readonly (string | undefined)[]>([])

    const spawn = (input: TaskScheduler.SpawnInput) =>
      Effect.gen(function* () {
        const index = counts.get(input.task.id) ?? 0
        counts.set(input.task.id, index + 1)
        const waiting = attempts.get(input.task.id)![index] ?? Deferred.makeUnsafe<TaskScheduler.Outcome>()
        const started = starts.get(input.task.id)![index] ?? Deferred.makeUnsafe<void>()
        attempts.get(input.task.id)![index] = waiting
        starts.get(input.task.id)![index] = started
        yield* Ref.update(corrections, (current) => [...current, input.correction])
        Deferred.doneUnsafe(started, Effect.void)
        return {
          sessionID: Session.ID.make(`ses_${input.task.id}_${index + 1}`),
          outcome: Deferred.await(waiting),
          cancel: Ref.update(cancelled, (current) => [...current, String(input.task.id)]),
        } satisfies TaskScheduler.Spawned
      }).pipe(Effect.uninterruptible)

    const finish = (task: string, outcome: TaskScheduler.Outcome, attempt = 1) =>
      Effect.suspend(() => Deferred.succeed(attempts.get(id(task))![attempt - 1]!, outcome))

    const started = (task: string, attempt = 1) =>
      Effect.gen(function* () {
        for (let spin = 0; spin < 2_000; spin++) {
          const value = starts.get(id(task))?.[attempt - 1]
          if (value !== undefined && (yield* Deferred.isDone(value))) return
          yield* Effect.yieldNow
        }
        return yield* Effect.die(new Error(`attempt ${attempt} of ${task} never started`))
      })

    const attemptCount = (task: string) => Effect.sync(() => counts.get(id(task)) ?? 0)

    return {
      plan,
      spawn,
      finish,
      started,
      attemptCount,
      cancelled: Ref.get(cancelled),
      corrections: Ref.get(corrections),
    }
  })

const statuses = (run: TaskScheduler.Run) =>
  Effect.map(run.snapshot, (state) => state.tasks.map((task) => [task.task.id, task.status] as const))

describe("TaskScheduler controls", () => {
  it.effect("pauses a running task only after it stopped, then resumes a new attempt", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")

      const paused = yield* run.control({ planID: tasks.plan.id, task: id("a"), action: "pause", actor: "user" })
      expect(paused).toMatchObject({ changed: true, status: "paused" })
      expect(yield* statuses(run)).toEqual([[id("a"), "paused"]])
      // The runner was actually stopped before the paused state was recorded.
      expect(yield* tasks.cancelled).toEqual(["a"])

      const resumed = yield* run.control({ planID: tasks.plan.id, task: id("a"), action: "resume", actor: "user" })
      expect(resumed).toMatchObject({ changed: true, status: "ready" })
      yield* tasks.started("a", 2)
      expect(yield* tasks.attemptCount("a")).toBe(2)

      yield* tasks.finish("a", { state: "completed", output: "Done." }, 2)
      const result = yield* run.awaitAll()
      expect(result.state).toBe("completed")
      expect(result.tasks[0]?.status).toBe("completed")
      expect(result.tasks[0]?.attempts).toBe(2)
    }),
  )

  it.effect("cancels a running task, skips its dependent and refuses a repeat", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }, { id: "after", deps: ["a"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")

      const cancelled = yield* run.control({ planID: tasks.plan.id, task: id("a"), action: "cancel", actor: "user" })
      expect(cancelled).toMatchObject({ changed: true, status: "cancelled" })
      expect(yield* tasks.cancelled).toEqual(["a"])

      const again = yield* run
        .control({ planID: tasks.plan.id, task: id("a"), action: "cancel", actor: "user" })
        .pipe(Effect.flip)
      expect(again._tag).toBe("TaskScheduler.ControlRejected")

      // A cancelled dependency is never treated as a success.
      const result = yield* run.awaitAll()
      expect(result.tasks.map((task) => [task.task.id, task.status])).toEqual([
        [id("a"), "cancelled"],
        [id("after"), "skipped"],
      ])
      expect(yield* tasks.attemptCount("after")).toBe(0)
    }),
  )

  it.effect("carries an approved correction only into the retry that requested it", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }, { id: "after", deps: ["a"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")
      yield* tasks.finish("a", { state: "failed", error: "boom" })
      yield* run.awaitTask(id("a"))

      yield* run.control({
        planID: tasks.plan.id,
        task: id("a"),
        action: "retry",
        actor: "user",
        correction: "Correct the failing branch in src/server.ts.",
      })
      yield* tasks.started("a", 2)
      expect(yield* tasks.corrections).toEqual([undefined, "Correct the failing branch in src/server.ts."])

      yield* tasks.finish("a", { state: "completed", output: "Fixed." }, 2)
      yield* tasks.started("after")
      yield* tasks.finish("after", { state: "completed", output: "Followed." })
      expect((yield* run.awaitAll()).state).toBe("completed")
    }),
  )

  it.effect("retries a failed task as a new attempt and re-evaluates its dependent", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }, { id: "after", deps: ["a"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")
      yield* tasks.finish("a", { state: "failed", error: "boom" })
      const failed = yield* run.awaitTask(id("a"))
      expect(failed.status).toBe("failed")
      expect(failed.error).toBe("boom")

      const retried = yield* run.control({ planID: tasks.plan.id, task: id("a"), action: "retry", actor: "user" })
      expect(retried).toMatchObject({ changed: true, status: "ready" })
      yield* tasks.started("a", 2)
      yield* tasks.finish("a", { state: "completed", output: "Fixed." }, 2)

      // The retry lifted the skip the failure caused, so the dependent runs again.
      yield* tasks.started("after")
      yield* tasks.finish("after", { state: "completed", output: "Followed." }, 1)
      const result = yield* run.awaitAll()
      expect(result.state).toBe("completed")
      expect(yield* tasks.attemptCount("a")).toBe(2)
      // Historical attempts are counted, not replaced.
      expect(result.tasks[0]?.attempts).toBe(2)
    }),
  )

  it.effect("pauses and resumes a whole plan, and keeps independent work moving after resume", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }, { id: "b" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* Effect.all([tasks.started("a"), tasks.started("b")])

      const paused = yield* run.control({ planID: tasks.plan.id, action: "pause", actor: "user" })
      expect(paused.changed).toBe(true)
      expect((yield* run.snapshot).paused).toBe(true)
      expect((yield* statuses(run)).map((entry) => entry[1])).toEqual(["paused", "paused"])

      const resumed = yield* run.control({ planID: tasks.plan.id, action: "resume", actor: "user" })
      expect(resumed.changed).toBe(true)
      yield* Effect.all([tasks.started("a", 2), tasks.started("b", 2)])
      expect((yield* run.snapshot).paused).toBe(false)

      yield* Effect.all([
        tasks.finish("a", { state: "completed", output: "A." }, 2),
        tasks.finish("b", { state: "completed", output: "B." }, 2),
      ])
      expect((yield* run.awaitAll()).state).toBe("completed")
    }),
  )

  it.effect("rejects a control the current status does not allow", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")

      const rejected = yield* run
        .control({ planID: tasks.plan.id, task: id("a"), action: "resume", actor: "user" })
        .pipe(Effect.flip)
      expect(rejected._tag).toBe("TaskScheduler.ControlRejected")
      // Nothing moved.
      expect(yield* statuses(run)).toEqual([[id("a"), "running"]])

      const unknown = yield* run
        .control({ planID: tasks.plan.id, task: id("missing"), action: "cancel", actor: "user" })
        .pipe(Effect.flip)
      expect(unknown._tag).toBe("TaskScheduler.UnknownTask")
    }),
  )
})
