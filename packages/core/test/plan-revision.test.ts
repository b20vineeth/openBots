import { describe, expect, test } from "bun:test"
import { Deferred, Effect } from "effect"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { Session } from "@openbots/core/session"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskPlanRevision } from "@openbots/schema/task-plan-revision"
import { testEffect } from "./lib/effect"

const it = testEffect(WorkspaceGate.layer)

const parent = Session.ID.make("ses_plan_revision")
const workspace = "/work/revision"
const id = (value: string) => TaskPlan.TaskID.make(value)

const task = (value: string, overrides: Partial<TaskPlan.Task> = {}): TaskPlan.Task => ({
  id: id(value),
  description: `Task ${value}`,
  objective: `Complete ${value}`,
  type: "other",
  agent: Agent.ID.make("build"),
  capabilities: ["read"],
  dependencies: [],
  expectedOutput: "A result",
  status: "pending",
  access: "read",
  ...overrides,
})

const plan = (tasks: readonly TaskPlan.Task[]): TaskPlan.Plan => ({
  id: TaskPlan.ID.make("plan_revision"),
  request: "Revise the plan",
  tasks,
})

/** One Deferred per attempt, so a revision cannot silently start an extra run. */
const fixture = (tasks: readonly TaskPlan.Task[]) =>
  Effect.gen(function* () {
    const value = plan(tasks)
    const attempts = new Map(tasks.map((task) => [task.id, [Deferred.makeUnsafe<TaskScheduler.Outcome>()]]))
    const starts = new Map(tasks.map((task) => [task.id, [Deferred.makeUnsafe<void>()]]))
    const counts = new Map<TaskPlan.TaskID, number>()

    const spawn = (input: TaskScheduler.SpawnInput) =>
      Effect.gen(function* () {
        const index = counts.get(input.task.id) ?? 0
        counts.set(input.task.id, index + 1)
        const waiting = attempts.get(input.task.id)?.[index] ?? Deferred.makeUnsafe<TaskScheduler.Outcome>()
        const started = starts.get(input.task.id)?.[index] ?? Deferred.makeUnsafe<void>()
        attempts.set(input.task.id, [...(attempts.get(input.task.id) ?? []).slice(0, index), waiting])
        starts.set(input.task.id, [...(starts.get(input.task.id) ?? []).slice(0, index), started])
        Deferred.doneUnsafe(started, Effect.void)
        return {
          sessionID: Session.ID.make(`ses_${input.task.id}_${index + 1}`),
          outcome: Deferred.await(waiting),
          cancel: Effect.void,
        } satisfies TaskScheduler.Spawned
      }).pipe(Effect.uninterruptible)

    const started = (task: string, attempt = 1) =>
      Effect.gen(function* () {
        for (let spin = 0; spin < 2_000; spin++) {
          const handle = starts.get(id(task))?.[attempt - 1]
          if (handle !== undefined && (yield* Deferred.isDone(handle))) return
          yield* Effect.yieldNow
        }
        return yield* Effect.die(new Error(`attempt ${attempt} of ${task} never started`))
      })

    const finish = (task: string, outcome: TaskScheduler.Outcome, attempt = 1) =>
      Effect.suspend(() => Deferred.succeed(attempts.get(id(task))![attempt - 1]!, outcome))

    const attemptCount = (task: string) => Effect.sync(() => counts.get(id(task)) ?? 0)

    return { plan: value, spawn, started, finish, attemptCount }
  })

const statuses = (run: TaskScheduler.Run) =>
  Effect.map(run.snapshot, (state) => state.tasks.map((task) => [task.task.id, task.status] as const))

describe("plan revision operations", () => {
  test("adds, edits, removes, re-prioritises and re-wires tasks without touching order identity", () => {
    const before = [task("a"), task("b", { dependencies: [id("a")] })]
    const after = TaskPlanRevision.apply(before, [
      { type: "add", task: task("c") },
      { type: "update", taskID: id("a"), description: "Renamed", objective: "Do the thing." },
      { type: "priority", taskID: id("b"), priority: 2 },
      { type: "dependencies", taskID: id("b"), dependencies: [] },
      { type: "remove", taskID: id("a") },
    ])

    expect(after.map((entry) => entry.id)).toEqual([id("b"), id("c")])
    expect(after[0]?.priority).toBe(2)
    expect(after[0]?.dependencies).toEqual([])
  })

  test("reorder only moves the tasks it names", () => {
    const before = [task("a", { status: "completed" }), task("b"), task("c")]
    const after = TaskPlanRevision.apply(before, [{ type: "reorder", order: [id("c"), id("b")] }])

    expect(after.map((entry) => entry.id)).toEqual([id("c"), id("b"), id("a")])
  })

  test("a cyclic dependency is rejected by the shared validator", () => {
    const after = TaskPlanRevision.apply([task("a"), task("b")], [
      { type: "dependencies", taskID: id("a"), dependencies: [id("b")] },
      { type: "dependencies", taskID: id("b"), dependencies: [id("a")] },
    ])

    const issues = TaskPlan.validate(plan(after))
    expect(issues.map((issue) => issue.code)).toContain("cyclic-dependency")
  })
})

describe("scheduler revisions", () => {
  it.effect("adds a task to a live plan and starts it after its dependency", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([task("a")])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")

      const revised = yield* run.revise([{ type: "add", task: task("b", { dependencies: [id("a")] }) }])
      expect(revised.changed).toBe(true)
      expect((yield* statuses(run)).map((entry) => entry[0])).toEqual([id("a"), id("b")])

      yield* tasks.finish("a", { state: "completed", output: "Done." })
      yield* tasks.started("b")
      yield* tasks.finish("b", { state: "completed", output: "Also done." })
      expect((yield* run.awaitAll()).state).toBe("completed")
    }),
  )

  it.effect("refuses to rewrite a running task's instructions", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([task("a")])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")

      const rejected = yield* run
        .revise([{ type: "update", taskID: id("a"), objective: "Something else entirely." }])
        .pipe(Effect.flip)
      expect(rejected._tag).toBe("TaskScheduler.RevisionRejected")
      expect(rejected.tasks).toEqual([id("a")])
      expect(rejected.message).toContain("Pause or cancel")
      // The running attempt keeps the instructions it started with.
      expect((yield* run.snapshot).tasks[0]?.task.objective).toBe("Complete a")
    }),
  )

  it.effect("refuses to remove a task another task still depends on", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([task("a"), task("b", { dependencies: [id("a")] })])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")

      const rejected = yield* run.revise([{ type: "remove", taskID: id("a") }]).pipe(Effect.flip)
      expect(rejected._tag).toBe("TaskScheduler.RevisionRejected")
      expect(rejected.message).toContain("still required by")
      expect((yield* statuses(run)).length).toBe(2)

      yield* tasks.finish("a", { state: "completed", output: "Done." })
      yield* tasks.started("b")
      yield* tasks.finish("b", { state: "completed", output: "Done." })
      yield* run.awaitAll()
    }),
  )

  it.effect("refuses to edit a finished task and keeps its record", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([task("a")])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")
      yield* tasks.finish("a", { state: "completed", output: "Done." })
      yield* run.awaitAll()

      const rejected = yield* run
        .revise([{ type: "update", taskID: id("a"), description: "Rewritten history" }])
        .pipe(Effect.flip)
      expect(rejected._tag).toBe("TaskScheduler.RevisionRejected")
      expect((yield* run.snapshot).tasks[0]?.task.description).toBe("Task a")
    }),
  )

  it.effect("skips a pending task through a revision without pretending it succeeded", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([task("a"), task("b", { dependencies: [id("a")] })])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")
      yield* run.revise([{ type: "skip", taskID: id("b") }])

      expect(yield* statuses(run)).toEqual([
        [id("a"), "running"],
        [id("b"), "skipped"],
      ])
      expect(yield* tasks.attemptCount("b")).toBe(0)

      yield* tasks.finish("a", { state: "completed", output: "Done." })
      const result = yield* run.awaitAll()
      expect(result.state).toBe("failed")
    }),
  )

  it.effect("rejects a duplicate task ID instead of replacing the existing task", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([task("a")])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")

      const rejected = yield* run
        .revise([{ type: "add", task: task("a", { description: "Impostor" }) }])
        .pipe(Effect.flip)
      expect(rejected._tag).toBe("TaskScheduler.RevisionRejected")
      expect(rejected.issues?.some((issue) => issue.code === "duplicate-task")).toBe(true)

      yield* tasks.finish("a", { state: "completed", output: "Done." })
      yield* run.awaitAll()
    }),
  )
})
