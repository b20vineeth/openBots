import { describe, expect } from "bun:test"
import { Cause, Deferred, Effect, Exit, Option, Ref, Scope } from "effect"
import { Session } from "@openbots/core/session"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import { testEffect } from "./lib/effect"

const it = testEffect(WorkspaceGate.layer)

const parent = Session.ID.make("ses_task_lifecycle")
const workspace = "/work/lifecycle"
const id = (value: string) => TaskPlan.TaskID.make(value)

type Shape = "read" | "write" | "test"

type Spec = {
  readonly id: string
  readonly deps?: readonly string[]
  readonly shape?: Shape
  readonly agent?: string
}

const planOf = (specs: readonly Spec[]): TaskPlan.Plan => ({
  id: TaskPlan.ID.make("plan-lifecycle"),
  request: "Run several tasks and survive whatever happens",
  tasks: specs.map((spec) => {
    const shape = spec.shape ?? "read"
    return {
      id: id(spec.id),
      description: `Task ${spec.id}`,
      objective: `Complete ${spec.id}`,
      type: shape === "test" ? ("verification" as const) : ("other" as const),
      agent: Agent.ID.make(spec.agent ?? "build"),
      capabilities: shape === "write" ? ["read", "edit"] : shape === "test" ? ["read", "shell"] : ["read"],
      dependencies: (spec.deps ?? []).map(id),
      expectedOutput: "A result",
      status: "pending" as const,
      access: shape === "write" ? ("write" as const) : ("read" as const),
    }
  }),
})

/**
 * A runner whose every attempt is its own Deferred, so a test can settle the first attempt and
 * let a retry settle differently, time an attempt out by never settling it, or watch a
 * shutdown interrupt it.
 */
const fixture = (specs: readonly Spec[]) =>
  Effect.gen(function* () {
    const plan = planOf(specs)
    // The first attempt of every task exists up front, so a test can await a start before the
    // scheduler has had a chance to run.
    const attempts = new Map(
      plan.tasks.map((task) => [task.id, [Deferred.makeUnsafe<TaskScheduler.Outcome>()]]),
    )
    const starts = new Map(plan.tasks.map((task) => [task.id, [Deferred.makeUnsafe<void>()]]))
    const counts = new Map<TaskPlan.TaskID, number>()
    const cancelled = yield* Ref.make<readonly string[]>([])
    const spawned = yield* Ref.make<readonly string[]>([])

    const spawn = (input: TaskScheduler.SpawnInput) =>
      Effect.gen(function* () {
        const index = counts.get(input.task.id) ?? 0
        counts.set(input.task.id, index + 1)
        const pendingAttempts = attempts.get(input.task.id)!
        const pendingStarts = starts.get(input.task.id)!
        // A retry gets its own attempt slot; the first one already exists for every task.
        const waiting = pendingAttempts[index] ?? Deferred.makeUnsafe<TaskScheduler.Outcome>()
        const started = pendingStarts[index] ?? Deferred.makeUnsafe<void>()
        pendingAttempts[index] = waiting
        pendingStarts[index] = started
        yield* Ref.update(spawned, (current) => [...current, String(input.task.id)])
        Deferred.doneUnsafe(started, Effect.void)
        return {
          sessionID: Session.ID.make(`ses_${input.task.id}_${index + 1}`),
          outcome: Deferred.await(waiting),
          cancel: Ref.update(cancelled, (current) => [...current, String(input.task.id)]),
        } satisfies TaskScheduler.Spawned
      }).pipe(Effect.uninterruptible)

    /** Settles the given attempt, counting from one; a later attempt exists once it started. */
    const finish = (task: string, outcome: TaskScheduler.Outcome, attempt = 1) =>
      Effect.suspend(() => Deferred.succeed(attempts.get(id(task))![attempt - 1]!, outcome))

    /** Waits until an attempt has actually been spawned, so a retry needs no sleep. */
    const started = (task: string, attempt = 1) =>
      Effect.gen(function* () {
        for (let spin = 0; spin < 2_000; spin++) {
          const value = starts.get(id(task))?.[attempt - 1]
          if (value !== undefined && (yield* Deferred.isDone(value))) return
          yield* Effect.yieldNow
        }
        return yield* Effect.die(new Error(`attempt ${attempt} of ${task} never started`))
      })

    const never = (task: string, attempt = 1) =>
      Effect.suspend(() => {
        const value = starts.get(id(task))?.[attempt - 1]
        return value === undefined ? Effect.succeed(true) : Deferred.isDone(value).pipe(Effect.map((done) => !done))
      })

    const attemptCount = (task: string) => Effect.sync(() => counts.get(id(task)) ?? 0)

    return {
      plan,
      spawn,
      finish,
      started,
      never,
      attemptCount,
      cancelled: Ref.get(cancelled),
      spawned: Ref.get(spawned),
    }
  })

/** Nothing may be left holding the workspace once a run is over. */
const expectIdle = Effect.gen(function* () {
  const gate = yield* WorkspaceGate.Service
  const status = yield* gate.status(workspace)
  expect(status.exclusive).toBeUndefined()
  expect(status.readers).toEqual([])
  expect(status.queued).toEqual([])
})

describe("TaskScheduler lifecycle", () => {
  it.effect("cancels the whole plan and leaves nothing behind", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }, { id: "b" }, { id: "after", deps: ["a"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* Effect.all([tasks.started("a"), tasks.started("b")])
      expect(yield* run.cancelAll).toBe(true)

      const result = yield* run.awaitAll()
      expect(result.state).toBe("cancelled")
      expect(result.tasks.map((task) => task.status)).toEqual(["cancelled", "cancelled", "cancelled"])
      expect(result.tasks[0]?.error).toBe("The plan was cancelled.")
      expect(yield* tasks.cancelled).toEqual(expect.arrayContaining(["a", "b"]))
      // The queued dependent never ran.
      expect(yield* tasks.never("after")).toBe(true)
      // Cancelling again changes nothing.
      expect(yield* run.cancelAll).toBe(false)
      yield* expectIdle
    }),
  )

  it.effect("cancels the tasks of one agent and keeps another agent working", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([
        { id: "build-a", agent: "build" },
        { id: "build-b", agent: "build" },
        { id: "review", agent: "review" },
      ])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* Effect.all([tasks.started("build-a"), tasks.started("build-b"), tasks.started("review")])
      expect(yield* run.cancelAgent(Agent.ID.make("build"))).toBe(2)
      yield* tasks.finish("review", { state: "completed", output: "Reviewed." })

      const result = yield* run.awaitAll()
      expect(result.tasks.map((task) => [task.task.id, task.status])).toEqual([
        [id("build-a"), "cancelled"],
        [id("build-b"), "cancelled"],
        [id("review"), "completed"],
      ])
      expect(result.state).toBe("cancelled")
      // Cancelling an agent with no open work is a no-op.
      expect(yield* run.cancelAgent(Agent.ID.make("review"))).toBe(0)
      yield* expectIdle
    }),
  )

  it.live("fails a task that runs past its deadline and stops it", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "slow" }, { id: "after", deps: ["slow"] }, { id: "quick" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
        timeout: { task: 50 },
      })

      yield* Effect.all([tasks.started("slow"), tasks.started("quick")])
      yield* tasks.finish("quick", { state: "completed", output: "Quick." })

      const slow = yield* run.awaitTask(id("slow"), { timeout: 2_000 })
      expect(slow.status).toBe("failed")
      expect(slow.error).toBe("The task timed out after 50 ms.")
      // The runner was actually stopped, and its dependent never started.
      expect(yield* tasks.cancelled).toContain("slow")
      expect(yield* tasks.never("after")).toBe(true)
      expect((yield* run.awaitAll()).tasks[1]?.status).toBe("skipped")
      expect(yield* tasks.attemptCount("slow")).toBe(1)
      yield* expectIdle
    }),
  )

  it.live("does not time out work that finishes inside its deadline", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "slow" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
        timeout: { task: 5_000 },
      })

      yield* tasks.started("slow")
      yield* tasks.finish("slow", { state: "completed", output: "Finished in time." })
      const result = yield* run.awaitAll()
      expect(result.state).toBe("completed")
      expect(result.tasks[0]?.output).toBe("Finished in time.")
      expect(yield* tasks.cancelled).toEqual([])
    }),
  )

  it.effect("retries a read-only task once and keeps the successful result", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "analyze" }, { id: "after", deps: ["analyze"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
        retry: { attempts: 2 },
      })

      yield* tasks.started("analyze", 1)
      yield* tasks.finish("analyze", { state: "failed", error: "the provider dropped the stream" }, 1)
      yield* tasks.started("analyze", 2)
      yield* tasks.finish("analyze", { state: "completed", output: "Second attempt found it." }, 2)

      const analyze = yield* run.awaitTask(id("analyze"))
      expect(analyze.status).toBe("completed")
      expect(analyze.attempts).toBe(2)
      expect(analyze.result?.summary).toBe("Second attempt found it.")
      // The retry's session replaced the failed attempt's.
      expect(analyze.sessionID).toBe(Session.ID.make("ses_analyze_2"))

      yield* tasks.started("after")
      yield* tasks.finish("after", { state: "completed" })
      expect((yield* run.awaitAll()).state).toBe("completed")
    }),
  )

  it.effect("always leaves the failed outcome in place once retries are exhausted", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "analyze" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
        retry: { attempts: 2 },
      })

      yield* tasks.started("analyze", 1)
      yield* tasks.finish("analyze", { state: "failed", error: "first" }, 1)
      yield* tasks.started("analyze", 2)
      yield* tasks.finish("analyze", { state: "failed", error: "second" }, 2)

      const analyze = yield* run.awaitTask(id("analyze"))
      expect(analyze.status).toBe("failed")
      expect(analyze.error).toBe("second")
      expect(analyze.attempts).toBe(2)
      expect(yield* tasks.attemptCount("analyze")).toBe(2)
    }),
  )

  it.effect("never repeats a task that changes the workspace", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "fix", shape: "write" }, { id: "verify", shape: "test" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
        retry: { attempts: 3 },
      })

      // Mutating tasks never run together, so the second starts once the first settles.
      yield* tasks.started("fix")
      yield* tasks.finish("fix", { state: "failed", error: "the edit tool refused the change" })
      yield* tasks.started("verify")
      yield* tasks.finish("verify", { state: "failed", error: "2 tests failed" })

      const result = yield* run.awaitAll()
      expect(result.tasks.map((task) => [task.status, task.attempts])).toEqual([
        ["failed", 1],
        ["failed", 1],
      ])
      // One attempt each: a file change or a test run may already have had an effect.
      expect(yield* tasks.attemptCount("fix")).toBe(1)
      expect(yield* tasks.attemptCount("verify")).toBe(1)
    }),
  )

  it.effect("fails the task when its runner cannot start, and frees the workspace", () =>
    Effect.gen(function* () {
      const plan = planOf([{ id: "first", shape: "write" }, { id: "second", shape: "write" }])
      const attempts = yield* Ref.make<readonly string[]>([])
      const spawn = (input: TaskScheduler.SpawnInput) =>
        Effect.gen(function* () {
          yield* Ref.update(attempts, (current) => [...current, String(input.task.id)])
          if (input.task.id === id("first")) return yield* Effect.die(new Error("the child session could not be created"))
          return {
            outcome: Effect.succeed({ state: "completed" as const, changedFiles: ["src/b.ts"] }),
            cancel: Effect.void,
          } satisfies TaskScheduler.Spawned
        })

      const run = yield* TaskScheduler.start({ plan, parentSessionID: parent, spawn, workspace })
      const result = yield* run.awaitAll()
      expect(result.tasks[0]?.status).toBe("failed")
      expect(result.tasks[0]?.error).toContain("could not be created")
      // The next writer still got the workspace instead of waiting forever.
      expect(result.tasks[1]?.status).toBe("completed")
      expect(yield* Ref.get(attempts)).toEqual(["first", "second"])
      yield* expectIdle
    }),
  )

  it.live("gives up on a barrier after the configured result deadline", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "slow" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
        timeout: { wait: 50 },
      })

      yield* tasks.started("slow")
      // A caller that passes no deadline of its own still cannot hang on a stuck agent.
      const exit = yield* run.awaitAll().pipe(Effect.exit)
      expect(Exit.isFailure(exit)).toBe(true)
      const failure = Exit.isFailure(exit) ? Cause.findErrorOption(exit.cause) : Option.none()
      expect(Option.isSome(failure) && failure.value._tag === "TaskScheduler.WaitTimeout").toBe(true)
      expect(run.planID).toBe(tasks.plan.id)

      // The task itself was not cancelled by an impatient barrier.
      yield* tasks.finish("slow", { state: "completed", output: "Eventually finished." })
      expect((yield* run.awaitTask(id("slow"))).status).toBe("completed")
      yield* expectIdle
    }),
  )

  it.effect("resumes a plan without repeating work a previous process did", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([
        { id: "analyze" },
        { id: "fix", deps: ["analyze"], shape: "write" },
        { id: "report" },
      ])
      // What the previous process knew: one task finished, one had started, one never ran.
      const resumed: readonly TaskScheduler.TaskState[] = [
        {
          task: tasks.plan.tasks[0]!,
          status: "completed",
          mutation: "read",
          sessionID: Session.ID.make("ses_analyze_1"),
          output: "The token is refreshed in the wrong order.",
          attempts: 1,
        },
        { task: tasks.plan.tasks[1]!, status: "running", mutation: "write", sessionID: Session.ID.make("ses_fix_1") },
      ]
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
        resume: resumed,
      })

      // Only the task that never started is dispatched, and it waits for nothing.
      yield* tasks.started("report")
      yield* tasks.finish("report", { state: "completed", output: "Reported." })

      const result = yield* run.awaitAll()
      expect(result.tasks.map((task) => task.status)).toEqual(["completed", "interrupted", "completed"])
      expect(result.tasks[0]?.output).toBe("The token is refreshed in the wrong order.")
      expect(result.tasks[0]?.sessionID).toBe(Session.ID.make("ses_analyze_1"))
      // The half-done write is reported, not repeated, so no edit can be applied twice.
      expect(result.tasks[1]?.error).toBe(
        "The process stopped before the task finished, so its work was not repeated.",
      )
      expect(yield* tasks.spawned).toEqual(["report"])
      // A stopped run reports as cancelled, never as a successful plan.
      expect(result.state).toBe("cancelled")
      // What did finish is still reported, so the interrupted write is not hidden by it.
      expect((yield* run.report).outcome).toBe("partial")
      yield* expectIdle
    }),
  )

  it.effect("marks tasks interrupted when the run is shut down instead of cancelled", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }, { id: "later", deps: ["a"] }])
      const scope = yield* Scope.make()
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      }).pipe(Effect.provideService(Scope.Scope, scope))

      yield* tasks.started("a")
      // Closing the run's scope is what an application shutdown does: nobody asked the task
      // to stop, so what it left behind cannot be assumed finished.
      yield* Scope.close(scope, Exit.void)

      const result = yield* run.awaitAll()
      expect(result.state).toBe("cancelled")
      expect(result.tasks.map((task) => task.status)).toEqual(["interrupted", "interrupted"])
      expect(result.tasks[0]?.error).toBe("The plan stopped before the task finished.")
      expect(result.tasks[0]?.result?.status).toBe("interrupted")
      // The runner was stopped and the workspace was handed back.
      expect(yield* tasks.cancelled).toContain("a")
      yield* expectIdle
    }),
  )
})
