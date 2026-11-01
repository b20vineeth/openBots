import { describe, expect, test } from "bun:test"
import { Agent } from "@openbots/schema/agent"
import { TaskPlan } from "@openbots/schema/task-plan"

const task = (id: string, dependencies: readonly string[] = [], agent = "build"): TaskPlan.Task => ({
  id: TaskPlan.TaskID.make(id),
  description: id,
  objective: `${id}.`,
  type: "implementation",
  agent: Agent.ID.make(agent),
  capabilities: [],
  dependencies: dependencies.map((dependency) => TaskPlan.TaskID.make(dependency)),
  expectedOutput: "output",
  status: "pending",
  access: "write",
  cost: { steps: 1, tokens: 1 },
})

const plan = (...tasks: TaskPlan.Task[]): TaskPlan.Plan => ({
  id: TaskPlan.ID.make("plan_test"),
  request: "request",
  tasks,
})

describe("TaskPlan", () => {
  test("accepts an acyclic plan and orders dependencies first", () => {
    const value = plan(task("task-1"), task("task-2", ["task-1"]), task("task-3", ["task-2"]))
    expect(TaskPlan.validate(value)).toEqual([])
    expect(TaskPlan.order(value).tasks.map(String)).toEqual(["task-1", "task-2", "task-3"])
    expect(TaskPlan.order(value).cycle).toEqual([])
  })

  test("reports a circular dependency", () => {
    const value = plan(task("task-1", ["task-3"]), task("task-2", ["task-1"]), task("task-3", ["task-2"]))
    expect(TaskPlan.validate(value)).toContainEqual({
      code: "cyclic-dependency",
      task: TaskPlan.TaskID.make("task-1"),
      message: "Tasks form a dependency cycle: task-1, task-2, task-3.",
    })
    expect(TaskPlan.order(value).cycle.map(String)).toEqual(["task-1", "task-2", "task-3"])
  })

  test("rejects a missing dependency and a self dependency", () => {
    const issues = TaskPlan.validate(plan(task("task-1", ["task-9"]), task("task-2", ["task-2"])))
    expect(issues.map((issue) => issue.code).sort()).toEqual(["self-dependency", "unknown-dependency"])
  })

  test("rejects duplicate task IDs", () => {
    const issues = TaskPlan.validate(plan(task("task-1"), task("task-1")))
    expect(issues).toContainEqual({
      code: "duplicate-task",
      task: TaskPlan.TaskID.make("task-1"),
      message: "Task task-1 appears more than once.",
    })
  })

  test("rejects an assignment to an agent that is not registered", () => {
    expect(TaskPlan.validate(plan(task("task-1", [], "missing")), { agents: ["build"] })).toContainEqual({
      code: "unknown-agent",
      task: TaskPlan.TaskID.make("task-1"),
      message: "Task task-1 is assigned to unknown agent missing.",
    })
    expect(TaskPlan.validate(plan(task("task-1", [], "missing")), { agents: ["missing"] })).toEqual([])
  })

  test("rejects an empty plan and a plan above the limit", () => {
    expect(TaskPlan.validate(plan())).toContainEqual({ code: "empty-plan", message: "A plan needs at least one task." })
    expect(TaskPlan.validate(plan(task("task-1"), task("task-2")), { maxTasks: 1 })).toContainEqual({
      code: "too-many-tasks",
      message: "The plan has 2 tasks, above the configured limit of 1.",
    })
  })

  test("offers only tasks whose dependencies are settled", () => {
    const value = plan(
      task("task-1"),
      task("task-2", ["task-1"]),
      task("task-3"),
      { ...task("task-4", ["task-3"]), status: "completed" },
      task("task-5", ["task-4"]),
    )
    // task-2 waits for task-1; task-5 is free because its dependency completed.
    expect(TaskPlan.ready(value.tasks).map(String)).toEqual(["task-1", "task-3", "task-5"])
  })
})
