import { describe, expect } from "bun:test"
import { asc, eq, sql } from "drizzle-orm"
import { Effect, Exit, Ref } from "effect"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Global } from "@openbots/util/global"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskResult } from "@openbots/schema/task-result"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { DatabaseMigration } from "@openbots/core/database/migration"
import { migrations } from "@openbots/core/database/migration.gen"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { EventTable } from "@openbots/core/event/sql"
import { Project } from "@openbots/core/project"
import { ProjectTable } from "@openbots/core/project/sql"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionEvent } from "@openbots/core/session/event"
import { SessionProjector } from "@openbots/core/session/projector"
import {
  SessionTable,
  SessionTaskEdgeTable,
  SessionTaskEvidenceTable,
  SessionTaskPlanTable,
  SessionTaskTable,
} from "@openbots/core/session/sql"
import { ReplayHistory } from "@openbots/core/session/replay"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { TaskStore } from "@openbots/core/session/task-store"
import { VerificationReport } from "@openbots/core/session/verification"
import { WorkspaceGate } from "@openbots/core/session/workspace-gate"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([
      Global.node,
      Database.node,
      Bus.node,
      SessionProjector.node,
      TaskStore.node,
      WorkspaceGate.node,
    ]),
    [Bus.node.replace(Bus.configured({ persist: true }))],
  ),
)

const sessionID = Session.ID.make("ses_task_store")
const migration = "20261107035826_task_plan"
const planID = TaskPlan.ID.make("plan_store")
const workspace = "/work/task-store"

const seed = () =>
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    yield* db
      .insert(ProjectTable)
      .values({ id: Project.ID.global, worktree: AbsolutePath.make("/project"), sandboxes: [] })
      .run()
    yield* db
      .insert(SessionTable)
      .values({
        id: sessionID,
        project_id: Project.ID.global,
        slug: "task-store",
        directory: "/project",
        title: "Task store",
        version: "test",
      })
      .run()
    return db
  })

const task = (id: string, overrides: Partial<TaskPlan.Task> = {}): TaskPlan.Task => ({
  id: TaskPlan.TaskID.make(id),
  description: `Task ${id}`,
  objective: `Complete ${id}.`,
  type: "other",
  agent: Agent.ID.make("build"),
  capabilities: ["read"],
  dependencies: [],
  expectedOutput: "A result a reader can follow.",
  status: "pending",
  access: "read",
  ...overrides,
})

const dependency = (id: string) => TaskPlan.TaskID.make(id)

/** Analyze, then implement, then verify: one chain, three different mutation classes. */
const plan = (id = planID): TaskPlan.Plan => ({
  id,
  request: "Analyze the cache, implement the fix, and run the tests.",
  tasks: [
    task("analyze"),
    task("fix", {
      dependencies: [dependency("analyze")],
      type: "implementation",
      access: "write",
      capabilities: ["read", "edit"],
    }),
    task("verify", {
      dependencies: [dependency("fix")],
      type: "verification",
      capabilities: ["read", "shell"],
    }),
  ],
})

const result = (taskID: string, status: TaskResult.Status): TaskResult.Result => ({
  planID,
  taskID: TaskPlan.TaskID.make(taskID),
  agent: Agent.ID.make("build"),
  status,
  summary: `${taskID} settled`,
  evidence: [],
  changedFiles: [],
  warnings: [],
  conflicts: [],
})

const record = (
  store: TaskStore.Interface,
  taskID: string,
  status: TaskPlan.Status,
  extra: Partial<TaskStore.Change> = {},
) =>
  store.record({
    sessionID,
    change: { planID, taskID: TaskPlan.TaskID.make(taskID), status, ...extra },
  })

/** Drives a task through the transitions the projector accepts, ending in a settled status. */
const settle = (
  store: TaskStore.Interface,
  taskID: string,
  status: "completed" | "failed",
  extra: Partial<TaskStore.Change> = {},
) =>
  Effect.gen(function* () {
    yield* record(store, taskID, "ready")
    yield* record(store, taskID, "running")
    yield* record(store, taskID, status, extra)
  })

type Db = Database.Interface["db"]

const taskRow = (db: Db, taskID: string) =>
  db
    .select()
    .from(SessionTaskTable)
    .where(eq(SessionTaskTable.id, TaskPlan.TaskID.make(taskID)))
    .get()
    .pipe(Effect.orDie)

const planRow = (db: Db) =>
  db.select().from(SessionTaskPlanTable).where(eq(SessionTaskPlanTable.id, planID)).get().pipe(Effect.orDie)

describe("TaskStore", () => {
  it.effect("persists a plan with its tasks, ordering and dependency edges", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })

      const stored = yield* planRow(db)
      expect(stored).toMatchObject({ id: planID, session_id: sessionID, status: "pending" })
      expect(stored?.request).toBe(plan().request)

      const tasks = yield* db.select().from(SessionTaskTable).orderBy(asc(SessionTaskTable.position)).all()
      expect(tasks.map((row) => [String(row.id), row.position, row.status, row.mutation])).toEqual([
        ["analyze", 0, "pending", "read"],
        ["fix", 1, "pending", "write"],
        ["verify", 2, "pending", "build"],
      ])

      const edges = yield* db.select().from(SessionTaskEdgeTable).all()
      expect(edges.map((edge) => `${edge.task_id}<-${edge.depends_on}`).toSorted()).toEqual([
        "fix<-analyze",
        "verify<-fix",
      ])

      // Storing a plan never changes the Session it belongs to.
      expect(
        yield* db
          .select({ title: SessionTable.title })
          .from(SessionTable)
          .where(eq(SessionTable.id, sessionID))
          .get(),
      ).toEqual({ title: "Task store" })
    }),
  )

  it.effect("reconstructs the graph from the stored rows", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })

      const restored = yield* store.stored({ sessionID, planID })
      expect(restored).toBeDefined()
      expect(restored?.status).toBe("pending")
      expect(restored?.plan.request).toBe(plan().request)
      expect(restored?.plan.tasks.map((item) => [String(item.id), item.dependencies.map(String), item.access])).toEqual([
        ["analyze", [], "read"],
        ["fix", ["analyze"], "write"],
        ["verify", ["fix"], "read"],
      ])
      expect(restored?.tasks.map((state) => state.mutation)).toEqual(["read", "write", "build"])
      // Ordering is preserved, so a resumed run dispatches in the same declared order.
      expect(restored?.plan.tasks.map((item) => String(item.id))).toEqual(["analyze", "fix", "verify"])
    }),
  )

  it.effect("stores a plan once, however often it is admitted", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })
      yield* store.create({ sessionID, plan: plan() })

      expect(yield* db.select().from(SessionTaskPlanTable).all()).toHaveLength(1)
      expect(yield* db.select().from(SessionTaskTable).all()).toHaveLength(3)
      expect(yield* db.select().from(SessionTaskEdgeTable).all()).toHaveLength(2)
      const events = yield* db.select({ type: EventTable.type }).from(EventTable).all()
      expect(events.filter((event) => event.type.startsWith("session.task.plan.created"))).toHaveLength(1)
    }),
  )

  it.effect("keeps settled work settled when a duplicate or late change arrives", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })
      yield* record(store, "analyze", "ready")
      yield* record(store, "analyze", "running", { startedAt: 10, attempts: 1 })
      yield* record(store, "analyze", "completed", {
        completedAt: 20,
        result: result("analyze", "completed"),
      })
      // The same completion delivered twice, and then a stale observation of the same task.
      yield* record(store, "analyze", "completed", { completedAt: 20, result: result("analyze", "completed") })
      yield* record(store, "analyze", "running")

      const row = yield* taskRow(db, "analyze")
      expect(row).toMatchObject({ status: "completed", attempts: 1, time_started: 10, time_completed: 20 })
      expect(row?.result?.summary).toBe("analyze settled")
    }),
  )

  it.effect("rejects a transition the unified model does not allow", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })

      // A task that never became ready cannot settle: the projector refuses the write.
      const exit = yield* record(store, "analyze", "completed").pipe(Effect.exit)
      expect(Exit.isFailure(exit)).toBe(true)
      expect((yield* taskRow(db, "analyze"))?.status).toBe("pending")
      expect((yield* planRow(db))?.status).toBe("pending")
    }),
  )

  it.effect("folds the plan status from its tasks", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })

      for (const taskID of ["analyze", "fix"]) {
        yield* record(store, taskID, "ready")
        yield* record(store, taskID, "running")
        yield* record(store, taskID, "completed", { result: result(taskID, "completed") })
      }
      expect((yield* store.stored({ sessionID, planID }))?.status).toBe("pending")

      yield* record(store, "verify", "ready")
      yield* record(store, "verify", "running")
      yield* record(store, "verify", "completed", { result: result("verify", "completed") })
      expect((yield* store.stored({ sessionID, planID }))?.status).toBe("completed")
    }),
  )

  it.effect("restores an unfinished plan after a restart without repeating work", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      const restart = TaskPlan.ID.make("plan_restart")
      // A leaf task that never started, so the resumed run has something safe to dispatch.
      const stored = (): TaskPlan.Plan => ({
        id: restart,
        request: "Analyze the cache and implement the fix, then report.",
        tasks: [
          task("analyze"),
          task("fix", { type: "implementation", access: "write", capabilities: ["read", "edit"] }),
          task("report"),
        ],
      })
      yield* store.create({ sessionID, plan: stored() })
      yield* store.record({
        sessionID,
        change: {
          planID: restart,
          taskID: dependency("analyze"),
          status: "ready",
        },
      })
      yield* store.record({
        sessionID,
        change: {
          planID: restart,
          taskID: dependency("analyze"),
          status: "running",
          startedAt: 1,
          attempts: 1,
        },
      })
      yield* store.record({
        sessionID,
        change: {
          planID: restart,
          taskID: dependency("analyze"),
          status: "completed",
          completedAt: 2,
          result: { ...result("analyze", "completed"), planID: restart },
        },
      })
      // The process died while the write task ran: it never reported an outcome.
      yield* store.record({
        sessionID,
        change: {
          planID: restart,
          taskID: dependency("fix"),
          status: "ready",
        },
      })
      yield* store.record({
        sessionID,
        change: {
          planID: restart,
          taskID: dependency("fix"),
          status: "running",
          startedAt: 3,
          attempts: 1,
        },
      })

      const unfinished = yield* store.unfinished(sessionID)
      expect(unfinished.map((item) => item.plan.id)).toEqual([restart])
      expect(unfinished[0]?.tasks.map((state) => [String(state.task.id), state.status])).toEqual([
        ["analyze", "completed"],
        ["fix", "running"],
        ["report", "pending"],
      ])

      const spawned = yield* Ref.make<readonly string[]>([])
      const run = yield* TaskScheduler.start({
        plan: stored(),
        parentSessionID: sessionID,
        workspace,
        resume: unfinished[0]!.tasks,
        record: (change) =>
          store.record({
            sessionID,
            change: {
              planID: restart,
              taskID: change.task,
              status: change.status,
              ...(change.reason === undefined ? {} : { reason: change.reason }),
              ...(change.error === undefined ? {} : { error: change.error }),
              ...(change.startedAt === undefined ? {} : { startedAt: change.startedAt }),
              ...(change.completedAt === undefined ? {} : { completedAt: change.completedAt }),
              ...(change.attempts === undefined ? {} : { attempts: change.attempts }),
              ...(change.result === undefined ? {} : { result: change.result }),
            },
          }),
        spawn: (input) =>
          Effect.gen(function* () {
            yield* Ref.update(spawned, (current) => [...current, String(input.task.id)])
            return {
              outcome: Effect.succeed({ state: "completed" as const, output: "Reported." }),
              cancel: Effect.void,
            } satisfies TaskScheduler.Spawned
          }),
      })

      const state = yield* run.awaitAll()
      // Only the task that never started ran; the half-done write was not repeated.
      expect(yield* Ref.get(spawned)).toEqual(["report"])
      expect(state.tasks.map((item) => [String(item.task.id), item.status])).toEqual([
        ["analyze", "completed"],
        ["fix", "interrupted"],
        ["report", "completed"],
      ])
      expect(state.state).toBe("cancelled")

      const fix = yield* taskRow(db, "fix")
      expect(fix?.status).toBe("interrupted")
      expect(fix?.reason).toBeNull()
      expect((yield* taskRow(db, "analyze"))?.status).toBe("completed")
      expect((yield* taskRow(db, "report"))?.status).toBe("completed")
      expect((yield* store.stored({ sessionID, planID: restart }))?.status).toBe("cancelled")
    }),
  )

  it.effect("accepts concurrent updates from different tasks", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })

      yield* Effect.all([record(store, "analyze", "ready"), record(store, "fix", "pending")], { concurrency: 2 })
      yield* Effect.all([record(store, "analyze", "running"), record(store, "fix", "ready")], { concurrency: 2 })

      const restored = yield* store.stored({ sessionID, planID })
      expect(restored?.tasks.map((state) => state.status)).toEqual(["running", "ready", "pending"])
      // Nothing is lost: the plan is unsettled because one task still waits for its dependency.
      expect(restored?.status).toBe("pending")
    }),
  )

  it.effect("derives replay checkpoints and restart eligibility from durable rows", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })
      yield* record(store, "analyze", "ready")
      yield* record(store, "analyze", "running", { startedAt: 10, attempts: 1 })
      yield* record(store, "analyze", "completed", {
        completedAt: 20,
        attempts: 1,
        result: result("analyze", "completed"),
      })
      yield* record(store, "fix", "ready")
      yield* record(store, "fix", "running", { startedAt: 30, attempts: 1 })
      yield* record(store, "fix", "failed", { completedAt: 40, attempts: 1, error: "test failed" })
      yield* db
        .insert(SessionTaskEvidenceTable)
        .values({
          plan_id: planID,
          task_id: TaskPlan.TaskID.make("fix"),
          attempt: 1,
          type: "command",
          source: "tool",
          reference: "bun test",
          status: "failed",
          time_created: 41,
        })
        .run()

      const current = ReplayHistory.fingerprint({ head: "abc", branch: "dev", dirty: false, paths: [] })
      const snapshot = yield* store.replay({ sessionID, planID, projectID: "proj-1", current })
      const failed = snapshot?.checkpoints.find(
        (checkpoint) => checkpoint.taskID === "fix" && checkpoint.kind === "task_failed",
      )
      expect(failed).toBeDefined()
      expect(snapshot?.previews.find((entry) => entry.checkpointID === failed?.id)?.eligibility).toBe(
        "restart_eligible",
      )

      // Without a current fingerprint the same checkpoint is unverified, never automatically eligible.
      const unverified = yield* store.replay({ sessionID, planID, projectID: "proj-1" })
      expect(unverified?.previews.find((entry) => entry.checkpointID === failed?.id)?.eligibility).toBe(
        "external_state_unverified",
      )
    }),
  )

  it.effect("removes a plan and its tasks with the Session it belongs to", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const bus = yield* Bus.Service
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })

      yield* bus.publish(SessionEvent.Deleted, { sessionID })

      expect(yield* db.select().from(SessionTaskPlanTable).all()).toEqual([])
      expect(yield* db.select().from(SessionTaskTable).all()).toEqual([])
      expect(yield* db.select().from(SessionTaskEdgeTable).all()).toEqual([])
      expect(yield* db.select().from(SessionTable).all()).toEqual([])
    }),
  )

  it.effect("re-applies the migration journal without changing stored plans", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })

      // Additive migration on a forward-only journal: replaying it is a no-op, never a reset.
      yield* DatabaseMigration.applyOnly(db, migrations)
      yield* DatabaseMigration.applyOnly(db, migrations)

      expect(yield* db.select().from(SessionTaskPlanTable).all()).toHaveLength(1)
      expect(yield* db.select().from(SessionTaskTable).all()).toHaveLength(3)
      expect(yield* db.select().from(SessionTaskEdgeTable).all()).toHaveLength(2)
      const journal = yield* db.all<{ id: string }>(
        sql`SELECT id FROM ${sql.identifier("migration")} WHERE id = ${migration}`,
      )
      expect(journal).toEqual([{ id: migration }])
    }),
  )

  it.effect("derives verification from the evidence a plan recorded, not from a completion claim", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* TaskStore.Service
      // Every task states what makes it done, so the report has a criterion instead of the summary
      // the agent wrote about itself.
      yield* store.create({
        sessionID,
        plan: {
          id: planID,
          // The request clause is covered by the first task, so the report holds the three acceptance
          // criteria and nothing else; an uncovered clause would be reported instead of dropped.
          request: "Analyze the cache",
          tasks: [
            task("analyze", { description: "Analyze the cache", acceptance: "The cache behavior is described." }),
            task("fix", {
              dependencies: [dependency("analyze")],
              type: "implementation",
              access: "write",
              capabilities: ["read", "edit"],
              acceptance: "The fix is in place.",
            }),
            task("verify", {
              dependencies: [dependency("fix")],
              type: "verification",
              capabilities: ["read", "shell"],
              acceptance: "The tests pass.",
            }),
          ],
        },
      })

      yield* settle(store, "analyze", "completed", {
        result: { ...result("analyze", "completed"), evidence: [{ kind: "file", reference: "src/cache.ts" }] },
      })
      yield* settle(store, "fix", "completed", {
        result: { ...result("fix", "completed"), evidence: [{ kind: "file", reference: "src/cache.ts" }] },
      })
      // Only the verification task ran a check, and it recorded what the check actually produced: a
      // build and a test run are separate evidence, so one never stands in for the other.
      yield* settle(store, "verify", "completed", {
        result: {
          ...result("verify", "completed"),
          evidence: [
            { kind: "command", reference: "bun run build" },
            { kind: "command", reference: "bun test" },
            { kind: "e2e_test", reference: "packages/core/test/task-store.test.ts" },
          ],
        },
      })

      const report = yield* store.verification({ sessionID, planID })
      const statusOf = (id: string) => report?.checks.find((check) => check.id === id)?.status
      expect(report?.requirements.map((requirement) => requirement.text)).toEqual([
        "The cache behavior is described.",
        "The fix is in place.",
        "The tests pass.",
      ])
      expect(statusOf("check-tests")).toBe("passed")
      expect(statusOf("check-build")).toBe("passed")
      expect(report?.coverage).toEqual({ total: 3, verified: 3, failed: 0, not_run: 0 })
      expect(report?.decision).toBe("verified")
    }),
  )

  it.effect("turns a durable failure into an investigation with one bounded correction", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* TaskStore.Service
      yield* store.create({ sessionID, plan: plan() })

      yield* settle(store, "analyze", "completed", {
        result: { ...result("analyze", "completed"), evidence: [{ kind: "file", reference: "src/cache.ts" }] },
      })
      yield* settle(store, "fix", "failed", {
        error: "Cannot find module 'left-pad' imported from src/cache.ts",
        result: {
          ...result("fix", "failed"),
          error: "Cannot find module 'left-pad' imported from src/cache.ts",
          evidence: [
            { kind: "file", reference: "src/cache.ts" },
            { kind: "command", reference: "bun run build", status: "failed" },
          ],
        },
      })

      const report = yield* store.investigations({ sessionID, planID })
      // The failed task and the requirement it left unproven are reported separately, and a failure
      // the investigation could not classify never becomes an approved correction.
      expect(report?.investigations.filter((entry) => entry.category === "dependency")).toHaveLength(1)
      const investigation = report?.investigations.find((entry) => entry.category === "dependency")
      expect(String(investigation?.taskID)).toBe("fix")
      expect(investigation?.status).toBe("fix_proposed")
      expect(investigation?.proposal?.files).toEqual(["src/cache.ts"])
      expect(investigation?.corrections).toHaveLength(1)
      // Reading the same failure again is the same issue, not a new one to retry.
      const again = yield* store.investigations({ sessionID, planID })
      expect(again?.investigations.map((entry) => entry.id)).toEqual(
        report?.investigations.map((entry) => entry.id),
      )

      // The failure is also visible to self-review, which names the task a correction may rerun.
      const verification = yield* store.verification({ sessionID, planID })
      expect(verification?.decision).toBe("failed")
      expect(verification?.corrections).toHaveLength(1)
      expect(String(VerificationReport.correctionTarget(verification!))).toBe("fix")
    }),
  )
})
