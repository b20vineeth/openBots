import { describe, expect } from "bun:test"
import { Deferred, Effect, Ref } from "effect"
import { Session } from "@openbots/core/session"
import { PlanSummary } from "@openbots/core/session/plan-summary"
import { TaskContext } from "@openbots/core/session/task-context"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskResult } from "@openbots/schema/task-result"
import { testEffect } from "./lib/effect"

const it = testEffect(WorkspaceGate.layer)

const parent = Session.ID.make("ses_task_exchange")
const context = { projectID: "prj_task_exchange", directory: "/work/exchange" }
const workspace = "/work/exchange"
const id = (value: string) => TaskPlan.TaskID.make(value)

type Spec = { readonly id: string; readonly deps?: readonly string[] }

const planOf = (specs: readonly Spec[]): TaskPlan.Plan => ({
  id: TaskPlan.ID.make("plan-exchange"),
  request: "Investigate auth and fix it",
  tasks: specs.map((spec) => ({
    id: id(spec.id),
    description: `Task ${spec.id}`,
    objective: `Complete ${spec.id}`,
    type: "other",
    agent: Agent.ID.make("build"),
    capabilities: [],
    dependencies: (spec.deps ?? []).map(id),
    expectedOutput: "A result",
    status: "pending",
    access: "read",
  })),
})

/**
 * A controllable runner that records exactly what each task was given, so a test can check
 * the exchange without a model or a session.
 */
const fixture = (specs: readonly Spec[]) =>
  Effect.gen(function* () {
    const plan = planOf(specs)
    const outcomes = new Map(plan.tasks.map((task) => [task.id, Deferred.makeUnsafe<TaskScheduler.Outcome>()]))
    const starts = new Map(plan.tasks.map((task) => [task.id, Deferred.makeUnsafe<void>()]))
    const delivered = yield* Ref.make(new Map<TaskPlan.TaskID, readonly TaskResult.Result[]>())

    const spawn = (input: TaskScheduler.SpawnInput) =>
      Effect.gen(function* () {
        yield* Ref.update(delivered, (current) => new Map(current).set(input.task.id, input.dependencies))
        Deferred.doneUnsafe(starts.get(input.task.id)!, Effect.void)
        return {
          outcome: Deferred.await(outcomes.get(input.task.id)!),
          cancel: Effect.void,
        } satisfies TaskScheduler.Spawned
      }).pipe(Effect.uninterruptible)

    const finish = (name: string, outcome: TaskScheduler.Outcome) => Deferred.succeed(outcomes.get(id(name))!, outcome)
    const started = (name: string) => Deferred.await(starts.get(id(name))!)
    const shared = (name: string) => Ref.get(delivered).pipe(Effect.map((current) => current.get(id(name)) ?? []))

    return { plan, spawn, finish, started, shared }
  })

describe("TaskScheduler result exchange", () => {
  it.effect("hands a completed task's result to the task that depends on it", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "analyze" }, { id: "fix", deps: ["analyze"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* tasks.started("analyze")
      yield* tasks.finish("analyze", {
        state: "completed",
        output: "Sessions trust an unverified cookie.",
        changedFiles: ["src/auth/session.ts"],
        warnings: ["No auth tests."],
        evidence: [{ kind: "command", reference: "bun test auth" }],
      })

      yield* tasks.started("fix")
      const shared = yield* tasks.shared("fix")
      expect(shared).toHaveLength(1)
      expect(shared[0]).toMatchObject({
        planID: tasks.plan.id,
        taskID: id("analyze"),
        agent: Agent.ID.make("build"),
        status: "completed",
        summary: "Sessions trust an unverified cookie.",
        changedFiles: ["src/auth/session.ts"],
        warnings: ["No auth tests."],
        evidence: [{ kind: "command", reference: "bun test auth" }],
      })

      // The dependent task's prompt is built from that result, not from the other task's work.
      const prompt = TaskContext.render({
        plan: tasks.plan,
        task: tasks.plan.tasks[1]!,
        workspace: context,
        dependencies: shared,
      })
      expect(prompt).toContain("### analyze — completed (agent build)")
      expect(prompt).toContain("Sessions trust an unverified cookie.")
      expect(prompt).toContain("Changed files: src/auth/session.ts")

      yield* tasks.finish("fix", { state: "completed", output: "Fixed the cookie check." })
      const result = yield* run.awaitAll()
      expect(result.state).toBe("completed")
      expect(result.tasks[0]?.result?.summary).toBe("Sessions trust an unverified cookie.")
      expect(result.tasks[1]?.result?.summary).toBe("Fixed the cookie check.")
    }),
  )

  it.effect("hands the same result to every task that depends on it", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([
        { id: "analyze" },
        { id: "fix", deps: ["analyze"] },
        { id: "document", deps: ["analyze"] },
      ])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* tasks.started("analyze")
      yield* tasks.finish("analyze", { state: "completed", output: "Auth trusts the client cookie." })
      yield* Effect.all([tasks.started("fix"), tasks.started("document")])

      const [fix, document] = yield* Effect.all([tasks.shared("fix"), tasks.shared("document")])
      expect(fix.map((entry) => entry.summary)).toEqual(["Auth trusts the client cookie."])
      expect(document.map((entry) => entry.summary)).toEqual(["Auth trusts the client cookie."])

      yield* tasks.finish("fix", { state: "completed" })
      yield* tasks.finish("document", { state: "completed" })
      expect((yield* run.awaitAll()).state).toBe("completed")
    }),
  )

  it.effect("records a failed task's evidence and gives its dependents nothing to run on", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "analyze" }, { id: "fix", deps: ["analyze"] }, { id: "unrelated" }])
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
      // A skipped task still reports why, so the caller can explain the partial run.
      expect(fix.result).toMatchObject({
        taskID: id("fix"),
        status: "skipped",
        error: "Dependency analyze did not complete.",
      })
      // The dependent task never started, so nothing was handed to it.
      expect(yield* tasks.shared("fix")).toEqual([])

      yield* tasks.finish("unrelated", { state: "completed" })
      const result = yield* run.awaitAll()
      expect(result.state).toBe("failed")
      expect(result.tasks[0]?.result).toMatchObject({
        taskID: id("analyze"),
        status: "failed",
        error: "provider refused the request",
      })
    }),
  )

  it.effect("keeps the first result when a task reports again", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "analyze" }, { id: "fix", deps: ["analyze"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* tasks.started("analyze")
      yield* tasks.finish("analyze", { state: "completed", output: "first" })
      yield* tasks.started("fix")
      // A duplicate notification cannot replace what the dependent task already received.
      yield* tasks.finish("analyze", { state: "completed", output: "second" })
      yield* tasks.finish("fix", { state: "completed" })

      const result = yield* run.awaitAll()
      expect(result.tasks[0]?.result?.summary).toBe("first")
      expect((yield* tasks.shared("fix")).map((entry) => entry.summary)).toEqual(["first"])
    }),
  )

  it.effect("bounds and redacts the result it hands on", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "scan" }, { id: "report", deps: ["scan"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* tasks.started("scan")
      yield* tasks.finish("scan", {
        state: "completed",
        output: `leaked ghp_abcdefghijklmnopqrstuvwxyz0123456789 ${"x".repeat(20_000)}`,
        changedFiles: Array.from({ length: 40 }, (_, index) => `src/file-${index}.ts`),
      })
      yield* tasks.started("report")

      const shared = yield* tasks.shared("report")
      expect(shared[0]?.summary.length).toBeLessThanOrEqual(2_000)
      expect(shared[0]?.summary).not.toContain("ghp_abcdefghijklmnopqrstuvwxyz0123456789")
      expect(shared[0]?.summary).toContain("[redacted]")
      expect(shared[0]?.changedFiles).toHaveLength(20)

      yield* tasks.finish("report", { state: "completed" })
      expect((yield* run.awaitAll()).state).toBe("completed")
    }),
  )

  it.effect("folds the settled plan into one report", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "analyze" }, { id: "fix", deps: ["analyze"] }, { id: "review" }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* Effect.all([tasks.started("analyze"), tasks.started("review")])
      yield* tasks.finish("analyze", {
        state: "completed",
        output: "Sessions trust an unverified cookie.",
        changedFiles: ["src/auth/session.ts"],
      })
      yield* tasks.started("fix")
      yield* tasks.finish("fix", { state: "failed", error: "the edit tool refused the change" })
      yield* tasks.finish("review", { state: "completed", output: "No review issues found." })

      const report = yield* run.report
      expect(report.planID).toBe(tasks.plan.id)
      expect(report.outcome).toBe("partial")
      expect(report.entries.map((entry) => [entry.taskID, entry.status])).toEqual([
        [id("analyze"), "completed"],
        [id("fix"), "failed"],
        [id("review"), "completed"],
      ])
      expect(report.findings.map((finding) => finding.text)).toEqual([
        "Sessions trust an unverified cookie.",
        "No review issues found.",
      ])
      expect(report.unresolved).toContainEqual(expect.stringContaining("the edit tool refused the change"))

      const text = PlanSummary.render(report)
      expect(text).toContain("## Result: partially completed (2 of 3 tasks)")
      expect(text).toContain("fix: failed — the edit tool refused the change")
    }),
  )

  it.effect("records a cancelled task's result and skips its dependents", () =>
    Effect.gen(function* () {
      const tasks = yield* fixture([{ id: "analyze" }, { id: "fix", deps: ["analyze"] }])
      const run = yield* TaskScheduler.start({
        plan: tasks.plan,
        parentSessionID: parent,
        spawn: tasks.spawn,
        workspace,
      })

      yield* tasks.started("analyze")
      expect(yield* run.cancel(id("analyze"))).toBe(true)

      const analyze = yield* run.awaitTask(id("analyze"))
      expect(analyze.result).toMatchObject({ status: "cancelled", error: "Task cancelled." })
      expect((yield* run.awaitTask(id("fix"))).status).toBe("skipped")
      expect(yield* tasks.shared("fix")).toEqual([])
      expect((yield* run.awaitAll()).state).toBe("cancelled")
    }),
  )
})
