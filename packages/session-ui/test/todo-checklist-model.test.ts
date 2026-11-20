import { describe, expect, test } from "bun:test"
import {
  checklistGlyph,
  checklistLabel,
  checklistState,
  checklistSummary,
  checklistTone,
  currentActivity,
  taskActivity,
  taskFacts,
  taskTiming,
} from "../src/timeline/todo-checklist-model"
import { planSettled, plansForTurn } from "../src/timeline/task-panel-model"
import type {
  PlanHistory,
  PlanView,
  Status,
  TaskView,
  VerificationReportView,
} from "../src/timeline/task-panel-model"

const at = (hour: number, minute: number) => new Date(2026, 10, 9, hour, minute, 0, 0).getTime()

const task = (overrides: Partial<TaskView> = {}): TaskView => ({
  id: "design",
  description: "Design the change",
  objective: "Decide what to change",
  agent: "build",
  access: "write",
  status: "pending",
  dependencies: [],
  attempts: 0,
  controls: [],
  priority: 0,
  ...overrides,
})

const plan = (tasks: TaskView[], overrides: Partial<PlanView> = {}): PlanView => ({
  id: "plan-1",
  request: "Create an Employee REST API",
  status: "pending",
  paused: false,
  createdAt: at(9, 0),
  tasks,
  revision: 0,
  revisions: [],
  ...overrides,
})

const report = (decision: string): VerificationReportView => ({
  requirements: [],
  checks: [],
  findings: [],
  corrections: [],
  coverage: { total: 0, verified: 0, failed: 0, not_run: 0 },
  decision,
  reasons: [],
  reviewedAt: at(10, 40),
})

const history = (timeline: PlanHistory["timeline"]): PlanHistory => ({
  attempts: [],
  timeline,
  evidence: [],
  verification: [],
  completion: {
    decision: "GO",
    reasons: [],
    tasks: { total: 1, completed: 1, failed: 0, blocked: 0, cancelled: 0, pending: 0 },
    verification: { passed: 0, failed: 0, not_run: 0 },
    changes: { modified: 1, created: 0 },
    git: [],
  },
})

const employeePlan = () =>
  plan([
    task({ id: "analyse", description: "Analyze requirements and design the API", status: "completed", startedAt: at(10, 26), completedAt: at(10, 26) }),
    task({ id: "scaffold", description: "Set up the Spring Boot project", status: "completed", startedAt: at(10, 30), completedAt: at(10, 32) }),
    task({ id: "crud", description: "Implement the CRUD endpoints", status: "running", startedAt: at(10, 34) }),
    task({ id: "tests", description: "Add validation and unit tests", status: "pending" }),
    task({ id: "docs", description: "Create documentation", status: "pending" }),
  ])

describe("todo checklist model", () => {
  test("counts only completed tasks toward progress", () => {
    const value = checklistSummary(employeePlan(), undefined)

    expect(value.completed).toBe(2)
    expect(value.total).toBe(5)
    expect(value.percent).toBe(40)
    expect(value.countLabel).toBe("2 of 5 completed")
  })

  test("does not round running, failed or cancelled work up to completed", () => {
    const value = checklistSummary(
      plan([
        task({ id: "one", status: "completed" }),
        task({ id: "two", status: "running" }),
        task({ id: "three", status: "failed" }),
        task({ id: "four", status: "cancelled" }),
      ]),
      undefined,
    )

    expect(value.completed).toBe(1)
    expect(value.percent).toBe(25)
  })

  test("handles a plan with no tasks without inventing a fraction", () => {
    const value = checklistSummary(plan([]), undefined)

    expect(value.total).toBe(0)
    expect(value.percent).toBe(0)
    expect(value.countLabel).toBe("No tasks")
  })

  test("reports the running task so the header can point at it", () => {
    expect(checklistSummary(employeePlan(), undefined).active).toBe("crud")
    expect(checklistSummary(plan([task({ status: "pending" })]), undefined).active).toBeUndefined()
  })

  test("keeps execution completion and verification apart", () => {
    const settled = plan(
      [task({ id: "one", status: "completed" }), task({ id: "two", status: "completed" })],
      { status: "completed" },
    )

    expect(checklistSummary(settled, report("verified")).overall).toEqual({ label: "Completed", tone: "success" })
    expect(checklistSummary(settled, report("blocked")).overall).toEqual({
      label: "Needs verification",
      tone: "warning",
    })
    expect(checklistSummary(settled, report("failed")).overall).toEqual({
      label: "Verification failed",
      tone: "danger",
    })
    // Without a report the badge does not flicker to a warning while the report loads.
    expect(checklistSummary(settled, undefined).overall).toEqual({ label: "Completed", tone: "success" })
  })

  test("a failed or running task decides the headline before completion counts do", () => {
    expect(checklistSummary(employeePlan(), undefined).overall).toEqual({ label: "Running", tone: "progress" })
    expect(
      checklistSummary(plan([task({ status: "failed", error: "maven failed" })]), undefined).overall,
    ).toEqual({ label: "Failed", tone: "danger" })
    expect(checklistSummary(plan([task()], { paused: true }), undefined).overall).toEqual({
      label: "Paused",
      tone: "warning",
    })
  })

  test("maps backend statuses to friendly labels without changing their meaning", () => {
    expect(checklistLabel("running")).toBe("In Progress")
    expect(checklistLabel("waiting_for_approval")).toBe("Waiting for approval")
    expect(checklistLabel("failed")).toBe("Failed")
    expect(checklistLabel("skipped")).toBe("Skipped")
    expect(checklistLabel("paused")).toBe("Paused")
    expect(checklistLabel("cancelled")).toBe("Cancelled")
    expect(checklistLabel("interrupted")).toBe("Interrupted")
  })

  test("never reports an interruption as a failure", () => {
    expect(checklistState("interrupted")).toBe("interrupted")
    expect(checklistState("failed")).toBe("failed")
    expect(checklistTone("interrupted")).toBe("danger")
    expect(checklistState("waiting_for_approval")).toBe("waiting")
    expect(checklistTone("waiting_for_approval")).toBe("warning")
  })

  test("gives each state a distinct glyph so colour is never the only signal", () => {
    expect(
      new Set((["completed", "running", "failed", "pending"] as Status[]).map(checklistGlyph)).size,
    ).toBe(4)
    expect(checklistGlyph("completed")).toBe("✓")
    expect(checklistGlyph("running")).toBe("▶")
    expect(checklistGlyph("failed")).toBe("✕")
  })

  test("shows a completion time, a start time for running work, and nothing otherwise", () => {
    expect(taskTiming(task({ status: "completed", startedAt: at(10, 20), completedAt: at(10, 26) }))).toBe(
      new Date(at(10, 26)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" }),
    )
    expect(taskTiming(task({ status: "running", startedAt: at(10, 34) }))).toBe(
      `Since ${new Date(at(10, 34)).toLocaleTimeString(undefined, { hour: "numeric", minute: "2-digit" })}`,
    )
    expect(taskTiming(task({ status: "pending" }))).toBeUndefined()
    expect(taskTiming(task({ status: "running" }))).toBeUndefined()
    expect(taskTiming(task({ status: "failed" }))).toBeUndefined()
  })

  test("expanded details carry only the facts the plan recorded", () => {
    const facts = taskFacts(
      task({ status: "failed", attempts: 2, error: "maven failed", startedAt: at(10, 20) }),
      plan([task({ id: "design", status: "failed" }), task({ id: "ship", dependencies: ["design"] })]),
      history([]),
    )
    const labels = facts.map((fact) => fact.label)

    expect(labels).toContain("Started")
    expect(labels).toContain("Attempts")
    expect(labels).toContain("Error")
    // The task never finished, so there is no completion time to show.
    expect(labels).not.toContain("Completed")
    expect(facts.find((fact) => fact.label === "Error")?.value).toBe("maven failed")
  })

  test("omits detail fields a task does not have", () => {
    const facts = taskFacts(task({ status: "pending", attempts: 1 }), plan([task({ status: "pending" })]))

    expect(facts).toEqual([])
  })

  test("includes dependencies, dependents and verification when they exist", () => {
    const target = plan([
      task({ id: "design", status: "completed", acceptance: "Design reviewed" }),
      task({ id: "ship", status: "pending", dependencies: ["design"] }),
    ])
    const facts = taskFacts(
      target.tasks[0]!,
      target,
      {
        ...history([]),
        verification: [{ taskID: "design", status: "passed", evidence: 2 }],
      },
    )
    const value = Object.fromEntries(facts.map((fact) => [fact.label, fact.value]))

    // A dependency reads as the task a person sees, not as an opaque identifier.
    expect(value["Required by"]).toBe("Design the change")
    expect(value.Acceptance).toBe("Design reviewed")
    expect(value.Verification).toBe("passed")
    expect(value["Depends on"]).toBeUndefined()
  })

  test("shows only the activity the plan recorded for that task", () => {
    const lines = history([
      { id: 1, kind: "task_started", at: at(10, 20), initiator: "scheduler", taskID: "design" },
      { id: 2, kind: "tool_completed", at: at(10, 22), initiator: "agent", taskID: "design", detail: "mvn test" },
      { id: 3, kind: "task_started", at: at(10, 24), initiator: "scheduler", taskID: "ship" },
    ])

    expect(taskActivity(lines, "design").map((line) => line.text)).toEqual([
      "task started",
      "tool completed · mvn test",
    ])
    expect(currentActivity(lines, "design")).toBe("tool completed · mvn test")
  })

  test("invents no activity or timestamps when nothing was recorded", () => {
    expect(taskActivity(undefined, "design")).toEqual([])
    expect(currentActivity(history([]), "design")).toBeUndefined()
    expect(taskActivity(history([]), "design")).toEqual([])
  })

  test("settles a plan only when every task needed no further action", () => {
    expect(planSettled(plan([task({ status: "completed" }), task({ id: "docs", status: "skipped" })]))).toBe(true)
    expect(planSettled(plan([task({ status: "completed" }), task({ id: "crud", status: "running" })]))).toBe(
      false,
    )
    expect(planSettled(plan([task({ status: "failed" })]))).toBe(false)
    expect(planSettled(plan([task({ status: "interrupted" })]))).toBe(false)
    expect(planSettled(plan([]))).toBe(false)
  })

  test("renders the plans a turn announced and keeps unfinished work visible", () => {
    const finished = plan([task({ id: "one", status: "completed" })], { id: "plan-a" })
    const running = plan([task({ id: "two", status: "running" })], { id: "plan-b" })
    const pending = plan([task({ id: "three", status: "pending" })], { id: "plan-c" })

    expect(plansForTurn([finished, running, pending], ["plan-b"]).map((value) => value.id)).toEqual([
      "plan-b",
      "plan-c",
    ])
    // A finished plan from another turn is not repeated in this one.
    expect(plansForTurn([finished], ["plan-b"])).toEqual([])
    // A conversation with no plan of its own still shows live work, never finished history.
    expect(plansForTurn([finished, running], []).map((value) => value.id)).toEqual(["plan-b"])
  })

  test("limits the activity a row carries to the most recent lines", () => {
    const lines = history(
      Array.from({ length: 6 }, (_, index) => ({
        id: index,
        kind: "tool_completed",
        at: at(10, 20 + index),
        initiator: "agent",
        taskID: "design",
        detail: `step ${index}`,
      })),
    )

    expect(taskActivity(lines, "design", 2).map((line) => line.text)).toEqual([
      "tool completed · step 4",
      "tool completed · step 5",
    ])
  })
})
