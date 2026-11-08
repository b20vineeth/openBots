import { describe, expect, test } from "bun:test"
import {
  actionLabel,
  duration,
  meta,
  needsAttention,
  planStatus,
  progress,
  remediationAvailable,
  statusGlyph,
  statusLabel,
  taskMeta,
} from "../src/timeline/task-panel-model"
import type {
  Control,
  InvestigationView,
  PlanView,
  Status,
  TaskView,
  VerificationReportView,
} from "../src/timeline/task-panel-model"

const task = (overrides: Partial<TaskView> = {}): TaskView => ({
  id: "design",
  description: "Design the change",
  objective: "Decide what to change",
  agent: "build",
  access: "read",
  status: "pending",
  dependencies: [],
  attempts: 0,
  controls: ["cancel"],
  priority: 0,
  ...overrides,
})

const plan = (tasks: TaskView[], overrides: Partial<PlanView> = {}): PlanView => ({
  id: "plan-1",
  request: "Ship the feature",
  status: "pending",
  paused: false,
  createdAt: 0,
  tasks,
  revision: 0,
  revisions: [],
  ...overrides,
})

describe("task panel model", () => {
  test("counts only completed tasks toward progress", () => {
    const value = progress(
      plan([
        task({ status: "completed" }),
        task({ id: "build", status: "running" }),
        task({ id: "test", status: "failed" }),
        task({ id: "ship", status: "cancelled" }),
      ]),
    )

    expect(value.completed).toBe(1)
    expect(value.total).toBe(4)
    expect(value.label).toBe("1/4")
    expect(value.ratio).toBe(0.25)
  })

  test("an empty plan has no progress instead of dividing by zero", () => {
    expect(progress(plan([]))).toMatchObject({ completed: 0, total: 0, ratio: 0 })
  })

  test("gives each status a distinct glyph and a human label", () => {
    const statuses: Status[] = [
      "pending",
      "ready",
      "waiting",
      "waiting_for_approval",
      "running",
      "paused",
      "completed",
      "failed",
      "cancelled",
      "skipped",
      "interrupted",
    ]
    // The distinctions a reader has to make: done, working, held, failed, approval, interrupted.
    expect(
      new Set(
        (["completed", "running", "paused", "failed", "interrupted", "waiting_for_approval"] as Status[]).map(
          statusGlyph,
        ),
      ).size,
    ).toBe(6)
    expect(statusGlyph("failed")).not.toBe(statusGlyph("interrupted"))
    expect(statusGlyph("completed")).not.toBe(statusGlyph("running"))
    expect(statusLabel("waiting_for_approval")).toBe("Waiting for approval")
    expect(statusLabel("interrupted")).toBe("Interrupted")
    for (const status of statuses) expect(statusLabel(status)).not.toBe("")
  })

  test("only failure, interruption and approval need a person", () => {
    expect(needsAttention("failed")).toBe(true)
    expect(needsAttention("interrupted")).toBe(true)
    expect(needsAttention("waiting_for_approval")).toBe(true)
    expect(needsAttention("running")).toBe(false)
    expect(needsAttention("completed")).toBe(false)
  })

  test("describes durations from persisted timestamps", () => {
    expect(duration(undefined, undefined, 5_000)).toBeUndefined()
    expect(duration(1_000, 4_000, 9_000)).toBe("3s")
    expect(duration(0, undefined, 90_000)).toBe("1m 30s")
    expect(duration(0, 120_000, 999_000)).toBe("2m")
  })

  test("meta names the agent, access, dependencies and later attempts", () => {
    expect(meta(task())).toBe("agent build · read")
    expect(meta(task({ dependencies: ["design", "build"], attempts: 2 }))).toBe(
      "agent build · read · after design, build · attempt 2",
    )
  })

  test("the compact task line avoids repeating generic metadata", () => {
    expect(taskMeta(task())).toBe("Pending · agent build")
    expect(taskMeta(task({ status: "completed" }))).toBe("Completed · agent build")
    expect(taskMeta(task({ status: "running", dependencies: ["design"], attempts: 2 }))).toBe(
      "Running · agent build · after design · attempt 2",
    )
  })

  test("a plan is only completed once every task settled as done", () => {
    expect(planStatus(plan([task(), task({ id: "build", status: "pending" })])).label).toBe("Pending")
    expect(planStatus(plan([task({ status: "completed" }), task({ id: "build", status: "skipped" })])).label).toBe(
      "Completed",
    )
    expect(planStatus(plan([task({ status: "completed" }), task({ id: "build", status: "running" })])).label).toBe(
      "Running",
    )
    expect(planStatus(plan([task({ status: "failed" })])).label).toBe("Failed")
    expect(planStatus(plan([task({ status: "waiting_for_approval" })])).label).toBe("Awaiting approval")
    expect(planStatus(plan([task({ status: "paused" })])).label).toBe("Paused")
    expect(planStatus(plan([task({ status: "completed" })], { paused: true })).label).toBe("Paused")
    // Plan creation is not execution success.
    expect(planStatus(plan([task({ status: "pending" })], { status: "completed" })).label).toBe("Completed")
  })

  test("a settled plan is only completed once the durable report verifies it", () => {
    const settled = plan([task({ status: "completed" })])
    const report = (decision: string) => ({ decision }) as VerificationReportView

    // Without a report the header keeps its previous state instead of warning while it loads.
    expect(planStatus(settled)).toEqual({ label: "Completed", tone: "success" })
    expect(planStatus(settled, report("verified"))).toEqual({ label: "Completed", tone: "success" })
    expect(planStatus(settled, report("blocked"))).toEqual({ label: "Needs verification", tone: "warning" })
    expect(planStatus(settled, report("failed"))).toEqual({ label: "Verification failed", tone: "danger" })
    // A report never promotes work that has not settled.
    expect(planStatus(plan([task({ status: "running" })]), report("verified")).label).toBe("Running")
    expect(planStatus(plan([task({ status: "pending" })]), report("blocked")).label).toBe("Pending")
  })

  test("labels every control the schema allows", () => {
    for (const action of ["pause", "resume", "retry", "cancel", "skip", "approve", "deny"] as Control[])
      expect(actionLabel(action)).not.toBe("")
  })

  test("offers approval only when an investigation has a task and a proposed fix", () => {
    const investigation = (overrides: Partial<InvestigationView> = {}): InvestigationView => ({
      id: "investigation-1",
      taskID: "test",
      signature: "signature",
      category: "test_assertion",
      status: "fix_proposed",
      title: "Test failure",
      snapshot: { error: "expected 200, received 500", changedFiles: ["src/server.ts"] },
      hypotheses: [],
      reproduction: { status: "not_run" },
      proposal: {
        files: ["src/server.ts"],
        change: "Correct the failing branch.",
        expected: "The test passes.",
        risks: [],
        verification: ["bun test server.test.ts"],
        permissions: ["read", "edit"],
      },
      corrections: [],
      related: [],
      createdAt: 1,
      ...overrides,
    })

    expect(remediationAvailable(investigation())).toBe(true)
    expect(remediationAvailable(investigation({ status: "blocked" }))).toBe(false)
    expect(remediationAvailable(investigation({ taskID: undefined }))).toBe(false)
    expect(remediationAvailable(investigation({ proposal: undefined }))).toBe(false)
  })
})
