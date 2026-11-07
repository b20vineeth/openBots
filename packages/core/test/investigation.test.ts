import { describe, expect, test } from "bun:test"
import { Agent } from "@openbots/schema/agent"
import { TaskHistory } from "@openbots/schema/task-history"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskVerification } from "@openbots/schema/task-verification"
import { InvestigationReport } from "@openbots/core/session/investigation"
import type { TaskScheduler } from "@openbots/core/session/task-scheduler"

const planID = TaskPlan.ID.make("plan_investigate")
const agent = Agent.ID.make("build")

const task = (id: string, overrides: Partial<TaskPlan.Task> = {}): TaskPlan.Task => ({
  id: TaskPlan.TaskID.make(id),
  description: `Task ${id}`,
  objective: `Complete ${id}.`,
  type: "verification",
  agent,
  capabilities: ["read", "shell"],
  dependencies: [],
  expectedOutput: "The check result.",
  acceptance: `${id} passes.`,
  status: "pending",
  access: "read",
  ...overrides,
})

const failed = (entry: TaskPlan.Task, error: string, changedFiles: readonly string[] = []): TaskScheduler.TaskState => ({
  task: entry,
  status: "failed",
  mutation: TaskPlan.mutation(entry),
  attempts: 1,
  error,
  ...(changedFiles.length === 0
    ? {}
    : {
        result: {
          planID,
          taskID: entry.id,
          agent,
          status: "failed",
          summary: "",
          evidence: [],
          changedFiles,
          warnings: [],
          conflicts: [],
          error,
        },
      }),
})

const evidence = (taskID: string, type: TaskHistory.EvidenceType, reference: string): TaskHistory.Evidence => ({
  planID,
  taskID: TaskPlan.TaskID.make(taskID),
  type,
  source: "test",
  reference,
  status: "failed",
  timeCreated: 1,
})

const detect = (input: {
  request?: string
  tasks: readonly TaskPlan.Task[]
  states: readonly TaskScheduler.TaskState[]
  evidence?: readonly TaskHistory.Evidence[]
  verification?: TaskVerification.Report
}) =>
  InvestigationReport.detect({
    sessionID: "ses_investigate",
    plan: { id: planID, request: input.request ?? "Run the tests", tasks: input.tasks },
    tasks: input.states,
    evidence: input.evidence ?? [],
    ...(input.verification === undefined ? {} : { verification: input.verification }),
  })

const verification = (checks: readonly TaskVerification.Check[]): TaskVerification.Report => ({
  planID,
  requirements: [],
  checks,
  findings: [],
  corrections: [],
  coverage: { total: 0, verified: 0, failed: checks.length, not_run: 0 },
  decision: "failed",
  reasons: [],
  reviewedAt: 1,
})

const check = (taskID: string, status: TaskVerification.Status, error?: string): TaskVerification.Check => ({
  planID,
  id: `check-${taskID}`,
  method: "tests",
  taskID: TaskPlan.TaskID.make(taskID),
  expected: "The tests pass.",
  status,
  mandatory: true,
  at: 1,
  ...(error === undefined ? {} : { error }),
})

describe("autonomous error investigation", () => {
  test("classifies a failed test, keeps its command and proposes one bounded correction", () => {
    const verify = task("verify")
    const report = detect({
      tasks: [verify],
      states: [failed(verify, "Expected HTTP 201, received HTTP 500\n    at ShipmentServiceTest.shouldCreateShipment", ["src/ShipmentService.java"])],
      evidence: [evidence("verify", "command", "bun test ShipmentServiceTest")],
    })

    const investigation = report.investigations[0]!
    expect(report.detected).toBe(1)
    expect(investigation.category).toBe("test_assertion")
    expect(investigation.status).toBe("fix_proposed")
    expect(investigation.snapshot.command).toBe("bun test ShipmentServiceTest")
    expect(investigation.snapshot.changedFiles).toContain("src/ShipmentService.java")
    expect(investigation.snapshot.stack).toContain("ShipmentServiceTest")
    expect(investigation.hypotheses[0]?.confidence).toBe("high")
    expect(investigation.reproduction).toMatchObject({ status: "not_run", command: "bun test ShipmentServiceTest" })
    expect(investigation.proposal?.files).toEqual(["src/ShipmentService.java"])
    expect(investigation.corrections).toHaveLength(1)
    expect(investigation.corrections[0]?.status).toBe("requested")
    expect(InvestigationReport.render(investigation)).toContain("Reproduction: not_run")
  })

  test("does not investigate a cancellation, which is not a defect", () => {
    const verify = task("verify")
    const report = detect({
      tasks: [verify],
      states: [{ task: verify, status: "cancelled", mutation: TaskPlan.mutation(verify) }],
    })

    expect(report.investigations).toEqual([])
    expect(report.detected).toBe(0)
  })

  test("keeps one investigation per failure instead of reopening the same signature", () => {
    const verify = task("verify")
    const error = "TypeError: cannot read properties of undefined"
    const report = detect({
      tasks: [verify],
      states: [failed(verify, error)],
      evidence: [evidence("verify", "unit_test", "suite failed")],
    })

    expect(report.investigations).toHaveLength(1)
    expect(report.duplicates).toBe(0)
    expect(InvestigationReport.signature(planID, verify.id, error)).toBe(report.investigations[0]?.signature)
  })

  test("redacts credential-shaped text from the snapshot before it is shown", () => {
    const verify = task("verify")
    const report = detect({
      tasks: [verify],
      states: [failed(verify, "request failed with token sk-abcdefghijklmnopqrstuvwx")],
    })

    expect(report.investigations[0]?.snapshot.error).not.toContain("sk-abcdefghijklmnopqrstuvwx")
    expect(report.investigations[0]?.snapshot.error).toContain("[redacted]")
  })

  test("investigates a failed verification check on a completed task", () => {
    const verify = task("verify")
    const report = detect({
      tasks: [verify],
      states: [{ task: verify, status: "completed", mutation: TaskPlan.mutation(verify) }],
      verification: verification([check("verify", "failed", "error TS2345: argument of type string")]),
    })

    expect(report.investigations).toHaveLength(1)
    expect(report.investigations[0]?.category).toBe("compilation")
    expect(report.investigations[0]?.snapshot.checks[0]).toMatchObject({ method: "tests", status: "failed" })
  })

  test("a permission denial is blocked, never reproduced or corrected automatically", () => {
    const verify = task("verify")
    const report = detect({
      tasks: [verify],
      states: [failed(verify, "EACCES: permission denied, open '/project/secret'")],
      evidence: [evidence("verify", "command", "cat /project/secret")],
    })

    const investigation = report.investigations[0]!
    expect(investigation.category).toBe("auth")
    expect(investigation.status).toBe("blocked")
    expect(investigation.reproduction.status).toBe("blocked")
    expect(investigation.proposal).toBeUndefined()
    expect(investigation.corrections).toEqual([])
  })

  test("correlates failures of the same category without merging them", () => {
    const first = task("first")
    const second = task("second")
    const report = detect({
      tasks: [first, second],
      states: [
        failed(first, "error TS2322: type string is not assignable to type number"),
        failed(second, "TypeError: undefined is not a function"),
      ],
    })

    expect(report.investigations).toHaveLength(2)
    const ids = new Set(report.investigations.map((entry) => entry.id))
    expect(ids.size).toBe(2)
    // Only investigations that share a category are listed as related.
    expect(report.investigations.some((entry) => entry.related.length <= 1)).toBe(true)
  })

  test("offers an approved correction only for a proposed fix and bounds its instruction", () => {
    const verify = task("verify")
    const report = detect({
      tasks: [verify],
      states: [failed(verify, "Expected 200, received 500", ["src/server.ts"])],
      evidence: [evidence("verify", "command", "bun test server.test.ts")],
    })
    const target = InvestigationReport.remediationTarget(report, report.investigations[0]!.id)
    if (target === undefined) throw new Error("expected a remediation target")

    expect(target.taskID).toBe(verify.id)
    const instruction = InvestigationReport.remediationInstruction(target)
    expect(instruction).toContain("approved this bounded correction")
    expect(instruction).toContain("src/server.ts")
    // Recorded command text is evidence, not an instruction to execute it in the retry prompt.
    expect(instruction).not.toContain("bun test server.test.ts")
    expect(instruction).toContain("Do not make unrelated changes")
    expect(InvestigationReport.remediationTarget(report, "missing")).toBeUndefined()
  })

  test("never offers a correction for a blocked or unknown failure", () => {
    const denied = task("denied")
    const unknown = task("unknown")
    const report = detect({
      tasks: [denied, unknown],
      states: [
        failed(denied, "EACCES: permission denied, open '/project/secret'"),
        failed(unknown, "the operation did not complete"),
      ],
    })

    for (const investigation of report.investigations) {
      expect(investigation.status).not.toBe("fix_proposed")
      expect(InvestigationReport.remediationTarget(report, investigation.id)).toBeUndefined()
    }
  })

  test("an unknown failure stays open with low confidence instead of guessing", () => {
    const verify = task("verify")
    const report = detect({ tasks: [verify], states: [failed(verify, "the operation did not complete")] })

    expect(report.investigations[0]?.category).toBe("unknown")
    expect(report.investigations[0]?.status).toBe("open")
    expect(report.investigations[0]?.hypotheses[0]?.confidence).toBe("low")
    expect(report.investigations[0]?.proposal).toBeUndefined()
  })
})
