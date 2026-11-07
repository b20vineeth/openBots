import { describe, expect, test } from "bun:test"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"
import { TaskReport } from "@openbots/schema/task-report"
import { TaskResult } from "@openbots/schema/task-result"
import { Permission } from "../src/permission"
import { PlanSummary } from "../src/session/plan-summary"
import type { TaskScheduler } from "../src/session/task-scheduler"

type Spec = {
  readonly id: string
  readonly deps?: readonly string[]
  readonly type?: TaskPlan.Type
  readonly access?: TaskPlan.Access
  readonly capabilities?: readonly string[]
}

const planID = TaskPlan.ID.make("plan-summary")
const id = (value: string) => TaskPlan.TaskID.make(value)

const task = (spec: Spec): TaskPlan.Task => ({
  id: id(spec.id),
  description: `Task ${spec.id}`,
  objective: `Complete ${spec.id}`,
  type: spec.type ?? "investigation",
  agent: Agent.ID.make("build"),
  capabilities: spec.capabilities ?? ["read"],
  dependencies: (spec.deps ?? []).map(id),
  expectedOutput: "A result",
  status: "pending",
  access: spec.access ?? "read",
})

const plan = (specs: readonly Spec[]): TaskPlan.Plan => ({
  id: planID,
  request: "Investigate auth and fix it",
  tasks: specs.map((spec) => (spec.id === undefined ? task(spec) : task(spec))),
})

interface Settled {
  readonly status: TaskPlan.Status
  readonly output?: string
  readonly error?: string
  readonly evidence?: readonly TaskResult.Evidence[]
  readonly changedFiles?: readonly string[]
  readonly warnings?: readonly string[]
  readonly conflicts?: readonly TaskResult.Conflict[]
  readonly startedAt?: number
  readonly completedAt?: number
}

function stateOf(value: TaskPlan.Plan, taskID: string, settled: Settled): TaskScheduler.TaskState {
  const definition = value.tasks.find((candidate) => candidate.id === id(taskID))!
  const result: TaskResult.Result = {
    planID: value.id,
    taskID: definition.id,
    agent: definition.agent,
    status:
      settled.status === "completed"
        ? "completed"
        : settled.status === "cancelled" || settled.status === "interrupted"
          ? settled.status
          : "failed",
    summary: settled.output ?? "",
    evidence: settled.evidence ?? [],
    changedFiles: settled.changedFiles ?? [],
    warnings: settled.warnings ?? [],
    conflicts: settled.conflicts ?? [],
    ...(settled.error === undefined ? {} : { error: settled.error }),
  }
  return {
    task: definition,
    status: settled.status,
    mutation: TaskPlan.mutation(definition),
    ...(settled.startedAt === undefined && settled.completedAt === undefined
      ? {}
      : { startedAt: settled.startedAt ?? 0, completedAt: settled.completedAt ?? 0 }),
    ...(settled.output === undefined ? {} : { output: settled.output }),
    ...(settled.error === undefined ? {} : { error: settled.error }),
    ...(settled.conflicts === undefined ? {} : { conflicts: settled.conflicts }),
    result,
  }
}

const planState = (
  value: TaskPlan.Plan,
  settled: readonly TaskScheduler.TaskState[],
  conflicts: TaskScheduler.PlanState["conflicts"] = [],
): TaskScheduler.PlanState => {
  const tasks = value.tasks.map((definition) => settled.find((entry) => entry.task.id === definition.id)!)
  const completedAt = 120_000
  return {
    state: "completed",
    planID: value.id,
    paused: false,
    tasks,
    conflicts,
    startedAt: 0,
    completedAt,
  }
}

describe("PlanSummary", () => {
  test("combines successful tasks and reports each duplicate finding once", () => {
    const value = plan([{ id: "analyze-auth" }, { id: "analyze-ui" }, { id: "fix-auth", access: "write" }])
    const report = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [
        stateOf(value, "analyze-auth", {
          status: "completed",
          output: "Auth trusts the client cookie.\nSessions never verify a signature.",
          startedAt: 0,
          completedAt: 1_000,
        }),
        stateOf(value, "analyze-ui", {
          status: "completed",
          output: "Auth trusts the client cookie.\nThe settings page renders.",
          startedAt: 0,
          completedAt: 2_500,
        }),
        stateOf(value, "fix-auth", {
          status: "completed",
          output: "Stop trusting the client cookie.",
          changedFiles: ["src/auth/session.ts"],
          evidence: [{ kind: "session", reference: "ses_fix" }],
          startedAt: 2_500,
          completedAt: 32_500,
        }),
      ]),
    })

    expect(report.outcome).toBe("completed")
    expect(report.entries.map((entry) => [entry.taskID, entry.status, entry.durationMs])).toEqual([
      [id("analyze-auth"), "completed", 1_000],
      [id("analyze-ui"), "completed", 2_500],
      [id("fix-auth"), "completed", 30_000],
    ])
    // One finding, two sources: the duplicate is not repeated in the answer.
    expect(report.findings.find((finding) => finding.text === "Auth trusts the client cookie.")?.sources).toEqual([
      id("analyze-auth"),
      id("analyze-ui"),
    ])
    expect(report.changedFiles).toEqual(["src/auth/session.ts"])
    expect(report.contradictions).toEqual([])
    // Nothing ran the tests, so the report never claims they passed.
    expect(report.verification).toContainEqual(expect.objectContaining({ name: "tests", state: "not-run" }))
    expect(report.verification).toContainEqual(expect.objectContaining({ name: "integration", state: "verified" }))

    const text = PlanSummary.render(report)
    expect(text).toContain("## Result: completed")
    expect(text).toContain("3 tasks of 3 completed")
    expect(text).toContain("Auth trusts the client cookie. — analyze-auth, analyze-ui")
    expect(text).toContain("src/auth/session.ts (fix-auth)")
    expect(text).toContain("tests: not-run")
  })

  test("keeps unrelated successes when another task fails", () => {
    const value = plan([{ id: "analyze" }, { id: "fix", access: "write" }])
    const report = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [
        stateOf(value, "analyze", { status: "completed", output: "The cookie is not signed." }),
        stateOf(value, "fix", { status: "failed", error: "the edit tool refused the change" }),
      ]),
    })

    expect(report.outcome).toBe("partial")
    expect(report.entries[0]?.status).toBe("completed")
    expect(report.entries[1]?.status).toBe("failed")
    // The successful finding survives; the failure is stated, not hidden.
    expect(report.findings.map((finding) => finding.text)).toEqual(["The cookie is not signed."])
    expect(report.unresolved).toContainEqual(expect.stringContaining("fix: failed"))
    expect(report.unresolved).toContainEqual(expect.stringContaining("the edit tool refused the change"))

    const text = PlanSummary.render(report)
    expect(text).toContain("## Result: partially completed (1 of 2 tasks)")
    expect(text).toContain("### Completed")
    expect(text).toContain("### Not completed")
    expect(text).toContain("fix: failed — the edit tool refused the change")
  })

  test("flags findings from different tasks that disagree", () => {
    const value = plan([{ id: "check-a" }, { id: "check-b" }, { id: "check-c" }])
    const report = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [
        stateOf(value, "check-a", { status: "completed", output: "The authentication tests pass." }),
        stateOf(value, "check-b", { status: "completed", output: "The authentication tests fail." }),
        // One task disagreeing with itself is not a cross-agent contradiction.
        stateOf(value, "check-c", { status: "completed", output: "The build works.\nThe build does not work." }),
      ]),
    })

    expect(report.contradictions).toHaveLength(1)
    expect(report.contradictions[0]).toEqual({
      left: { task: id("check-a"), finding: "The authentication tests pass." },
      right: { task: id("check-b"), finding: "The authentication tests fail." },
    })
    // Both findings stay visible alongside the contradiction.
    expect(report.findings.map((finding) => finding.text)).toContain("The authentication tests fail.")
    expect(PlanSummary.render(report)).toContain("### Contradictions")
  })

  test("reports tests as run only when a verification task actually completed", () => {
    const value = plan([
      { id: "fix", access: "write" },
      { id: "verify", type: "verification", deps: ["fix"] },
    ])
    const passed = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [
        stateOf(value, "fix", { status: "completed", changedFiles: ["src/a.ts"] }),
        stateOf(value, "verify", { status: "completed", output: "All tests pass." }),
      ]),
    })
    expect(passed.verification).toContainEqual(expect.objectContaining({ name: "tests", state: "verified" }))
    expect(PlanSummary.render(passed)).toContain("tests: verified (verify)")

    const failed = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [
        stateOf(value, "fix", { status: "completed", changedFiles: ["src/a.ts"] }),
        stateOf(value, "verify", { status: "failed", error: "2 tests failed" }),
      ]),
    })
    expect(failed.outcome).toBe("partial")
    expect(failed.verification).toContainEqual(
      expect.objectContaining({ name: "tests", state: "failed", detail: "2 tests failed" }),
    )
    expect(failed.unresolved).toContainEqual(expect.stringContaining("Verification tests failed"))
    expect(PlanSummary.render(failed)).not.toContain("tests: verified")
  })

  test("does not treat an implementation task without files or evidence as done", () => {
    const value = plan([{ id: "fix", access: "write" }])
    const report = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [stateOf(value, "fix", { status: "completed", output: "Should be fixed now." })]),
    })

    expect(report.entries[0]?.verified).toBe(false)
    expect(report.entries[0]?.unverified).toContain("no changed files")
    expect(report.verification).toContainEqual(expect.objectContaining({ name: "integration", state: "failed" }))
    const text = PlanSummary.render(report)
    expect(text).toContain("fix (build) · unverified")
    expect(text).toContain("Should be fixed now. — fix (unverified)")
    expect(text).toContain("### Unresolved")
  })

  test("distinguishes a cancelled run from a failed one", () => {
    const value = plan([{ id: "a" }, { id: "b", deps: ["a"] }])
    const cancelled = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [
        stateOf(value, "a", { status: "cancelled", error: "Task cancelled." }),
        stateOf(value, "b", { status: "skipped", error: "Dependency a did not complete." }),
      ]),
    })
    expect(cancelled.outcome).toBe("failed")
    expect(cancelled.unresolved).toContainEqual(expect.stringContaining("b: skipped"))

    const onlyCancelled = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [
        stateOf(value, "a", { status: "cancelled", error: "Task cancelled." }),
        stateOf(value, "b", { status: "cancelled", error: "Task cancelled." }),
      ]),
    })
    expect(onlyCancelled.outcome).toBe("cancelled")
    expect(PlanSummary.render(onlyCancelled)).toContain("## Result: cancelled")
  })

  test("reports work stopped by a shutdown as stopped, not as done", () => {
    const value = plan([{ id: "a" }, { id: "b", deps: ["a"] }])
    const report = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [
        stateOf(value, "a", { status: "interrupted", error: "The plan stopped before the task finished." }),
        stateOf(value, "b", { status: "interrupted", error: "The plan stopped before the task finished." }),
      ]),
    })

    expect(report.outcome).toBe("cancelled")
    const text = PlanSummary.render(report)
    expect(text).toContain("## Result: cancelled")
    expect(text).toContain("a: interrupted — The plan stopped before the task finished.")
    expect(text).not.toContain("### Completed")
  })

  test("refuses to call a plan complete when changes overlapped", () => {
    const value = plan([
      { id: "a", access: "write" },
      { id: "b", access: "write" },
    ])
    const report = PlanSummary.aggregate({
      plan: value,
      state: planState(
        value,
        [
          stateOf(value, "a", { status: "completed", changedFiles: ["src/shared.ts"] }),
          stateOf(value, "b", { status: "completed", changedFiles: ["src/shared.ts"] }),
        ],
        [{ task: id("b"), file: "src/shared.ts", other: id("a") }],
      ),
    })

    expect(report.outcome).toBe("partial")
    expect(report.verification).toContainEqual(expect.objectContaining({ name: "integration", state: "failed" }))
    expect(report.unresolved).toContainEqual(expect.stringContaining("src/shared.ts: changed while both"))
  })

  test("fails the permission check when a write task's agent may not write", () => {
    const value = plan([{ id: "fix", access: "write" }])
    const report = PlanSummary.aggregate({
      plan: value,
      state: planState(value, [stateOf(value, "fix", { status: "completed", changedFiles: ["src/a.ts"] })]),
      agents: [
        {
          id: Agent.ID.make("build"),
          permissions: [{ action: "write", resource: "*", effect: "deny" } as Permission.Rule],
        },
      ],
    })

    expect(report.verification).toContainEqual(expect.objectContaining({ name: "permissions", state: "failed" }))
    expect(report.unresolved).toContainEqual(expect.stringContaining("Verification permissions failed"))
  })

  test("caps a large plan instead of repeating every finding", () => {
    const specs = Array.from({ length: 50 }, (_, index) => ({ id: `task-${index}` }))
    const value = plan(specs)
    const report = PlanSummary.aggregate({
      plan: value,
      state: planState(
        value,
        specs.map((spec, index) =>
          stateOf(value, spec.id, {
            status: "completed",
            output: `${"finding ".repeat(60)}${index}\nsecond line of ${spec.id}`,
          }),
        ),
      ),
    })

    expect(report.findings.length).toBeLessThanOrEqual(TaskReport.Bounds.findings)
    expect(report.entries).toHaveLength(50)
    const text = PlanSummary.render(report)
    expect(text.length).toBeLessThanOrEqual(TaskReport.Bounds.text)
    expect(text).toContain("50 tasks of 50 completed")
  })
})
