import { describe, expect, it } from "bun:test"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskHistory } from "@openbots/schema/task-history"
import type { TaskResult } from "@openbots/schema/task-result"
import type { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { TaskHistoryReport } from "@openbots/core/session/task-history"

const planID = TaskPlan.ID.make("plan_report")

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

const stateOf = (
  value: TaskPlan.Task,
  status: TaskPlan.Status,
  result?: TaskResult.Result,
): TaskScheduler.TaskState => ({
  task: value,
  status,
  mutation: TaskPlan.mutation(value),
  ...(result === undefined ? {} : { result }),
})

const evidence = (
  taskID: string,
  type: TaskHistory.EvidenceType,
  reference: string,
  overrides: Partial<TaskHistory.Evidence> = {},
): TaskHistory.Evidence => ({
  planID,
  taskID: TaskPlan.TaskID.make(taskID),
  type,
  source: "build",
  reference,
  status: "recorded",
  timeCreated: 1,
  ...overrides,
})

const plan = (tasks: readonly TaskPlan.Task[]) => ({ id: planID, request: "Ship the feature.", tasks })

describe("TaskHistoryReport.verificationOf", () => {
  it("does not call a finished task verified without proof", () => {
    const value = task("fix", { type: "implementation", access: "write", acceptance: "Tests pass." })
    const verification = TaskHistoryReport.verificationOf(
      planID,
      value,
      stateOf(value, "completed"),
      [],
    )

    expect(verification).toMatchObject({ planID, taskID: "fix", status: "blocked", evidence: 0 })
    expect(verification.detail).toBe("No evidence recorded for: Tests pass.")
  })

  it("accepts the answer itself as proof for read-only work", () => {
    const value = task("analyze", { acceptance: "The cause is named." })
    const result: TaskResult.Result = {
      planID,
      taskID: value.id,
      agent: value.agent,
      status: "completed",
      summary: "The cache key ignored the tenant.",
      evidence: [],
      changedFiles: [],
      warnings: [],
      conflicts: [],
    }

    expect(TaskHistoryReport.verificationOf(planID, value, stateOf(value, "completed", result), [])).toMatchObject({
      status: "passed",
      detail: "The cause is named.",
    })
  })

  it("passes only when a recorded pointer backs the criterion", () => {
    const value = task("fix", { type: "implementation", access: "write", acceptance: "Tests pass." })
    expect(
      TaskHistoryReport.verificationOf(planID, value, stateOf(value, "completed"), [
        evidence("fix", "unit_test", "bun test"),
      ]),
    ).toMatchObject({ status: "passed", evidence: 1 })
    expect(
      TaskHistoryReport.verificationOf(planID, value, stateOf(value, "completed"), [
        evidence("fix", "unit_test", "bun test", { status: "failed" }),
      ]),
    ).toMatchObject({ status: "failed" })
  })

  it("reports a failed task as never verified", () => {
    const value = task("fix", { type: "implementation", access: "write", acceptance: "Tests pass." })
    expect(
      TaskHistoryReport.verificationOf(planID, value, stateOf(value, "failed"), [
        evidence("fix", "unit_test", "bun test"),
      ]),
    ).toMatchObject({ status: "not_run" })
  })

  it("keeps verification pending while the task still runs", () => {
    const value = task("fix", { acceptance: "Tests pass." })
    expect(TaskHistoryReport.verificationOf(planID, value, stateOf(value, "running"), [])).toMatchObject({
      status: "running",
    })
  })

  it("does not require verification when the plan stated no criterion", () => {
    const value = task("fix")
    expect(TaskHistoryReport.verificationOf(planID, value, stateOf(value, "completed"), [])).toMatchObject({
      status: "not_required",
    })
  })
})

describe("TaskHistoryReport.completion", () => {
  it("is GO only when every task completed with evidence", () => {
    const tasks = [
      task("analyze", { acceptance: "The cause is named." }),
      task("fix", { type: "implementation", access: "write", acceptance: "Tests pass." }),
    ]
    const report = TaskHistoryReport.completion({
      plan: plan(tasks),
      state: {
        tasks: [
          stateOf(tasks[0]!, "completed", {
            planID,
            taskID: tasks[0]!.id,
            agent: tasks[0]!.agent,
            status: "completed",
            summary: "The cache key ignored the tenant.",
            evidence: [],
            changedFiles: [],
            warnings: [],
            conflicts: [],
          }),
          stateOf(tasks[1]!, "completed"),
        ],
      },
      evidence: [evidence("fix", "unit_test", "bun test")],
    })

    expect(report).toMatchObject({
      planID,
      decision: "GO",
      tasks: { total: 2, completed: 2, failed: 0, blocked: 0, cancelled: 0, pending: 0 },
      verification: { passed: 2, failed: 0, not_run: 0 },
    })
  })

  it("is NO-GO when one verified task has no proof", () => {
    const tasks = [task("fix", { type: "implementation", access: "write", acceptance: "Tests pass." })]
    const report = TaskHistoryReport.completion({
      plan: plan(tasks),
      state: { tasks: [stateOf(tasks[0]!, "completed")] },
      evidence: [],
    })

    expect(report.decision).toBe("NO-GO")
    expect(report.reasons).toContain("1 task have no passing verification.")
    expect(report.verification).toEqual({ passed: 0, failed: 1, not_run: 0 })
  })

  it("is NO-GO when a task failed even if the rest look fine", () => {
    const tasks = [task("fix"), task("verify")]
    const report = TaskHistoryReport.completion({
      plan: plan(tasks),
      state: { tasks: [stateOf(tasks[0]!, "completed"), stateOf(tasks[1]!, "failed")] },
      evidence: [],
    })

    expect(report.decision).toBe("NO-GO")
    expect(report.tasks.failed).toBe(1)
  })

  it("is CANCELLED when nothing completed", () => {
    const tasks = [task("a"), task("b")]
    const report = TaskHistoryReport.completion({
      plan: plan(tasks),
      state: { tasks: [stateOf(tasks[0]!, "cancelled"), stateOf(tasks[1]!, "skipped")] },
      evidence: [],
    })

    expect(report.decision).toBe("CANCELLED")
    expect(report.tasks.cancelled).toBe(1)
    expect(report.tasks.blocked).toBe(1)
  })

  it("is BLOCKED while work is still owed", () => {
    const tasks = [task("a"), task("b", { dependencies: [TaskPlan.TaskID.make("a")] })]
    const report = TaskHistoryReport.completion({
      plan: plan(tasks),
      state: { tasks: [stateOf(tasks[0]!, "completed"), stateOf(tasks[1]!, "pending")] },
      evidence: [],
    })

    expect(report.decision).toBe("BLOCKED")
    expect(report.reasons).toContain("1 task had not finished.")
  })

  it("counts changed and created files from evidence, without duplication", () => {
    const tasks = [task("fix", { type: "implementation", access: "write" })]
    const report = TaskHistoryReport.completion({
      plan: plan(tasks),
      state: { tasks: [stateOf(tasks[0]!, "completed")] },
      evidence: [
        evidence("fix", "file_changed", "src/a.ts"),
        evidence("fix", "file_changed", "src/a.ts"),
        evidence("fix", "file_created", "src/b.ts"),
      ],
    })

    expect(report.changes).toEqual({ modified: 1, created: 1 })
  })
})

describe("TaskHistoryReport.gitSteps", () => {
  it("claims only the steps evidence proves", () => {
    const input = {
      plan: plan([task("fix")]),
      state: { tasks: [stateOf(task("fix"), "completed")] },
      evidence: [evidence("fix", "pull_request", "https://github.com/o/r/pull/7")],
    }
    const steps = TaskHistoryReport.gitSteps(input)
    const state = (name: TaskHistory.GitStepName) => steps.find((step) => step.name === name)?.state

    expect(state("pull_request")).toBe("pass")
    // A pull request existing is not a merge, and no CI result is not a pass.
    expect(state("merge")).toBe("not_run")
    expect(state("ci")).toBe("not_run")
    expect(state("push")).toBe("not_run")
  })

  it("reports a failed check as a failed step", () => {
    const input = {
      plan: plan([task("fix")]),
      state: { tasks: [stateOf(task("fix"), "completed")] },
      evidence: [evidence("fix", "ci", "checks/42", { status: "failed" })],
    }
    expect(TaskHistoryReport.gitSteps(input).find((step) => step.name === "ci")).toMatchObject({
      state: "fail",
      detail: "checks/42",
    })
  })

  it("makes the decision NO-GO when a git step failed", () => {
    const tasks = [task("fix")]
    const report = TaskHistoryReport.completion({
      plan: plan(tasks),
      state: { tasks: [stateOf(tasks[0]!, "completed")] },
      evidence: [evidence("fix", "ci", "checks/42", { status: "failed" })],
    })
    expect(report.decision).toBe("NO-GO")
    expect(report.reasons).toContain("Git step failed: ci.")
  })
})

describe("TaskHistoryReport export", () => {
  const tasks = [task("fix", { type: "implementation", access: "write", acceptance: "Tests pass." })]
  const input = {
    plan: { id: planID, request: "Ship the token sk-live0123456789abcdefghij safely.", tasks },
    state: { tasks: [stateOf(tasks[0]!, "completed")] },
    evidence: [
      evidence("fix", "unit_test", "curl -H 'Authorization: Bearer sk-live0123456789abcdefghij'"),
    ],
  }

  it("renders a markdown report with the decision and no secret", () => {
    const completion = TaskHistoryReport.completion(input)
    const text = TaskHistoryReport.render(
      input,
      [
        {
          planID,
          taskID: tasks[0]!.id,
          attempt: 1,
          agent: Agent.ID.make("build"),
          status: "completed",
          verification: "passed",
        },
      ],
      completion,
    )

    expect(text).toContain("Decision: **GO**")
    expect(text).toContain("## Attempts")
    expect(text).toContain("fix attempt 1 — completed")
    expect(text).toContain("## Git")
    expect(text).not.toContain("sk-live0123456789abcdefghij")
    expect(text).toContain("[redacted]")
  })

  it("exports JSON that parses back to the same history", () => {
    const history: TaskHistory.History = {
      planID,
      attempts: [],
      timeline: [],
      evidence: input.evidence,
      verification: [
        { planID, taskID: tasks[0]!.id, status: "passed", detail: "Tests pass.", evidence: 1 },
      ],
      completion: TaskHistoryReport.completion(input),
    }
    expect(JSON.parse(TaskHistoryReport.json(history))).toEqual(history)
  })
})
