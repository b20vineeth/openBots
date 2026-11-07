import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Global } from "@openbots/util/global"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskResult } from "@openbots/schema/task-result"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { Project } from "@openbots/core/project"
import { ProjectTable } from "@openbots/core/project/sql"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { SessionProjector } from "@openbots/core/session/projector"
import {
  SessionTable,
  SessionTaskAttemptTable,
  SessionTaskEvidenceTable,
  SessionTaskTimelineTable,
} from "@openbots/core/session/sql"
import { TaskStore } from "@openbots/core/session/task-store"
import { TaskHistoryReport } from "@openbots/core/session/task-history"
import { testEffect } from "./lib/effect"

const it = testEffect(
  AppNodeBuilder.build(
    LayerNode.group([Global.node, Database.node, Bus.node, SessionProjector.node, TaskStore.node]),
    [Bus.node.replace(Bus.configured({ persist: true }))],
  ),
)

const sessionID = Session.ID.make("ses_task_history")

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
        slug: "task-history",
        directory: "/project",
        title: "Task history",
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

const planOf = (id: string, tasks: readonly TaskPlan.Task[]): TaskPlan.Plan => ({
  id: TaskPlan.ID.make(id),
  request: "Fix the cache and prove it.",
  tasks,
})

const resultOf = (
  planID: TaskPlan.ID,
  taskID: string,
  status: TaskResult.Status,
  extra: Partial<TaskResult.Result> = {},
): TaskResult.Result => ({
  planID,
  taskID: TaskPlan.TaskID.make(taskID),
  agent: Agent.ID.make("build"),
  status,
  summary: `${taskID} settled`,
  evidence: [],
  changedFiles: [],
  warnings: [],
  conflicts: [],
  ...extra,
})

const record = (
  store: TaskStore.Interface,
  planID: TaskPlan.ID,
  taskID: string,
  status: TaskPlan.Status,
  extra: Partial<TaskStore.Change> = {},
) =>
  store.record({
    sessionID,
    change: { planID, taskID: TaskPlan.TaskID.make(taskID), status, ...extra },
  })

describe("TaskStore.history", () => {
  it.effect("persists the plan timeline, the attempt and the evidence it reported", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      const planID = TaskPlan.ID.make("plan_timeline")
      yield* store.create({
        sessionID,
        plan: planOf(planID, [task("analyze", { acceptance: "The cause is named." }), task("fix")]),
      })

      yield* record(store, planID, "analyze", "ready")
      yield* record(store, planID, "analyze", "running", { attempts: 1, startedAt: 10 })
      const completed = {
        attempts: 1,
        completedAt: 20,
        taskSessionID: Session.ID.make("ses_child"),
        result: resultOf(planID, "analyze", "completed", {
          evidence: [
            { kind: "command", reference: "bun test" },
            { kind: "session", reference: "ses_child" },
          ],
          changedFiles: ["src/cache.ts"],
        }),
      } as const
      yield* record(store, planID, "analyze", "completed", completed)
      // A re-delivered completion must not duplicate the attempt or its evidence.
      yield* record(store, planID, "analyze", "completed", completed)

      const history = yield* store.history({ sessionID, planID })
      expect(history).toBeDefined()
      // The plan is unfinished, so it is blocked rather than decided either way.
      expect(history?.completion.decision).toBe("BLOCKED")
      expect(history?.verification.map((entry) => `${entry.taskID}:${entry.status}`)).toEqual([
        "analyze:passed",
        "fix:not_required",
      ])
      expect(history?.attempts).toHaveLength(1)
      expect(history?.attempts[0]).toMatchObject({
        taskID: "analyze",
        attempt: 1,
        status: "completed",
        startedAt: 10,
        completedAt: 20,
        verification: "passed",
      })
      expect(history?.evidence.map((item) => item.type).toSorted()).toEqual([
        "command",
        "file_changed",
        "session",
      ])
      // The order a reader sees is the order things happened, not the order they were queried.
      const kinds = (history?.timeline ?? []).map((line) => line.kind)
      expect(kinds.slice(0, 5)).toEqual([
        "plan_created",
        "task_created",
        "task_created",
        "task_ready",
        "task_started",
      ])
      expect(kinds).toContain("task_completed")
      expect(history?.timeline.every((line) => line.planID === planID)).toBe(true)
      expect(yield* db.select().from(SessionTaskAttemptTable).all()).toHaveLength(1)
      expect(yield* db.select().from(SessionTaskEvidenceTable).all().pipe(Effect.map((rows) => rows.length))).toBe(3)
    }),
  )

  it.effect("keeps a failed attempt after the retry succeeds", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* TaskStore.Service
      const planID = TaskPlan.ID.make("plan_retry")
      yield* store.create({
        sessionID,
        plan: planOf(planID, [task("fix", { acceptance: "Tests pass." })]),
      })

      yield* record(store, planID, "fix", "ready")
      yield* record(store, planID, "fix", "running", { attempts: 1, startedAt: 10 })
      yield* record(store, planID, "fix", "failed", { attempts: 1, completedAt: 20, error: "TypeError: boom" })
      // Retrying opens a second attempt; the first one is history, not a row to overwrite.
      yield* record(store, planID, "fix", "ready", { attempts: 1 })
      yield* record(store, planID, "fix", "running", { attempts: 2, startedAt: 30 })
      yield* record(store, planID, "fix", "completed", {
        attempts: 2,
        completedAt: 40,
        result: resultOf(planID, "fix", "completed", {
          evidence: [{ kind: "command", reference: "bun test" }],
        }),
      })

      const history = yield* store.history({ sessionID, planID })
      expect(history?.attempts.map((attempt) => [attempt.attempt, attempt.status, attempt.error ?? ""])).toEqual([
        [1, "failed", "TypeError: boom"],
        [2, "completed", ""],
      ])
      expect(history?.completion.decision).toBe("GO")
      expect(history?.verification[0]?.status).toBe("passed")
    }),
  )

  it.effect("returns only the plan it was asked for", () =>
    Effect.gen(function* () {
      yield* seed()
      const store = yield* TaskStore.Service
      const first = TaskPlan.ID.make("plan_first")
      const second = TaskPlan.ID.make("plan_second")
      yield* store.create({ sessionID, plan: planOf(first, [task("a")]) })
      yield* store.create({ sessionID, plan: planOf(second, [task("b")]) })

      yield* record(store, first, "a", "ready")
      yield* record(store, second, "b", "ready")

      const history = yield* store.history({ sessionID, planID: second })
      expect(history?.timeline.map((line) => line.kind)).toContain("task_ready")
      expect(history?.timeline.every((line) => line.planID === second)).toBe(true)
      expect(history?.timeline.every((line) => line.taskID !== TaskPlan.TaskID.make("a"))).toBe(true)
      expect(yield* store.history({ sessionID, planID: TaskPlan.ID.make("plan_missing") })).toBeUndefined()
    }),
  )

  it.effect("exports the persisted history in both formats", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      const planID = TaskPlan.ID.make("plan_export")
      yield* store.create({
        sessionID,
        plan: planOf(planID, [task("fix", { type: "implementation", access: "write", acceptance: "Tests pass." })]),
      })
      yield* record(store, planID, "fix", "ready")
      yield* record(store, planID, "fix", "running", { attempts: 1, startedAt: 10 })
      yield* record(store, planID, "fix", "completed", {
        attempts: 1,
        completedAt: 20,
        result: resultOf(planID, "fix", "completed", {
          evidence: [{ kind: "command", reference: "bun test" }],
        }),
      })

      const stored = yield* store.stored({ sessionID, planID })
      const history = yield* store.history({ sessionID, planID })
      expect(stored).toBeDefined()
      expect(history).toBeDefined()

      const input = { plan: stored!.plan, state: { tasks: stored!.tasks }, evidence: history!.evidence }
      const markdown = TaskHistoryReport.render(input, history!.attempts, history!.completion)
      expect(markdown).toContain("Decision: **GO**")
      expect(markdown).toContain("## Attempts")
      expect(markdown).toContain("fix attempt 1 — completed")
      expect(JSON.parse(TaskHistoryReport.json(history!))).toMatchObject({ planID, completion: { decision: "GO" } })

      // Evidence is scoped to the plan whose history read it.
      const rows = yield* db.select().from(SessionTaskTimelineTable).all()
      expect(rows.every((row) => row.plan_id === planID)).toBe(true)
    }),
  )

  it.effect("persists a Playwright run as attempt-scoped e2e evidence", () =>
    Effect.gen(function* () {
      const db = yield* seed()
      const store = yield* TaskStore.Service
      const planID = TaskPlan.ID.make("plan_e2e")
      const run = (name: string) => `.openbots/playwright/runs/${name}/execution.json`
      yield* store.create({
        sessionID,
        plan: planOf(planID, [
          task("e2e", { type: "verification", capabilities: ["read", "shell"], acceptance: "The login spec passes." }),
        ]),
      })

      yield* record(store, planID, "e2e", "ready")
      yield* record(store, planID, "e2e", "running", { attempts: 1, startedAt: 10 })
      const failed = resultOf(planID, "e2e", "completed", {
        evidence: [
          {
            kind: "e2e_test",
            reference: run("exec_failed"),
            note: "failed, 3/4 passed, 1 failed, 0 skipped, 2 artifacts",
            status: "failed",
          },
        ],
      })
      yield* record(store, planID, "e2e", "completed", { attempts: 1, completedAt: 20, result: failed })
      // A re-delivered completion is one run, not two.
      yield* record(store, planID, "e2e", "completed", { attempts: 1, completedAt: 20, result: failed })

      const rows = (yield* db.select().from(SessionTaskEvidenceTable).all()).filter(
        (row) => row.type === "e2e_test",
      )
      expect(rows).toHaveLength(1)
      expect(rows[0]).toMatchObject({
        plan_id: planID,
        task_id: TaskPlan.TaskID.make("e2e"),
        attempt: 1,
        reference: run("exec_failed"),
        status: "failed",
      })

      // OB-70 reads the persisted run as a failed mandatory test, not as an agent's claim.
      const before = yield* store.verification({ sessionID, planID })
      expect(before?.checks.find((check) => check.id === "check-tests")?.status).toBe("failed")
      expect(before?.checks.find((check) => check.id === "check-tests")?.evidence).toBe(run("exec_failed"))

      // The retry opens a second attempt; the failed run stays in the history.
      yield* record(store, planID, "e2e", "ready", { attempts: 1 })
      yield* record(store, planID, "e2e", "running", { attempts: 2, startedAt: 30 })
      yield* record(store, planID, "e2e", "completed", {
        attempts: 2,
        completedAt: 40,
        result: resultOf(planID, "e2e", "completed", {
          evidence: [
            { kind: "e2e_test", reference: run("exec_passed"), note: "passed, 4/4 passed", status: "recorded" },
          ],
        }),
      })

      const history = yield* store.history({ sessionID, planID })
      expect(
        (history?.evidence ?? [])
          .filter((item) => item.type === "e2e_test")
          .map((item) => [item.reference, item.attempt, item.status]),
      ).toEqual([
        [run("exec_failed"), 1, "failed"],
        [run("exec_passed"), 2, "recorded"],
      ])

      // Only the current attempt decides, so the retry can pass without erasing the failure.
      const after = yield* store.verification({ sessionID, planID })
      expect(after?.checks.find((check) => check.id === "check-tests")?.status).toBe("passed")
      expect(after?.checks.find((check) => check.id === "check-tests")?.evidence).toBe(run("exec_passed"))

      // Evidence never leaks into another plan of the same Session.
      const other = TaskPlan.ID.make("plan_e2e_other")
      yield* store.create({ sessionID, plan: planOf(other, [task("e2e")]) })
      expect((yield* store.history({ sessionID, planID: other }))?.evidence).toEqual([])
    }),
  )
})
