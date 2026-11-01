import { describe, expect } from "bun:test"
import { Concurrency } from "@openbots/core/concurrency"
import { Project } from "@openbots/core/project"
import { Session } from "@openbots/core/session"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { TaskPlan } from "@openbots/schema/task-plan"
import { Agent } from "@openbots/schema/agent"
import { Deferred, Effect, Exit, Layer, Ref, Scope } from "effect"
import { testEffect } from "./lib/effect"

const it = testEffect(Layer.mergeAll(Concurrency.layer, WorkspaceGate.layer))

const parent = Session.ID.make("ses_task_scheduler")
const project = "prj_task_scheduler"
const workspace = "/work/scheduler"

type Spec = { readonly id: string; readonly deps?: readonly string[]; readonly agent?: string }

function planOf(tasks: readonly Spec[]): TaskPlan.Plan {
  return {
    id: TaskPlan.ID.make("plan-scheduler"),
    request: "Work on several things",
    tasks: tasks.map((task) => ({
      id: TaskPlan.TaskID.make(task.id),
      description: `Task ${task.id}`,
      objective: `Complete ${task.id}`,
      type: "other" as const,
      agent: Agent.ID.make(task.agent ?? "build"),
      capabilities: [],
      dependencies: (task.deps ?? []).map((dependency) => TaskPlan.TaskID.make(dependency)),
      expectedOutput: "A result",
      status: "pending" as const,
      access: "read" as const,
    })),
  }
}

const id = (value: string) => TaskPlan.TaskID.make(value)

const startedEvent = (task: string) => `start:${task}`
const settledEvent = (task: string, state: string) => `settle:${task}:${state}`

/** Yields until a scheduler invariant holds, failing the test instead of hanging on a bug. */
const waitUntil = (check: Effect.Effect<boolean>) =>
  Effect.gen(function* () {
    for (let attempt = 0; attempt < 1_000; attempt++) {
      if (yield* check) return
      yield* Effect.yieldNow
    }
    return yield* Effect.die(new Error("scheduler did not reach the expected state"))
  })

/**
 * A controllable runner: every task holds until the test settles it, so a test can observe
 * exactly which tasks are running and in what order without sleeping.
 */
const fixture = (plan: TaskPlan.Plan) =>
  Effect.gen(function* () {
    const outcomes = new Map(plan.tasks.map((task) => [task.id, Deferred.makeUnsafe<TaskScheduler.Outcome>()]))
    const starts = new Map(plan.tasks.map((task) => [task.id, Deferred.makeUnsafe<void>()]))
    const events = yield* Ref.make<readonly string[]>([])
    const running = yield* Ref.make(0)
    const peak = yield* Ref.make(0)
    const cancelled = yield* Ref.make<readonly string[]>([])

    // A runner owns its own setup: once it announces a start, the cancel handler exists.
    const spawn = (input: TaskScheduler.SpawnInput) =>
      Effect.gen(function* () {
        yield* Ref.update(events, (current) => [...current, startedEvent(input.task.id)])
        const active = yield* Ref.updateAndGet(running, (value) => value + 1)
        yield* Ref.update(peak, (value) => Math.max(value, active))
        Deferred.doneUnsafe(starts.get(input.task.id)!, Effect.void)
        return {
          outcome: Deferred.await(outcomes.get(input.task.id)!).pipe(
            Effect.tap((outcome) =>
              Ref.update(events, (current) => [...current, settledEvent(input.task.id, outcome.state)]),
            ),
            Effect.ensuring(Ref.update(running, (value) => value - 1)),
          ),
          cancel: Ref.update(cancelled, (current) => [...current, input.task.id]).pipe(Effect.asVoid),
        } satisfies TaskScheduler.Spawned
      }).pipe(Effect.uninterruptible)

    const finish = (task: string, outcome: TaskScheduler.Outcome) => Deferred.succeed(outcomes.get(id(task))!, outcome)

    const started = (task: string) => Deferred.await(starts.get(id(task))!)
    const never = (task: string) => Deferred.isDone(starts.get(id(task))!).pipe(Effect.map((done) => !done))
    const history = Ref.get(events)
    const cancelledTasks = Ref.get(cancelled)

    return { plan, spawn, finish, started, never, history, peak, cancelledTasks }
  })

describe("TaskScheduler", () => {
  it.effect("runs independent tasks concurrently and settles the plan once all of them finish", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(planOf([{ id: "task-a" }, { id: "task-b" }, { id: "task-c" }]))
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* Effect.all([tasks.started("task-a"), tasks.started("task-b"), tasks.started("task-c")])
      // All three were admitted before any of them finished: this is real overlap, not a queue.
      expect(yield* Ref.get(tasks.peak)).toBe(3)
      expect((yield* run.snapshot).state).toBe("pending")

      yield* tasks.finish("task-b", { state: "completed", output: "b" })
      yield* tasks.finish("task-a", { state: "completed", output: "a" })
      yield* tasks.finish("task-c", { state: "completed", output: "c" })

      const result = yield* run.awaitAll()
      expect(result.state).toBe("completed")
      expect(result.tasks.map((task) => [task.task.id, task.status])).toEqual([
        [id("task-a"), "completed"],
        [id("task-b"), "completed"],
        [id("task-c"), "completed"],
      ])
      // Results stay with the task that produced them, in plan order.
      expect(result.tasks.map((task) => task.output)).toEqual(["a", "b", "c"])
      expect(result.completedAt).toBeGreaterThanOrEqual(result.startedAt)
    }),
  )

  it.effect("starts a dependent task only after its prerequisite settles", () =>
    Effect.gen(function* () {
      // The brief's example: A, B, and C are independent; D needs A; E needs D.
      const tasks = yield* fixture(
        planOf([
          { id: "analyze-auth" },
          { id: "analyze-ui" },
          { id: "analyze-db" },
          { id: "fix-auth", deps: ["analyze-auth"] },
          { id: "test-auth", deps: ["fix-auth"] },
        ]),
      )
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* Effect.all([tasks.started("analyze-auth"), tasks.started("analyze-ui"), tasks.started("analyze-db")])
      expect(yield* Ref.get(tasks.peak)).toBe(3)
      expect(yield* tasks.never("fix-auth")).toBe(true)
      expect(yield* tasks.never("test-auth")).toBe(true)

      yield* tasks.finish("analyze-auth", { state: "completed" })
      yield* tasks.started("fix-auth")
      // E does not wait for the unrelated UI and database work.
      expect(yield* tasks.never("test-auth")).toBe(true)

      yield* tasks.finish("fix-auth", { state: "completed" })
      yield* tasks.started("test-auth")

      yield* tasks.finish("analyze-ui", { state: "completed" })
      yield* tasks.finish("analyze-db", { state: "completed" })
      yield* tasks.finish("test-auth", { state: "completed" })
      expect((yield* run.awaitAll()).state).toBe("completed")

      const history = yield* tasks.history
      expect(history.indexOf(startedEvent("fix-auth"))).toBeGreaterThan(
        history.indexOf(settledEvent("analyze-auth", "completed")),
      )
      expect(history.indexOf(startedEvent("test-auth"))).toBeGreaterThan(
        history.indexOf(settledEvent("fix-auth", "completed")),
      )
    }),
  )

  it.effect("waits for every prerequisite of a task with several dependencies", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(planOf([{ id: "a" }, { id: "b" }, { id: "join", deps: ["a", "b"] }]))
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* Effect.all([tasks.started("a"), tasks.started("b")])

      yield* tasks.finish("a", { state: "completed" })
      expect(yield* tasks.never("join")).toBe(true)
      yield* tasks.finish("b", { state: "completed" })
      yield* tasks.started("join")
      yield* tasks.finish("join", { state: "completed" })

      expect((yield* run.awaitAll()).state).toBe("completed")
      // Exactly one admission, even though two dependencies released it in quick succession.
      expect((yield* tasks.history).filter((event) => event === startedEvent("join"))).toHaveLength(1)
    }),
  )

  it.effect("skips work that depends on a failure and still finishes unrelated tasks", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(
        planOf([
          { id: "analyze" },
          { id: "fix", deps: ["analyze"] },
          { id: "docs", deps: ["fix"] },
          { id: "review", deps: ["analyze"] },
          { id: "unrelated" },
        ]),
      )
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* Effect.all([tasks.started("analyze"), tasks.started("unrelated")])

      yield* tasks.finish("analyze", { state: "failed", error: "provider refused the request" })

      const fix = yield* run.awaitTask(id("fix"))
      expect(fix.status).toBe("skipped")
      expect(fix.error).toContain("analyze")
      expect(yield* tasks.never("fix")).toBe(true)
      expect(yield* tasks.never("review")).toBe(true)

      // The failure cascades only through dependents: the unrelated task keeps running.
      yield* tasks.finish("unrelated", { state: "completed" })
      const result = yield* run.awaitAll()
      expect(result.state).toBe("failed")
      expect(result.tasks.map((task) => [task.task.id, task.status])).toEqual([
        [id("analyze"), "failed"],
        [id("fix"), "skipped"],
        [id("docs"), "skipped"],
        [id("review"), "skipped"],
        [id("unrelated"), "completed"],
      ])
      // Error evidence survives, so the caller can report why the plan stopped.
      expect(result.tasks[0]?.error).toBe("provider refused the request")
    }),
  )

  it.effect("keeps the cancelled status when the runner reports success afterwards", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(planOf([{ id: "a" }, { id: "after", deps: ["a"] }]))
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")

      expect(yield* run.cancel(id("a"))).toBe(true)
      expect((yield* run.snapshot).tasks[0]?.status).toBe("cancelled")
      // The runner still reports success afterwards; a settled task never changes again.
      yield* tasks.finish("a", { state: "completed", output: "late" })

      const after = yield* run.awaitTask(id("after"))
      expect(after.status).toBe("skipped")
      expect(yield* tasks.cancelledTasks).toEqual(["a"])

      const result = yield* run.awaitAll()
      expect(result.state).toBe("cancelled")
      expect(result.tasks[0]?.output).toBeUndefined()
      expect(result.tasks[0]?.error).toBe("Task cancelled.")
      // Cancelling a settled task reports that nothing changed.
      expect(yield* run.cancel(id("a"))).toBe(false)
    }),
  )

  it.effect("ignores a duplicated completion for the same task", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(planOf([{ id: "a" }, { id: "b", deps: ["a"] }]))
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("a")

      yield* tasks.finish("a", { state: "completed", output: "first" })
      yield* tasks.started("b")
      // A second report for an already settled task changes nothing and cannot re-release work.
      yield* tasks.finish("a", { state: "failed", error: "late" })
      yield* tasks.finish("b", { state: "completed" })

      const result = yield* run.awaitAll()
      expect(result.state).toBe("completed")
      expect(result.tasks[0]).toMatchObject({ status: "completed", output: "first" })
      expect((yield* tasks.history).filter((event) => event.startsWith("settle:a"))).toHaveLength(1)
      expect((yield* tasks.history).filter((event) => event === startedEvent("b"))).toHaveLength(1)
    }),
  )

  it.effect("cancels a task that is still waiting for its dependency", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(planOf([{ id: "a" }, { id: "b", deps: ["a"] }, { id: "c" }]))
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* Effect.all([tasks.started("a"), tasks.started("c")])

      expect(yield* run.cancel(id("b"))).toBe(true)
      yield* tasks.finish("a", { state: "completed" })
      expect(yield* tasks.never("b")).toBe(true)
      yield* tasks.finish("c", { state: "completed" })
      expect((yield* run.awaitAll()).state).toBe("cancelled")
    }),
  )

  it.effect("waits for one task, a set, a dependency group, and the whole plan", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(
        planOf([{ id: "a" }, { id: "b", deps: ["a"] }, { id: "c", deps: ["b"] }, { id: "other" }]),
      )
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* Effect.all([tasks.started("a"), tasks.started("other")])

      expect(yield* run.awaitTask(id("missing")).pipe(Effect.flip)).toBeInstanceOf(TaskScheduler.UnknownTask)

      // A barrier does not require the whole plan: the group is c's own dependency chain.
      yield* tasks.finish("a", { state: "completed" })
      yield* tasks.started("b")
      yield* tasks.finish("b", { state: "completed" })
      yield* tasks.started("c")
      yield* tasks.finish("c", { state: "completed" })

      const group = yield* run.awaitGroup(id("c"))
      expect(group.map((task) => [task.task.id, task.status])).toEqual([
        [id("a"), "completed"],
        [id("b"), "completed"],
        [id("c"), "completed"],
      ])

      const some = yield* run.awaitTasks([id("a"), id("b")])
      expect(some.map((task) => task.status)).toEqual(["completed", "completed"])
      expect((yield* run.snapshot).state).toBe("pending")

      yield* tasks.finish("other", { state: "completed" })
      expect((yield* run.awaitAll()).state).toBe("completed")
    }),
  )

  it.live("fails a wait that runs past its deadline instead of hanging", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(planOf([{ id: "slow" }, { id: "later", deps: ["slow"] }]))
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })
      yield* tasks.started("slow")

      const timeout = yield* run.awaitAll({ timeout: 10 }).pipe(Effect.flip)
      expect(timeout).toBeInstanceOf(TaskScheduler.WaitTimeout)
      if (timeout instanceof TaskScheduler.WaitTimeout) {
        expect(timeout.waiting).toEqual([id("slow"), id("later")])
      }

      // The plan keeps running; only the barrier gave up.
      yield* tasks.finish("slow", { state: "completed" })
      yield* tasks.started("later")
      yield* tasks.finish("later", { state: "completed" })
      expect((yield* run.awaitAll({ timeout: 1000 })).state).toBe("completed")
    }),
  )

  it.effect("rejects a plan it cannot order before starting any task", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(
        planOf([
          { id: "a", deps: ["b"] },
          { id: "b", deps: ["a"] },
        ]),
      )
      const invalid = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      }).pipe(Effect.flip)
      expect(invalid).toBeInstanceOf(TaskScheduler.InvalidPlan)
      if (invalid instanceof TaskScheduler.InvalidPlan) expect(invalid.issues[0]?.code).toBe("cyclic-dependency")
      expect(yield* tasks.history).toEqual([])

      const wide = yield* fixture(planOf([{ id: "a" }, { id: "b" }]))
      expect(
        yield* TaskScheduler.start({
          plan: wide.plan,
          parentSessionID: parent,
          spawn: wide.spawn,
          workspace,
          maxTasks: 1,
        }).pipe(Effect.flip),
      ).toBeInstanceOf(TaskScheduler.InvalidPlan)
    }),
  )

  it.effect("stops the tasks it started when its scope closes", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture(planOf([{ id: "a" }, { id: "b", deps: ["a"] }]))
      const scope = yield* Scope.make()
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      }).pipe(Scope.provide(scope))
      // The cancel handler exists once the task is attached, which is what teardown has to stop.
      yield* waitUntil(run.snapshot.pipe(Effect.map((snapshot) => snapshot.tasks[0]?.status === "running")))

      yield* Scope.close(scope, Exit.void)
      expect(yield* tasks.cancelledTasks).toEqual(["a"])
      const snapshot = yield* run.snapshot
      // Nobody asked these tasks to stop, so they are interrupted rather than cancelled: their
      // work cannot be assumed finished after the process goes away.
      expect(snapshot.state).toBe("cancelled")
      expect(snapshot.tasks.map((task) => task.status)).toEqual(["interrupted", "interrupted"])
      expect(yield* run.awaitAll()).toEqual(snapshot)
    }),
  )

  it.effect("admits a bounded number of tasks and still runs every queued one", () =>
    Effect.gen(function* () {
      const concurrency = yield* Concurrency.Service
      const plan = planOf([{ id: "a" }, { id: "b" }, { id: "c" }, { id: "d" }, { id: "e" }])
      const tasks = yield* fixture(plan)
      // One slot from the WP-27C governor: every task must still get it eventually.
      const spawn = (input: TaskScheduler.SpawnInput) =>
        Effect.gen(function* () {
          const admitted = yield* Deferred.make<void>()
          const holding = yield* Deferred.make<void>()
          yield* concurrency
            .schedule(
              {
                sessionID: Session.ID.make(`ses_${input.task.id}`),
                projectID: Project.ID.make(project),
                machine: 1,
                limit: 1,
              },
              Deferred.succeed(admitted, undefined).pipe(Effect.andThen(Deferred.await(holding))),
            )
            .pipe(Effect.forkScoped)
          yield* Deferred.await(admitted)
          const spawned = yield* tasks.spawn(input)
          return {
            ...spawned,
            outcome: spawned.outcome.pipe(
              Effect.ensuring(
                Deferred.succeed(holding, undefined).pipe(
                  Effect.andThen(concurrency.release(Session.ID.make(`ses_${input.task.id}`))),
                ),
              ),
            ),
          }
        })

      const run = yield* TaskScheduler.start({ plan, parentSessionID: parent, spawn, workspace })
      // Each task completes as soon as it gets the single slot, so nothing can starve.
      for (const task of plan.tasks) {
        yield* tasks.started(String(task.id))
        yield* tasks.finish(String(task.id), { state: "completed" })
      }
      const result = yield* run.awaitAll({ timeout: 2000 })
      expect(result.state).toBe("completed")
      expect(result.tasks.every((task) => task.status === "completed")).toBe(true)
      // The scheduler dispatched every task at once; the governor is what bounded the overlap.
      expect(yield* Ref.get(tasks.peak)).toBe(1)
      const starts = (yield* tasks.history).filter((event) => event.startsWith("start:"))
      expect(starts).toEqual(plan.tasks.map((task) => startedEvent(String(task.id))))
    }),
  )
})
