import { describe, expect, test } from "bun:test"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskVerification } from "@openbots/schema/task-verification"
import { correctionTarget } from "../src/session/verification.js"

const planID = TaskPlan.ID.make("plan_correction")
const taskID = (value: string) => TaskPlan.TaskID.make(value)

const check = (overrides: Partial<TaskVerification.Check> = {}): TaskVerification.Check => ({
  planID,
  id: "check-t1",
  method: "acceptance",
  requirementID: "req-t1",
  taskID: taskID("t1"),
  expected: "The task works.",
  status: "failed",
  mandatory: true,
  at: 1,
  ...overrides,
})

const report = (overrides: Partial<TaskVerification.Report> = {}): TaskVerification.Report => ({
  planID,
  requirements: [],
  checks: [check()],
  findings: [],
  corrections: [
    {
      planID,
      attempt: 1,
      requirementID: "req-t1",
      taskID: taskID("t1"),
      action: "Correct the failed requirement.",
      status: "requested",
      at: 1,
    },
  ],
  coverage: { total: 1, verified: 0, failed: 1, not_run: 0 },
  decision: "failed",
  reasons: ["1 check failed."],
  reviewedAt: 1,
  ...overrides,
})

describe("verification correction target", () => {
  test("uses the correction the report requested", () => {
    expect(correctionTarget(report())).toBe(taskID("t1"))
  })

  test("falls back to a failed mandatory check when no correction names a task", () => {
    expect(correctionTarget(report({ corrections: [] }))).toBe(taskID("t1"))
  })

  test("never retries a task whose mandatory checks passed", () => {
    const reportPassed = report({ checks: [check({ status: "passed" })], corrections: [] })
    expect(correctionTarget(reportPassed)).toBeUndefined()
    expect(correctionTarget(reportPassed, taskID("t1"))).toBeUndefined()
  })

  test("an explicit task is accepted only when its own check failed", () => {
    expect(correctionTarget(report(), taskID("t1"))).toBe(taskID("t1"))
    expect(correctionTarget(report(), taskID("t2"))).toBeUndefined()
  })
})
