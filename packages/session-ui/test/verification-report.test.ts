import { describe, expect, test } from "bun:test"
import { checkStatus, requirementCheck } from "../src/timeline/task-panel-model"
import type { VerificationReportView } from "../src/timeline/task-panel-model"

const report: VerificationReportView = {
  requirements: [{ id: "req-1", text: "The endpoint exists.", source: "task", mandatory: true }],
  checks: [
    {
      id: "check-req-1",
      method: "acceptance",
      requirementID: "req-1",
      expected: "The endpoint exists.",
      status: "passed",
      mandatory: true,
    },
    { id: "check-tests", method: "tests", expected: "The tests passed.", status: "failed", mandatory: true },
  ],
  findings: [],
  corrections: [],
  coverage: { total: 1, verified: 1, failed: 0, not_run: 0 },
  decision: "verified",
  reasons: [],
  reviewedAt: 1,
}

describe("verification report view", () => {
  test("reads a requirement's own check and never invents one", () => {
    expect(requirementCheck(report, "req-1")?.status).toBe("passed")
    expect(requirementCheck(report, "req-missing")).toBeUndefined()
    expect(requirementCheck(undefined, "req-1")).toBeUndefined()
  })

  test("a global check that was not recorded reads as not run", () => {
    expect(checkStatus(report, "tests")).toBe("failed")
    expect(checkStatus(report, "security")).toBe("not_run")
    expect(checkStatus(undefined, "build")).toBe("not_run")
  })
})
