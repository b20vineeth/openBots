import { describe, expect, test } from "bun:test"
import { Agent } from "@openbots/schema/agent"
import type { Investigation } from "@openbots/schema/investigation"
import type { Review } from "@openbots/schema/review"
import type { TaskHistory } from "@openbots/schema/task-history"
import { TaskPlan } from "@openbots/schema/task-plan"
import type { TaskVerification } from "@openbots/schema/task-verification"
import type { TaskScheduler } from "../src/session/task-scheduler.js"
import { CorrectionReport } from "../src/session/correction.js"
import { VerificationReport } from "../src/session/verification.js"

const planID = TaskPlan.ID.make("plan_correction")
const taskID = (value: string) => TaskPlan.TaskID.make(value)
const agent = Agent.ID.make("build")

const evidence = (
  attempt: number,
  type: TaskHistory.EvidenceType,
  status: TaskHistory.EvidenceStatus = "recorded",
  reference = `${type}-${attempt}`,
): TaskHistory.Evidence => ({
  planID,
  taskID: taskID("t1"),
  attempt,
  type,
  source: "build_verify",
  reference,
  status,
  timeCreated: attempt * 10,
})

const verification = (
  decision: TaskVerification.Decision,
  checks: readonly TaskVerification.Check[] = [],
): TaskVerification.Report => ({
  planID,
  requirements: [],
  checks: [...checks],
  findings: [],
  corrections: [],
  coverage: { total: 0, verified: 0, failed: 0, not_run: 0 },
  decision,
  reasons: [],
  reviewedAt: 1,
})

const investigation = (overrides: Partial<Investigation.Entry> = {}): Investigation.Entry => ({
  id: "inv-1",
  planID,
  taskID: taskID("t1"),
  attempt: 1,
  signature: "plan_correction:t1:abcd1234",
  category: "compilation",
  status: "fix_proposed",
  title: "Task t1",
  snapshot: {
    sessionID: "session",
    category: "compilation",
    error: "cannot find symbol: method name()",
    changedFiles: [],
    checks: [],
  },
  hypotheses: [],
  reproduction: { status: "not_run" },
  corrections: [],
  related: [],
  createdAt: 1,
  ...overrides,
})

const review = (findings: readonly Review.Finding[], decision: Review.Decision = "passed"): Review.Report => ({
  planID,
  findings: [...findings],
  decision,
  reviewedAt: 1,
})

describe("failure fingerprint", () => {
  test("is stable across the volatile parts an identical failure reprints", () => {
    const first = CorrectionReport.fingerprint({
      stage: "build",
      category: "compilation",
      message: "error at Profile.java:12:5 after 250ms",
    })
    const second = CorrectionReport.fingerprint({
      stage: "build",
      category: "compilation",
      message: "error at Profile.java:98:1 after 1.2s",
    })

    expect(second).toBe(first)
  })

  test("separates a build failure from a test failure of the same text", () => {
    const build = CorrectionReport.fingerprint({ stage: "build", category: "compilation", message: "x" })
    const test = CorrectionReport.fingerprint({ stage: "test", category: "compilation", message: "x" })

    expect(test).not.toBe(build)
  })

  test("carries no credential: two different secrets fingerprint identically", () => {
    const first = CorrectionReport.fingerprint({
      stage: "build",
      category: "configuration",
      message: "token=abcdefghijklmnop failed",
    })
    const second = CorrectionReport.fingerprint({
      stage: "build",
      category: "configuration",
      message: "token=zyxwvutsrqponmlk failed",
    })

    expect(second).toBe(first)
    expect(first).not.toContain("abcdefghijklmnop")
  })
})

describe("recorded correction attempts", () => {
  test("derives one attempt per recorded attempt number with its real build and test outcome", () => {
    const built = CorrectionReport.attempts({
      evidence: [
        evidence(1, "command", "failed", "mvn -B verify"),
        evidence(1, "file_changed", "recorded", "src/Profile.java"),
        evidence(2, "command", "recorded", "mvn -B verify"),
        evidence(2, "unit_test", "recorded", "mvn -B verify"),
        evidence(2, "file_created", "recorded", "src/ProfileTest.java"),
      ],
    })

    expect(built.map((entry) => entry.attempt)).toEqual([1, 2])
    expect(built[0]?.build).toBe("failed")
    expect(built[0]?.fingerprint).not.toBe("")
    expect(built[0]?.changedFiles).toEqual(["src/Profile.java"])
    expect(built[1]?.build).toBe("passed")
    expect(built[1]?.test).toBe("passed")
    expect(built[1]?.fingerprint).toBe("")
    expect(built[1]?.regressionTest).toBe("src/ProfileTest.java")
  })

  test("a blocked check is never an attempt that passed", () => {
    const built = CorrectionReport.attempts({ evidence: [evidence(1, "command", "not_run", "mvn -B verify")] })

    expect(built[0]?.build).toBe("not_run")
    expect(built[0]?.fingerprint).toBe("")
  })

  test("reuses the investigation's own signature and category rather than re-classifying", () => {
    const built = CorrectionReport.attempts({
      evidence: [evidence(1, "command", "failed", "mvn -B verify")],
      investigations: [investigation()],
    })

    expect(built[0]?.fingerprint).toBe("plan_correction:t1:abcd1234")
    expect(built[0]?.category).toBe("compilation")
    expect(built[0]?.failure).toContain("cannot find symbol")
  })
})

describe("bounded correction lifecycle", () => {
  const threeFailures = () =>
    CorrectionReport.attempts({
      evidence: [
        evidence(1, "command", "failed", "a"),
        evidence(2, "command", "failed", "b"),
        evidence(3, "command", "failed", "c"),
      ],
    })

  test("stops once the attempt limit is reached", () => {
    const attempts = threeFailures()
    const state = CorrectionReport.state({ planID, verification: verification("failed"), attempts })
    const decision = CorrectionReport.next({ planID, verification: verification("failed"), attempts })

    expect(state.stop).toBe("attempts_exhausted")
    expect(state.stage).toBe("verification_failed")
    expect(decision.allowed).toBe(false)
    expect(decision.reason).toContain("3")
  })

  test("stops when the same fingerprint repeats without progress", () => {
    const attempts = CorrectionReport.attempts({
      evidence: [
        evidence(1, "command", "failed", "mvn -B verify"),
        evidence(2, "command", "failed", "mvn -B verify"),
      ],
    })
    const state = CorrectionReport.state({ planID, verification: verification("failed"), attempts })

    expect(attempts[0]?.fingerprint).toBe(attempts[1]?.fingerprint)
    expect(state.stop).toBe("repeated_failure")
  })

  test("keeps correcting while each attempt produces a different failure", () => {
    const attempts = CorrectionReport.attempts({
      evidence: [evidence(1, "command", "failed", "a"), evidence(2, "command", "failed", "b")],
    })
    const state = CorrectionReport.state({ planID, verification: verification("failed"), attempts })

    expect(state.stop).toBeUndefined()
    expect(state.stage).toBe("correction_running")
    expect(state.resumeAt).toBe(3)
  })

  test("resolves when the latest attempt built and tested cleanly", () => {
    const attempts = CorrectionReport.attempts({
      evidence: [
        evidence(1, "command", "failed", "mvn -B verify"),
        evidence(2, "command", "recorded", "mvn -B verify"),
        evidence(2, "unit_test", "recorded", "mvn -B verify"),
      ],
    })
    const state = CorrectionReport.state({ planID, verification: verification("verified"), attempts })

    expect(state.stop).toBe("resolved")
    expect(state.stage).toBe("review_pending")
  })

  test("a cancelled task stops immediately and keeps its own stage", () => {
    const state = CorrectionReport.state({
      planID,
      verification: verification("failed"),
      attempts: [],
      cancelled: true,
    })

    expect(state.stage).toBe("cancelled")
    expect(state.stop).toBe("cancelled")
  })

  test("a revoked authorization stops before any further command", () => {
    const state = CorrectionReport.state({
      planID,
      verification: verification("failed"),
      attempts: [],
      authorizationRevoked: true,
    })

    expect(state.stop).toBe("authorization_revoked")
  })

  test("an operation that needs approval stops and says so", () => {
    const state = CorrectionReport.state({
      planID,
      verification: verification("failed"),
      attempts: [],
      approvalRequired: true,
    })

    expect(state.stop).toBe("approval_required")
    expect(state.reasons[0]).toContain("approval")
  })

  test("a denied operation is never corrected as if it were a defect", () => {
    const state = CorrectionReport.state({
      planID,
      verification: verification("failed"),
      attempts: [],
      investigations: [investigation({ status: "blocked", category: "auth" })],
    })

    expect(state.stop).toBe("unsafe_operation")
  })

  test("an unclassified failure with no proposal has no cause to correct", () => {
    const state = CorrectionReport.state({
      planID,
      verification: verification("failed"),
      attempts: [],
      investigations: [investigation({ category: "unknown", status: "open", proposal: undefined })],
    })

    expect(state.stop).toBe("root_cause_unknown")
  })

  test("a failed review keeps its own stage rather than reporting verification passed", () => {
    const state = CorrectionReport.state({
      planID,
      verification: verification("verified"),
      attempts: [],
      review: review([{ id: "f", severity: "high", area: "correctness", description: "x" }], "failed"),
    })

    expect(state.stage).toBe("review_failed")
  })
})

describe("false completion prevention", () => {
  test("verifies a plan that needed no correction and found nothing blocking", () => {
    const state = CorrectionReport.state({ planID, verification: verification("verified"), attempts: [] })
    const gate = CorrectionReport.completion({ verification: "verified", state })

    expect(gate.verified).toBe(true)
    expect(gate.decision).toBe("verified")
  })

  test("refuses a verified claim while a blocking review finding remains", () => {
    const state = CorrectionReport.state({ planID, verification: verification("verified"), attempts: [] })
    const gate = CorrectionReport.completion({
      verification: "verified",
      state,
      review: review([{ id: "f", severity: "high", area: "correctness", description: "unrelated edit" }], "failed"),
    })

    expect(gate.verified).toBe(false)
    expect(gate.decision).toBe("failed")
    expect(gate.reasons[0]).toContain("unrelated edit")
  })

  test("refuses a verified claim when the correction loop stopped", () => {
    const attempts = CorrectionReport.attempts({
      evidence: [
        evidence(1, "command", "failed", "a"),
        evidence(2, "command", "failed", "b"),
        evidence(3, "command", "failed", "c"),
      ],
    })
    const state = CorrectionReport.state({ planID, verification: verification("verified"), attempts })
    const gate = CorrectionReport.completion({ verification: "verified", state })

    expect(gate.verified).toBe(false)
    expect(gate.decision).toBe("blocked")
  })

  test("requires an independent review once a correction ran", () => {
    const attempts = CorrectionReport.attempts({
      evidence: [evidence(1, "command", "recorded", "mvn -B verify")],
    })
    const state = CorrectionReport.state({ planID, verification: verification("verified"), attempts })
    const gate = CorrectionReport.completion({ verification: "verified", state })

    expect(state.stop).toBe("resolved")
    expect(gate.verified).toBe(false)
    expect(gate.decision).toBe("blocked")
    expect(gate.reasons[0]).toContain("independent review")
  })

  test("passes once the review is clean and the loop resolved", () => {
    const attempts = CorrectionReport.attempts({
      evidence: [evidence(1, "command", "recorded", "mvn -B verify")],
    })
    const state = CorrectionReport.state({ planID, verification: verification("verified"), attempts })
    const gate = CorrectionReport.completion({ verification: "verified", state, review: review([], "passed") })

    expect(gate.verified).toBe(true)
  })

  test("never upgrades a verification decision it was not given", () => {
    const state = CorrectionReport.state({ planID, verification: verification("blocked"), attempts: [] })

    expect(CorrectionReport.completion({ verification: "blocked", state }).decision).toBe("blocked")
    expect(CorrectionReport.completion({ verification: "failed", state }).decision).toBe("failed")
    expect(CorrectionReport.completion({ verification: "cancelled", state }).decision).toBe("cancelled")
  })
})

describe("verification report gating", () => {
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
    status: "pending",
    access: "write",
    ...overrides,
  })

  const settled = (entry: TaskPlan.Task): TaskScheduler.TaskState => ({
    task: entry,
    status: "completed",
    mutation: TaskPlan.mutation(entry),
  })

  const verifiedPlan = () => {
    // The plan's own descriptions cover the request's clauses, so the report has no uncovered
    // requirement competing with the evidence under test.
    const implement = task("implement", { description: "Implement it" })
    const verify = task("verify", {
      description: "Run the tests",
      type: "verification",
      access: "read",
      capabilities: ["read", "shell"],
      dependencies: [taskID("implement")],
    })
    return {
      plan: { id: planID, request: "Implement it and run the tests", tasks: [implement, verify] },
      tasks: [settled(implement), settled(verify)],
      evidence: [
        { ...evidence(1, "file_changed", "recorded", "src/profile.ts"), taskID: taskID("implement") },
        { ...evidence(1, "command", "recorded", "mvn -B verify"), taskID: taskID("verify") },
        { ...evidence(1, "unit_test", "recorded", "mvn -B verify"), taskID: taskID("verify") },
      ] satisfies readonly TaskHistory.Evidence[],
    }
  }

  test("a plan whose evidence is complete is verified without a review", () => {
    const input = verifiedPlan()
    const report = VerificationReport.report({ plan: input.plan, tasks: input.tasks, evidence: input.evidence })

    expect(report.decision).toBe("verified")
  })

  test("a blocking review finding downgrades a verified report", () => {
    const input = verifiedPlan()
    const base = VerificationReport.report({ plan: input.plan, tasks: input.tasks, evidence: input.evidence })
    const report = VerificationReport.report({
      plan: input.plan,
      tasks: input.tasks,
      evidence: input.evidence,
      review: review([{ id: "f", severity: "critical", area: "security", description: "auth check removed" }], "failed"),
    })

    expect(base.decision).toBe("verified")
    expect(report.decision).toBe("failed")
    expect(report.reasons.some((reason) => reason.includes("auth check removed"))).toBe(true)
  })

  test("a stopped correction loop downgrades a verified report", () => {
    const input = verifiedPlan()
    const attempts = CorrectionReport.attempts({
      evidence: [
        { ...evidence(1, "command", "failed", "a"), taskID: taskID("verify") },
        { ...evidence(2, "command", "failed", "b"), taskID: taskID("verify") },
        { ...evidence(3, "command", "failed", "c"), taskID: taskID("verify") },
      ],
    })
    const correction = CorrectionReport.state({
      planID,
      verification: verification("verified"),
      attempts,
    })
    const report = VerificationReport.report({
      plan: input.plan,
      tasks: input.tasks,
      evidence: input.evidence,
      correction,
    })

    expect(report.decision).toBe("blocked")
  })
})
