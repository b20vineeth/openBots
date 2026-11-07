import { describe, expect, test } from "bun:test"
import { TaskScheduler } from "@openbots/core/session/task-scheduler"
import { PlanSummary } from "@openbots/core/session/plan-summary"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskResult } from "@openbots/schema/task-result"

const planID = TaskPlan.ID.make("plan_verification")
const agent = Agent.ID.make("build")
const id = (value: string) => TaskPlan.TaskID.make(value)

const task = (value: string): TaskPlan.Task => ({
  id: id(value),
  description: `Task ${value}`,
  objective: `Complete ${value}`,
  type: "implementation",
  agent,
  capabilities: ["read", "edit"],
  dependencies: [],
  expectedOutput: "The change applied.",
  acceptance: "The change is applied and the affected checks pass.",
  status: "completed",
  access: "write",
})

const result = (evidence: TaskResult.Result["evidence"]): TaskResult.Result => ({
  planID,
  taskID: id("change"),
  agent,
  status: "completed",
  summary: "Changed the endpoint.",
  evidence,
  changedFiles: evidence.length === 0 ? [] : ["src/api.ts"],
  warnings: [],
  conflicts: [],
})

const state = (evidence: TaskResult.Result["evidence"]): TaskScheduler.PlanState => ({
  state: "completed",
  planID,
  tasks: [
    {
      task: task("change"),
      status: "completed",
      mutation: "write",
      result: result(evidence),
      startedAt: 0,
      completedAt: 1_000,
    },
  ],
  conflicts: [],
  startedAt: 0,
  completedAt: 1_000,
  paused: false,
})

describe("task acceptance", () => {
  test("a completed task with no evidence fails its own acceptance check", () => {
    const report = PlanSummary.aggregate({ plan: { id: planID, request: "Change it", tasks: [task("change")] }, state: state([]) })

    const check = report.verification.find((entry) => entry.name === "acceptance")
    expect(check).toMatchObject({ state: "failed", task: id("change") })
    expect(check?.detail).toContain("No evidence recorded")
    // The reader must not be told the plan fully succeeded while a check failed.
    expect(report.unresolved.some((line) => line.includes("Verification acceptance failed"))).toBe(true)
    expect(report.entries[0]?.unverified).toBe("It was an implementation task but reported no changed files.")
  })

  test("evidence makes the acceptance check pass", () => {
    const report = PlanSummary.aggregate({
      plan: { id: planID, request: "Change it", tasks: [task("change")] },
      state: state([{ kind: "file", reference: "src/api.ts" }]),
    })

    expect(report.verification.find((entry) => entry.name === "acceptance")).toMatchObject({
      state: "verified",
      task: id("change"),
    })
    expect(report.entries[0]?.verified).toBe(true)
  })

  test("a plan without acceptance criteria makes no acceptance claim", () => {
    const bare = { ...task("change"), acceptance: undefined }
    const report = PlanSummary.aggregate({
      plan: { id: planID, request: "Change it", tasks: [bare] },
      state: { ...state([]), tasks: [{ ...state([]).tasks[0]!, task: bare }] },
    })

    expect(report.verification.some((entry) => entry.name === "acceptance")).toBe(false)
  })
})
