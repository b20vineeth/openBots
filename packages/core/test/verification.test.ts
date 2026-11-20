import { describe, expect, test } from "bun:test"
import { Agent } from "@openbots/schema/agent"
import { TaskHistory } from "@openbots/schema/task-history"
import { TaskPlan } from "@openbots/schema/task-plan"
import { VerificationReport } from "@openbots/core/session/verification"
import type { TaskScheduler } from "@openbots/core/session/task-scheduler"

const planID = TaskPlan.ID.make("plan_verify")
const agent = Agent.ID.make("build")

const task = (id: string, overrides: Partial<TaskPlan.Task> = {}): TaskPlan.Task => ({
  id: TaskPlan.TaskID.make(id),
  description: `Task ${id}`,
  objective: `Complete ${id}.`,
  type: "implementation",
  agent,
  capabilities: ["read", "edit"],
  dependencies: [],
  expectedOutput: "The change is applied.",
  acceptance: `${id} works.`,
  status: "pending",
  access: "write",
  ...overrides,
})

const verificationTask = (id: string, description: string, dependencies: readonly string[] = []) =>
  task(id, {
    description,
    type: "verification",
    access: "read",
    capabilities: ["read", "shell"],
    dependencies: dependencies.map((dependency) => TaskPlan.TaskID.make(dependency)),
    acceptance: `${description} ran and reported its real result.`,
  })

const settled = (entry: TaskPlan.Task, status: TaskPlan.Status = "completed"): TaskScheduler.TaskState => ({
  task: entry,
  status,
  mutation: TaskPlan.mutation(entry),
})

const evidence = (
  taskID: string,
  type: TaskHistory.EvidenceType,
  status: TaskHistory.EvidenceStatus = "recorded",
  reference = `${type}:${taskID}`,
): TaskHistory.Evidence => ({
  planID,
  taskID: TaskPlan.TaskID.make(taskID),
  type,
  source: "test",
  reference,
  status,
  timeCreated: 1,
})

const assess = (input: {
  request: string
  tasks: readonly TaskPlan.Task[]
  states: readonly TaskScheduler.TaskState[]
  evidence: readonly TaskHistory.Evidence[]
}) =>
  VerificationReport.report({
    plan: { id: planID, request: input.request, tasks: input.tasks },
    tasks: input.states,
    evidence: input.evidence,
  })

/** A change that really was implemented, tested and built. */
const verifiedPlan = () => {
  const implement = task("implement", { description: "Implement the profile page" })
  const verify = verificationTask("verify", "Run the tests", ["implement"])
  return {
    request: "Implement the profile page and run the tests",
    tasks: [implement, verify],
    states: [settled(implement), settled(verify)],
    evidence: [
      evidence("implement", "file_changed"),
      evidence("verify", "unit_test"),
      evidence("verify", "command", "recorded", "bun run build"),
    ],
  }
}

describe("VerificationReport", () => {
  test("verifies a finished plan whose requirements all have passing evidence", () => {
    const report = assess(verifiedPlan())

    expect(report.decision).toBe("verified")
    expect(report.coverage).toEqual({ total: 2, verified: 2, failed: 0, not_run: 0 })
    expect(report.checks.filter((check) => check.status === "failed")).toEqual([])
    expect(report.corrections).toEqual([])
    expect(VerificationReport.render(report)).toContain("Overall: VERIFIED")
  })

  test("treats a build verifier's command and test evidence as the build and test checks", () => {
    const implement = task("implement", { description: "Implement the calculator" })
    const verify = verificationTask("verify", "Run the tests", ["implement"])
    const report = assess({
      request: "Implement the calculator and run the tests",
      tasks: [implement, verify],
      states: [settled(implement), settled(verify)],
      evidence: [
        evidence("implement", "file_changed"),
        // These are the commands `build_verify` records: the real build and test commands it ran.
        evidence("verify", "command", "recorded", "mvn -B verify"),
        evidence("verify", "unit_test", "recorded", "python -m pytest"),
      ],
    })

    expect(report.decision).toBe("verified")
    expect(report.checks.find((check) => check.id === "check-build")?.status).toBe("passed")
    expect(report.checks.find((check) => check.id === "check-tests")?.status).toBe("passed")
  })

  test("never counts evidence that did not run as a passing build or test", () => {
    const implement = task("implement", { description: "Implement the calculator" })
    const verify = verificationTask("verify", "Run the tests", ["implement"])
    const report = assess({
      request: "Implement the calculator and run the tests",
      tasks: [implement, verify],
      states: [settled(implement), settled(verify)],
      evidence: [
        evidence("implement", "file_changed"),
        // A blocked toolchain and a cancelled run are recorded, but neither executed.
        evidence("verify", "command", "not_run", "mvn -B verify"),
        evidence("verify", "unit_test", "not_run", "python -m pytest"),
      ],
    })

    expect(report.decision).toBe("blocked")
    expect(report.checks.find((check) => check.id === "check-build")?.status).toBe("not_run")
    expect(report.checks.find((check) => check.id === "check-tests")?.status).toBe("not_run")
  })

  test("does not verify an implementation that recorded no evidence", () => {
    const plan = verifiedPlan()
    const report = assess({ ...plan, evidence: [evidence("verify", "unit_test")] })

    expect(report.decision).toBe("blocked")
    expect(report.checks.find((check) => check.taskID === TaskPlan.TaskID.make("implement"))?.status).toBe("blocked")
    expect(report.coverage.verified).toBe(1)
    expect(report.findings.some((finding) => finding.taskID === TaskPlan.TaskID.make("implement"))).toBe(true)
    expect(report.checks.some((check) => check.status === "passed" && check.taskID === TaskPlan.TaskID.make("implement"))).toBe(
      false,
    )
  })

  test("fails verification when a task failed and requests one bounded correction", () => {
    const plan = verifiedPlan()
    const implement = plan.tasks[0]!
    const report = assess({
      ...plan,
      states: [settled(implement, "failed"), settled(plan.tasks[1]!)],
      evidence: [],
    })

    expect(report.decision).toBe("failed")
    expect(report.corrections).toHaveLength(1)
    expect(report.corrections[0]).toMatchObject({ attempt: 1, status: "requested", taskID: "implement" })
    expect(report.findings.some((finding) => finding.severity === "error")).toBe(true)
  })

  test("reports a request clause no accepted task covers instead of dropping it", () => {
    const implement = task("implement", { description: "Implement the profile page" })
    const report = assess({
      request: "Implement the profile page and commit the changes",
      tasks: [implement],
      states: [settled(implement)],
      evidence: [evidence("implement", "file_changed")],
    })

    const uncovered = report.requirements.find((requirement) => requirement.source === "request")
    expect(uncovered?.text).toContain("commit the changes")
    expect(report.coverage.not_run).toBe(1)
    expect(report.decision).not.toBe("verified")
    expect(report.findings.some((finding) => finding.message.includes("No accepted task covers"))).toBe(true)
  })

  test("a failed security check prevents verification", () => {
    const plan = verifiedPlan()
    const report = assess({
      ...plan,
      evidence: [...plan.evidence, evidence("verify", "security", "failed", "sandbox-escape")],
    })

    expect(report.decision).toBe("failed")
    expect(report.checks.find((check) => check.method === "security")?.status).toBe("failed")
    expect(VerificationReport.render(report)).toContain("NOT VERIFIED")
  })

  test("a claimed commit without merge evidence stays unverified", () => {
    const plan = verifiedPlan()
    const report = assess({
      ...plan,
      evidence: [...plan.evidence, evidence("verify", "git_commit", "recorded", "abc123")],
    })

    expect(report.decision).not.toBe("verified")
    expect(report.checks.find((check) => check.method === "git.commit")?.status).toBe("passed")
    expect(report.checks.find((check) => check.method === "git.merge")).toMatchObject({
      status: "not_run",
      mandatory: true,
    })
  })

  test("missing tests and build evidence are not run, never passed", () => {
    const plan = verifiedPlan()
    const report = assess({ ...plan, evidence: [evidence("implement", "file_changed")] })

    for (const check of report.checks.filter((entry) => entry.status === "not_run")) expect(check.status).toBe("not_run")
    expect(report.decision).not.toBe("verified")
    expect(report.checks.find((check) => check.method === "tests")?.status).toBe("not_run")
  })

  test("a cancelled plan is reported cancelled, not verified", () => {
    const implement = task("implement", { description: "Implement the profile page" })
    const report = assess({
      request: "Implement the profile page",
      tasks: [implement],
      states: [settled(implement, "cancelled")],
      evidence: [],
    })

    expect(report.decision).toBe("cancelled")
    expect(VerificationReport.render(report)).toContain("(cancelled)")
  })
})
