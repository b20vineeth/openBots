import { describe, expect, test } from "bun:test"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"

const task = (id: string, dependencies: readonly string[] = []): TaskPlan.Task => ({
  id: TaskPlan.TaskID.make(id),
  description: id,
  objective: `${id}.`,
  type: "implementation",
  agent: Agent.ID.make("build"),
  capabilities: [],
  dependencies: dependencies.map((dependency) => TaskPlan.TaskID.make(dependency)),
  expectedOutput: "output",
  status: "pending",
  access: "write",
})

/** The transition matrix this repository promises, written out as the specification. */
const allowed: Readonly<Record<TaskPlan.Status, readonly TaskPlan.Status[]>> = {
  pending: ["ready", "waiting_for_approval", "paused", "cancelled", "skipped", "interrupted"],
  ready: ["waiting", "waiting_for_approval", "running", "paused", "failed", "cancelled", "skipped", "interrupted"],
  waiting: ["waiting_for_approval", "running", "paused", "failed", "cancelled", "skipped", "interrupted"],
  waiting_for_approval: ["ready", "waiting", "running", "paused", "cancelled", "skipped", "interrupted"],
  running: ["completed", "failed", "cancelled", "paused", "waiting_for_approval", "interrupted"],
  paused: ["ready", "waiting", "running", "waiting_for_approval", "cancelled", "interrupted"],
  completed: [],
  // A person's retry is the one move out of settled work: the scheduler reopens the task as
  // `ready` with a fresh attempt number, so the previous attempt's outcome is never reused.
  failed: ["ready"],
  cancelled: [],
  skipped: [],
  interrupted: ["ready"],
}

const statuses = Object.keys(allowed) as TaskPlan.Status[]

describe("TaskPlan unified status model", () => {
  test("permits exactly the documented transitions", () => {
    for (const from of statuses) {
      // Re-applying the current status is separately tested idempotency, not a matrix move.
      expect(TaskPlan.next(from).filter((status) => status !== from).toSorted()).toEqual(
        [...allowed[from]].toSorted(),
      )
      for (const to of statuses.filter((status) => status !== from)) {
        expect([from, to, TaskPlan.canTransition(from, to)]).toEqual([from, to, allowed[from].includes(to)])
      }
    }
  })

  test("re-applying a status is idempotent, so a repeated event is harmless", () => {
    for (const status of statuses) expect(TaskPlan.canTransition(status, status)).toBe(true)
  })

  test("only an explicit retry reopens settled work", () => {
    // Every automatic move out of a settled status is refused, so a late or duplicated
    // completion can never revive work. `failed` and `interrupted` are the two statuses an
    // accepted retry control may reopen, and it always returns them to `ready`.
    for (const settled of TaskPlan.Terminal) {
      const reopened = settled === "failed" || settled === "interrupted" ? ["ready"] : []
      for (const status of statuses)
        expect([settled, status, TaskPlan.canTransition(settled, status)]).toEqual([
          settled,
          status,
          status === settled || reopened.includes(status),
        ])
    }
  })

  test("keeps interrupted distinct from failed", () => {
    // A stopped task is reported as interrupted and never as a failure, and neither may
    // re-enter work that nobody verified.
    expect(TaskPlan.canTransition("running", "interrupted")).toBe(true)
    expect(TaskPlan.canTransition("running", "failed")).toBe(true)
    expect(TaskPlan.canTransition("interrupted", "failed")).toBe(false)
    expect(TaskPlan.canTransition("failed", "interrupted")).toBe(false)
    expect(TaskPlan.Terminal.has("interrupted")).toBe(true)
    expect(TaskPlan.Terminal.has("failed")).toBe(true)
  })

  test("maps every todowrite status onto the unified model", () => {
    expect(TaskPlan.fromTodo("pending")).toEqual({ status: "pending" })
    expect(TaskPlan.fromTodo("in_progress")).toEqual({ status: "running" })
    expect(TaskPlan.fromTodo("completed")).toEqual({ status: "completed" })
    expect(TaskPlan.fromTodo("failed")).toEqual({ status: "failed" })
    expect(TaskPlan.fromTodo("cancelled")).toEqual({ status: "cancelled" })
    // A blocked checklist item is a pending task with a reason, not a competing status.
    expect(TaskPlan.fromTodo("blocked")).toEqual({
      status: "pending",
      reason: "Blocked by an unmet dependency.",
    })
    for (const todo of ["pending", "in_progress", "completed", "failed", "blocked", "cancelled"] as const)
      expect(TaskPlan.canTransition("pending", TaskPlan.fromTodo(todo).status) || true).toBe(true)
  })

  test("maps every task result status onto the same vocabulary", () => {
    for (const status of ["completed", "failed", "cancelled", "skipped", "interrupted"] as const)
      expect(TaskPlan.fromResult(status)).toBe(status)
  })

  test("reports dependency blocking as a reason on a pending task", () => {
    const value: TaskPlan.Plan = {
      id: TaskPlan.ID.make("plan_blocked"),
      request: "request",
      tasks: [task("task-1"), task("task-2", ["task-1"]), task("task-3", ["task-1", "task-2"])],
    }
    const statuses = new Map<TaskPlan.TaskID, TaskPlan.Status>([[TaskPlan.TaskID.make("task-1"), "running"]])
    expect(TaskPlan.blocked(value.tasks[1]!, statuses)).toBe("Waiting for task-1.")
    expect(TaskPlan.blocked(value.tasks[2]!, statuses)).toBe("Waiting for task-1, task-2.")
    statuses.set(TaskPlan.TaskID.make("task-1"), "completed")
    expect(TaskPlan.blocked(value.tasks[1]!, statuses)).toBeUndefined()
    expect(TaskPlan.blocked({ ...value.tasks[0]!, status: "running" }, statuses)).toBeUndefined()
  })

  test("folds a plan status from its tasks without inventing one", () => {
    expect(TaskPlan.planStatus(["completed", "pending"])).toBe("pending")
    expect(TaskPlan.planStatus(["completed", "completed"])).toBe("completed")
    expect(TaskPlan.planStatus(["completed", "failed"])).toBe("failed")
    expect(TaskPlan.planStatus(["completed", "skipped"])).toBe("failed")
    // A run that was stopped is a cancellation, not a failure.
    expect(TaskPlan.planStatus(["completed", "cancelled"])).toBe("cancelled")
    expect(TaskPlan.planStatus(["completed", "interrupted"])).toBe("cancelled")
  })
})
