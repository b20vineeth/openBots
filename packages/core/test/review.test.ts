import { describe, expect, test } from "bun:test"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskVerification } from "@openbots/schema/task-verification"
import { ReviewReport } from "../src/session/review.js"

const planID = TaskPlan.ID.make("plan_review")
const taskID = (value: string) => TaskPlan.TaskID.make(value)
const agent = "build" as TaskPlan.Task["agent"]

const task = (id: string, overrides: Partial<TaskPlan.Task> = {}): TaskPlan.Task => ({
  id: taskID(id),
  description: `Task ${id}`,
  objective: `Complete ${id}.`,
  type: "implementation",
  agent,
  capabilities: ["read", "edit"],
  dependencies: [],
  expectedOutput: "The change is applied.",
  acceptance: `${id} works.`,
  status: "completed",
  access: "write",
  ...overrides,
})

const check = (overrides: Partial<TaskVerification.Check> = {}): TaskVerification.Check => ({
  planID,
  id: "check-1",
  method: "acceptance",
  requirementID: "req-t1",
  taskID: taskID("t1"),
  expected: "The change works.",
  status: "passed",
  mandatory: true,
  at: 1,
  ...overrides,
})

const verification = (overrides: Partial<TaskVerification.Report> = {}): TaskVerification.Report => ({
  planID,
  requirements: [],
  checks: [check()],
  findings: [],
  corrections: [],
  coverage: { total: 1, verified: 1, failed: 0, not_run: 0 },
  decision: "verified",
  reasons: [],
  reviewedAt: 1,
  ...overrides,
})

describe("independent review", () => {
  test("passes a verified implementation that leaves no finding", () => {
    const report = ReviewReport.assess({
      plan: { id: planID, request: "Implement it", tasks: [task("t1")] },
      verification: verification(),
      attempts: [],
      changedFiles: ["src/profile.ts"],
      scope: ["src"],
      reviewer: "review-agent",
      at: 5,
    })

    expect(report.decision).toBe("passed")
    expect(report.findings).toEqual([])
    expect(report.reviewer).toBe("review-agent")
    expect(ReviewReport.render(report)).toContain("No finding was recorded")
  })

  test("a failed security check is critical and blocks the review", () => {
    const report = ReviewReport.assess({
      plan: { id: planID, request: "Implement it", tasks: [task("t1")] },
      verification: verification({
        checks: [check({ method: "security", requirementID: undefined, status: "failed", actual: "auth bypass" })],
      }),
    })

    expect(report.findings[0]?.severity).toBe("critical")
    expect(report.findings[0]?.area).toBe("security")
    expect(report.decision).toBe("failed")
  })

  test("a requirement that failed or never ran is a high finding", () => {
    const failed = ReviewReport.assess({
      plan: { id: planID, request: "Implement it", tasks: [task("t1")] },
      verification: verification({ checks: [check({ status: "failed" })], decision: "failed" }),
    })
    const skipped = ReviewReport.assess({
      plan: { id: planID, request: "Implement it", tasks: [task("t1")] },
      verification: verification({ checks: [check({ status: "not_run" })], decision: "blocked" }),
    })

    expect(failed.findings.map((finding) => finding.severity)).toEqual(["high"])
    expect(skipped.findings.map((finding) => finding.severity)).toEqual(["high"])
    expect(skipped.findings[0]?.description).toContain("did not run")
  })

  test("a correction with no regression test is reported, not blocking", () => {
    const report = ReviewReport.assess({
      plan: { id: planID, request: "Implement it", tasks: [task("t1")] },
      verification: verification(),
      attempts: [
        {
          attempt: 1,
          fingerprint: "abc12345",
          category: "compilation",
          changedFiles: ["src/profile.ts"],
          build: "failed",
          test: "not_run",
          at: 1,
        },
      ],
    })

    expect(report.findings.map((finding) => finding.area)).toContain("test_coverage")
    expect(report.decision).toBe("passed")
  })

  test("a correction that recorded a regression test clears the test-coverage finding", () => {
    const report = ReviewReport.assess({
      plan: { id: planID, request: "Implement it", tasks: [task("t1")] },
      verification: verification(),
      attempts: [
        {
          attempt: 1,
          fingerprint: "abc12345",
          category: "compilation",
          changedFiles: ["src/profile.ts", "src/profile.test.ts"],
          regressionTest: "src/profile.test.ts",
          build: "failed",
          test: "not_run",
          at: 1,
        },
      ],
    })

    expect(report.findings.map((finding) => finding.area)).not.toContain("test_coverage")
  })

  test("a changed file outside the declared scope is reported as unrelated", () => {
    const report = ReviewReport.assess({
      plan: { id: planID, request: "Implement it", tasks: [task("t1")] },
      verification: verification(),
      changedFiles: ["src/profile.ts", "packages/other/index.ts"],
      scope: ["src"],
    })

    const unrelated = report.findings.find((finding) => finding.area === "unrelated_change")
    expect(unrelated?.severity).toBe("medium")
    expect(unrelated?.location).toBe("packages/other/index.ts")
  })

  test("a blocked verification makes the review blocked rather than passed", () => {
    const report = ReviewReport.assess({
      plan: { id: planID, request: "Implement it", tasks: [task("t1")] },
      verification: verification({ checks: [], decision: "blocked" }),
    })

    expect(report.decision).toBe("blocked")
  })

  test("the reporter never renders an unredacted credential", () => {
    const report = ReviewReport.assess({
      plan: { id: planID, request: "Implement it", tasks: [task("t1")] },
      verification: verification({
        checks: [check({ status: "failed", actual: "token=sk-live-0123456789abcdefghij" })],
      }),
      at: 1,
    })

    expect(ReviewReport.render(report)).not.toContain("sk-live-0123456789abcdefghij")
  })
})
