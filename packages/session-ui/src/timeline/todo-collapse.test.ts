import { describe, expect, test } from "bun:test"
import {
  collapsesWhenSettled,
  planSettled,
  planStatus,
  type PlanView,
  type Status,
  type VerificationReportView,
} from "./task-panel-model"

const plan = (statuses: readonly Status[], id = "plan_a"): PlanView => ({
  id,
  request: "Create the employee API.",
  status: "completed",
  paused: false,
  createdAt: 1,
  revision: 1,
  revisions: [],
  tasks: statuses.map((status, index) => ({
    id: `task_${index + 1}`,
    description: `Task ${index + 1}`,
    objective: `Do task ${index + 1}`,
    agent: "build",
    access: "write",
    status,
    dependencies: [],
    attempts: status === "pending" ? 0 : 1,
    priority: index,
    controls: [],
  })),
})

const report = (decision: string): VerificationReportView => ({
  requirements: [],
  checks: [],
  findings: [],
  corrections: [],
  coverage: { total: 1, verified: 0, failed: 0, not_run: 1 },
  decision,
  reasons: [],
  reviewedAt: 2,
})

describe("to-do checklist collapse", () => {
  test("a settled plan folds away without a reader choice", () => {
    expect(collapsesWhenSettled(plan(["completed", "completed"]), [])).toBe(true)
  })

  test("a plan that arrives already settled is folded, so a reload leaves no stack of finished lists", () => {
    // The regression: collapse used to require this panel to have watched the plan unsettled first,
    // so reopening a conversation left every finished checklist expanded.
    expect(collapsesWhenSettled(plan(["completed", "skipped"]), [])).toBe(true)
  })

  test("an explicit expansion outranks the automatic collapse", () => {
    expect(collapsesWhenSettled(plan(["completed"]), ["plan_a"])).toBe(false)
  })

  test("an unfinished plan stays open", () => {
    expect(collapsesWhenSettled(plan(["pending", "running"]), [])).toBe(false)
    expect(collapsesWhenSettled(plan(["completed", "failed"]), [])).toBe(false)
  })

  test("a plan with no tasks has nothing to fold", () => {
    expect(planSettled(plan([]))).toBe(false)
    expect(collapsesWhenSettled(plan([]), [])).toBe(false)
  })

  test("only this plan's choice affects its own collapse", () => {
    expect(collapsesWhenSettled(plan(["completed"], "plan_b"), ["plan_a"])).toBe(true)
  })
})

describe("to-do verification headline", () => {
  test("incomplete verification reads as needs verification, never as a failure", () => {
    const status = planStatus(plan(["completed"]), report("partial"))

    expect(status).toEqual({ label: "Needs verification", tone: "warning" })
  })

  test("a failed verification stays distinct from a pending one", () => {
    expect(planStatus(plan(["completed"]), report("failed"))).toEqual({
      label: "Verification failed",
      tone: "danger",
    })
  })

  test("a verified plan completes, and a report still loading does not warn", () => {
    expect(planStatus(plan(["completed"]), report("verified"))).toEqual({ label: "Completed", tone: "success" })
    expect(planStatus(plan(["completed"]), undefined)).toEqual({ label: "Completed", tone: "success" })
  })

  test("a finished plan with no verification report is not claimed as verified", () => {
    // Without a report the headline stays Completed; the warning appears only when a report proves
    // verification is incomplete, so a running plan never flickers to a warning while it loads.
    expect(planStatus(plan(["running"]), report("partial"))).toEqual({ label: "Running", tone: "progress" })
  })
})
