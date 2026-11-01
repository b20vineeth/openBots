import { describe, expect } from "bun:test"
import { Deferred, Effect, Ref } from "effect"
import { Session } from "@openbots/core/session"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import { tmpdir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"

const it = testEffect(WorkspaceGate.layer)

const parent = Session.ID.make("ses_task_workspace")
const workspace = "/work/plan"
const id = (value: string) => TaskPlan.TaskID.make(value)

type Shape = "read" | "write" | "test"

type Spec = { readonly id: string; readonly deps?: readonly string[]; readonly shape?: Shape }

const planOf = (specs: readonly Spec[]): TaskPlan.Plan => ({
  id: TaskPlan.ID.make("plan-workspace"),
  request: "Change several files at once",
  tasks: specs.map((spec) => {
    const shape = spec.shape ?? "read"
    return {
      id: id(spec.id),
      description: `Task ${spec.id}`,
      objective: `Complete ${spec.id}`,
      type: shape === "test" ? ("verification" as const) : ("other" as const),
      agent: Agent.ID.make("build"),
      capabilities: shape === "write" ? ["read", "edit"] : shape === "test" ? ["read", "shell"] : ["read"],
      dependencies: (spec.deps ?? []).map(id),
      expectedOutput: "A result",
      status: "pending" as const,
      access: shape === "write" ? ("write" as const) : ("read" as const),
    }
  }),
})

/**
 * A controllable runner that observes overlap: a task counts as running from its spawn until
 * the test settles it, so a test can see exactly which tasks the scheduler allowed together.
 */
const fixture = (specs: readonly Spec[]) =>
  Effect.gen(function* () {
    const plan = planOf(specs)
    const outcomes = new Map(plan.tasks.map((task) => [task.id, Deferred.makeUnsafe<TaskScheduler.Outcome>()]))
    const starts = new Map(plan.tasks.map((task) => [task.id, Deferred.makeUnsafe<void>()]))
    const events = yield* Ref.make<readonly string[]>([])
    const running = yield* Ref.make(0)
    const peak = yield* Ref.make(0)

    const spawn = (input: TaskScheduler.SpawnInput) =>
      Effect.gen(function* () {
        yield* Ref.update(events, (current) => [...current, `start:${input.task.id}`])
        const active = yield* Ref.updateAndGet(running, (value) => value + 1)
        yield* Ref.update(peak, (value) => Math.max(value, active))
        Deferred.doneUnsafe(starts.get(input.task.id)!, Effect.void)
        return {
          outcome: Deferred.await(outcomes.get(input.task.id)!).pipe(
            Effect.tap(() => Ref.update(running, (value) => value - 1)),
          ),
          cancel: Effect.void,
        } satisfies TaskScheduler.Spawned
      }).pipe(Effect.uninterruptible)

    const finish = (name: string, outcome: TaskScheduler.Outcome) => Deferred.succeed(outcomes.get(id(name))!, outcome)
    const started = (name: string) => Deferred.await(starts.get(id(name))!)
    const never = (name: string) => Deferred.isDone(starts.get(id(name))!).pipe(Effect.map((done) => !done))

    return { plan, spawn, finish, started, never, events, peak: Ref.get(peak) }
  })

describe("TaskScheduler workspace coordination", () => {
  it.effect("runs read-only tasks against the tree at the same time", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }, { id: "b" }, { id: "c" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* Effect.all([tasks.started("a"), tasks.started("b"), tasks.started("c")])
      expect(yield* tasks.peak).toBe(3)
      // Nothing about a reader takes the workspace away from another reader.
      expect((yield* run.snapshot).tasks.map((task) => task.mutation)).toEqual(["read", "read", "read"])

      yield* Effect.forEach(["a", "b", "c"], (name) => tasks.finish(name, { state: "completed" }))
      expect((yield* run.awaitAll()).state).toBe("completed")
    }),
  )

  it.effect("lets readers overlap while writing tasks take the workspace in turn", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([
        { id: "read-a" },
        { id: "read-b" },
        { id: "edit-a", shape: "write" },
        { id: "edit-b", shape: "write" },
      ])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* Effect.all([tasks.started("read-a"), tasks.started("read-b")])
      expect(yield* tasks.peak).toBe(2)
      // A writer waits for the readers that are already inside the workspace.
      expect(yield* tasks.never("edit-a")).toBe(true)
      expect(yield* tasks.never("edit-b")).toBe(true)

      yield* tasks.finish("read-a", { state: "completed" })
      yield* tasks.finish("read-b", { state: "completed" })
      yield* tasks.started("edit-a")
      // Writers never overlap each other, so the second waits for the first to settle.
      expect(yield* tasks.never("edit-b")).toBe(true)

      yield* tasks.finish("edit-a", { state: "completed", changedFiles: ["src/a.ts"] })
      yield* tasks.started("edit-b")
      yield* tasks.finish("edit-b", { state: "completed", changedFiles: ["src/b.ts"] })

      const result = yield* run.awaitAll()
      expect(result.state).toBe("completed")
      expect(result.tasks.map((task) => [task.task.id, task.mutation])).toEqual([
        [id("read-a"), "read"],
        [id("read-b"), "read"],
        [id("edit-a"), "write"],
        [id("edit-b"), "write"],
      ])
      expect(result.conflicts).toEqual([])
    }),
  )

  it.effect("holds a writer until the readers already inside the workspace finish", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "read" }, { id: "write", shape: "write" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* tasks.started("read")
      yield* Effect.yieldNow
      expect(yield* tasks.never("write")).toBe(true)

      yield* tasks.finish("read", { state: "completed" })
      yield* tasks.started("write")
      yield* tasks.finish("write", { state: "completed", changedFiles: ["src/app.ts"] })
      expect((yield* run.awaitAll()).state).toBe("completed")
    }),
  )

  it.effect("cancels a writer that is waiting for the workspace without starting it", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([
        { id: "first", shape: "write" },
        { id: "second", shape: "write" },
        { id: "third", shape: "write" },
      ])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* tasks.started("first")
      yield* Effect.yieldNow
      expect(yield* run.cancel(id("second"))).toBe(true)
      expect((yield* run.snapshot).tasks[1]?.status).toBe("cancelled")

      yield* tasks.finish("first", { state: "completed" })
      // The cancelled writer never took the workspace, so the next one gets it directly.
      yield* tasks.started("third")
      expect(yield* tasks.never("second")).toBe(true)
      yield* tasks.finish("third", { state: "completed" })
      expect((yield* run.awaitAll()).state).toBe("cancelled")
    }),
  )

  it.effect("frees the workspace when a writer fails", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([
        { id: "first", shape: "write" },
        { id: "second", shape: "write" },
      ])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* tasks.started("first")
      yield* tasks.finish("first", { state: "failed", error: "the edit tool refused the change" })
      yield* tasks.started("second")
      yield* tasks.finish("second", { state: "completed" })

      const result = yield* run.awaitAll()
      expect(result.state).toBe("failed")
      expect(result.tasks[0]?.error).toBe("the edit tool refused the change")
      expect(result.tasks[1]?.status).toBe("completed")
    }),
  )

  it.effect("reports a file two overlapping tasks both changed", () =>
    Effect.gen(function* () {
      // Two read-only tasks that write anyway: the classification cannot hide an undeclared
      // change, and the overlap is exactly what the parent must check before integrating.
      const tasks = yield* fixture([{ id: "a" }, { id: "b" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* Effect.all([tasks.started("a"), tasks.started("b")])
      yield* tasks.finish("a", { state: "completed", changedFiles: ["src/shared.ts", "src/a.ts"] })
      yield* tasks.finish("b", { state: "completed", changedFiles: ["src/shared.ts"] })

      const result = yield* run.awaitAll()
      expect(result.state).toBe("completed")
      expect(result.conflicts).toEqual([{ task: id("b"), file: "src/shared.ts", other: id("a") }])
      expect(result.tasks[1]?.conflicts).toEqual([{ file: "src/shared.ts", task: id("a") }])
      expect(result.tasks[1]?.result?.conflicts).toEqual([{ file: "src/shared.ts", task: id("a") }])
      // The task that settled first could not know about the later one.
      expect(result.tasks[0]?.conflicts).toEqual([])
    }),
  )

  it.live("keeps both writers' changes to one file", () =>
    Effect.acquireRelease(
      Effect.promise(() => tmpdir()),
      (dir) => Effect.promise(() => dir[Symbol.asyncDispose]()),
    ).pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          const file = `${directory.path}/shared.txt`
          yield* Effect.promise(() => Bun.write(file, ""))
          const plan = planOf([
            { id: "a", shape: "write" },
            { id: "b", shape: "write" },
          ])

          // A runner that reads the file, hesitates, then appends. Two of these running at
          // once would lose one edit; the workspace gate must keep them apart.
          const spawn = (input: TaskScheduler.SpawnInput) =>
            Effect.gen(function* () {
              const before = yield* Effect.promise(() => Bun.file(file).text())
              yield* Effect.sleep("20 millis")
              yield* Effect.promise(() => Bun.write(file, `${before}${input.task.id}\n`))
              return {
                outcome: Effect.succeed<TaskScheduler.Outcome>({
                  state: "completed",
                  changedFiles: [file],
                }),
                cancel: Effect.void,
              } satisfies TaskScheduler.Spawned
            })

          const run = yield* TaskScheduler.start({
            plan,
            parentSessionID: parent,
            spawn,
            workspace: directory.path,
          })
          expect((yield* run.awaitAll({ timeout: 5_000 })).state).toBe("completed")
          expect(yield* Effect.promise(() => Bun.file(file).text())).toBe("a\nb\n")
        }),
      ),
    ),
  )

  it.live("lets writers change different files without interfering", () =>
    Effect.acquireRelease(
      Effect.promise(() => tmpdir()),
      (dir) => Effect.promise(() => dir[Symbol.asyncDispose]()),
    ).pipe(
      Effect.flatMap((directory) =>
        Effect.gen(function* () {
          const plan = planOf([
            { id: "a", shape: "write" },
            { id: "b", shape: "write" },
          ])
          const spawn = (input: TaskScheduler.SpawnInput) =>
            Effect.gen(function* () {
              const file = `${directory.path}/${input.task.id}.txt`
              yield* Effect.promise(() => Bun.write(file, input.task.id))
              return {
                outcome: Effect.succeed<TaskScheduler.Outcome>({ state: "completed", changedFiles: [file] }),
                cancel: Effect.void,
              } satisfies TaskScheduler.Spawned
            })

          const run = yield* TaskScheduler.start({
            plan,
            parentSessionID: parent,
            spawn,
            workspace: directory.path,
          })
          const result = yield* run.awaitAll({ timeout: 5_000 })
          expect(result.state).toBe("completed")
          expect(result.conflicts).toEqual([])
          expect(yield* Effect.promise(() => Bun.file(`${directory.path}/a.txt`).text())).toBe("a")
          expect(yield* Effect.promise(() => Bun.file(`${directory.path}/b.txt`).text())).toBe("b")
        }),
      ),
    ),
  )

  it.effect("does not report a conflict between tasks that never overlapped", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "a" }, { id: "b", deps: ["a"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* tasks.started("a")
      yield* tasks.finish("a", { state: "completed", changedFiles: ["src/shared.ts"] })
      yield* tasks.started("b")
      yield* tasks.finish("b", { state: "completed", changedFiles: ["src/shared.ts"] })

      const result = yield* run.awaitAll()
      expect(result.state).toBe("completed")
      expect(result.conflicts).toEqual([])
    }),
  )
})
