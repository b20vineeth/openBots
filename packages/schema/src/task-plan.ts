export * as TaskPlan from "./task-plan.js"

import { Schema } from "effect"
import { Agent } from "./agent.js"
import { optional, PositiveInt } from "./schema.js"

/**
 * A task plan is a proposal: it describes how one user request could be split into
 * tasks with dependencies, and which agent could take each one. It starts no work.
 *
 * Plans are already validated by the planner that produced them; the helpers here exist
 * so a plan can also be decoded from a model or a client, and rejected before anything
 * runs. Every function is deterministic and pure.
 */

export const ID = Schema.String.pipe(Schema.brand("TaskPlan.ID"), Schema.annotate({ identifier: "TaskPlan.ID" }))
export type ID = typeof ID.Type

export const TaskID = Schema.String.pipe(
  Schema.brand("TaskPlan.TaskID"),
  Schema.annotate({ identifier: "TaskPlan.TaskID" }),
)
export type TaskID = typeof TaskID.Type

export const Type = Schema.Literals([
  "investigation",
  "review",
  "implementation",
  "documentation",
  "verification",
  "other",
]).annotate({ identifier: "TaskPlan.Type" })
export type Type = typeof Type.Type

/**
 * Execution status of one task.
 *
 * A fresh plan only holds `pending` tasks. A scheduler moves a task through `ready`
 * (dependencies satisfied, admitted) and `waiting` (admitted, agent not started yet) to
 * `running`, then settles it as `completed`, `failed`, or `cancelled`. `skipped` records a
 * task that never ran because a dependency did not complete; it is terminal, not a failure
 * of the task itself. `interrupted` records a task the process stopped without being asked
 * to, such as an application shutdown; it cannot be assumed to have finished its work.
 */
export const Status = Schema.Literals([
  "pending",
  "ready",
  "waiting",
  "running",
  "completed",
  "failed",
  "cancelled",
  "skipped",
  "interrupted",
]).annotate({
  identifier: "TaskPlan.Status",
})
export type Status = typeof Status.Type

/** How much of the workspace a task has to read or change. */
export const Access = Schema.Literals(["none", "read", "write"]).annotate({ identifier: "TaskPlan.Access" })
export type Access = typeof Access.Type

/**
 * What a task does to the workspace, derived from its declared access and capabilities.
 *
 * `read` may run beside anything; every other class changes the tree or reaches outside it,
 * so tasks of those classes must not run beside each other in one workspace.
 */
export const Mutation = Schema.Literals(["read", "write", "git", "build", "external"]).annotate({
  identifier: "TaskPlan.Mutation",
})
export type Mutation = typeof Mutation.Type

/** Capability names that mean the task changes Git state. */
const gitCapabilities: ReadonlySet<string> = new Set(["git", "git.commit", "git.push", "git.checkout"])
/** Capability names that mean the task acts outside the workspace. */
const externalCapabilities: ReadonlySet<string> = new Set(["deploy", "publish", "release", "external"])
/** Capability names that mean the task writes files. */
const writeCapabilities: ReadonlySet<string> = new Set(["write", "edit", "patch"])

/**
 * Classifies a task by what it touches. Unknown capability names never escalate: a task is
 * only treated as mutating when its access or a capability this repository registers says so.
 */
export function mutation(task: Task): Mutation {
  if (task.capabilities.some((capability) => gitCapabilities.has(capability))) return "git"
  if (task.capabilities.some((capability) => externalCapabilities.has(capability))) return "external"
  // A verification task runs commands such as tests, which write build output and lock files.
  if (task.capabilities.includes("shell") || task.type === "verification") return "build"
  if (task.access === "write" || task.capabilities.some((capability) => writeCapabilities.has(capability)))
    return "write"
  return "read"
}

/** Whether two tasks of this class may run at the same time in one workspace. */
export function exclusive(task: Task): boolean {
  return mutation(task) !== "read"
}

/** A rough, deterministic estimate so a caller can compare tasks before running them. */
export const Cost = Schema.Struct({
  steps: PositiveInt,
  tokens: PositiveInt,
}).annotate({ identifier: "TaskPlan.Cost" })
export type Cost = typeof Cost.Type

export const Task = Schema.Struct({
  id: TaskID,
  /** Short label for the task, shown as written without adding requirements. */
  description: Schema.String.check(Schema.isMaxLength(200)),
  /** What the task has to accomplish. */
  objective: Schema.String.check(Schema.isMaxLength(2_000)),
  type: Type,
  /** The agent expected to take the task. */
  agent: Agent.ID,
  /** Tools the task needs; an agent that denies one cannot take it. */
  capabilities: Schema.Array(Schema.String),
  dependencies: Schema.Array(TaskID),
  expectedOutput: Schema.String.check(Schema.isMaxLength(500)),
  status: Status,
  access: Access,
  cost: optional(Cost),
}).annotate({ identifier: "TaskPlan.Task" })
export type Task = typeof Task.Type

export const Plan = Schema.Struct({
  id: ID,
  /** The user request the plan answers, unchanged. */
  request: Schema.String.check(Schema.isMaxLength(20_000)),
  tasks: Schema.Array(Task),
}).annotate({ identifier: "TaskPlan.Plan" })
export type Plan = typeof Plan.Type

export const IssueCode = Schema.Literals([
  "empty-plan",
  "too-many-tasks",
  "duplicate-task",
  "self-dependency",
  "unknown-dependency",
  "cyclic-dependency",
  "unknown-agent",
]).annotate({ identifier: "TaskPlan.IssueCode" })
export type IssueCode = typeof IssueCode.Type

export const Issue = Schema.Struct({
  code: IssueCode,
  task: optional(TaskID),
  message: Schema.String,
}).annotate({ identifier: "TaskPlan.Issue" })
export type Issue = typeof Issue.Type

/** Statuses a task never leaves. */
export const Terminal: ReadonlySet<Status> = new Set(["completed", "failed", "cancelled", "skipped", "interrupted"])

/**
 * Whether a failed task may simply be run again. Only a task that changes nothing is safe to
 * repeat: a write, a build, a Git command, or an external call may already have had an
 * effect that nobody has checked.
 */
export function retryable(task: Task): boolean {
  return mutation(task) === "read"
}

/** Statuses that satisfy a dependency. `skipped` and `cancelled` never do. */
const satisfied: ReadonlySet<Status> = new Set(["completed"])

/**
 * Orders tasks so every task follows the tasks it depends on. Task order breaks ties, so
 * the same plan always produces the same order. Tasks left out form a cycle; they keep
 * their plan order so the caller can report them.
 */
export function order(plan: Plan): { readonly tasks: TaskID[]; readonly cycle: TaskID[] } {
  const known = new Set<string>(plan.tasks.map((task) => task.id))
  // Unknown and self dependencies are reported on their own; they cannot deadlock ordering.
  const edges = new Map(
    plan.tasks.map((task) => [
      task.id,
      task.dependencies.filter((dependency) => dependency !== task.id && known.has(dependency)),
    ]),
  )
  const remaining = new Map(plan.tasks.map((task) => [task.id, edges.get(task.id)!.length]))
  const queue = plan.tasks.filter((task) => remaining.get(task.id) === 0).map((task) => task.id)
  const ordered: TaskID[] = []
  while (queue.length > 0) {
    const next = queue.shift()!
    ordered.push(next)
    for (const task of plan.tasks) {
      if (!edges.get(task.id)!.includes(next)) continue
      const count = (remaining.get(task.id) ?? 0) - 1
      remaining.set(task.id, count)
      if (count === 0) queue.push(task.id)
    }
  }
  if (ordered.length === plan.tasks.length) return { tasks: ordered, cycle: [] }
  const settled = new Set(ordered)
  return { tasks: ordered, cycle: plan.tasks.filter((task) => !settled.has(task.id)).map((task) => task.id) }
}

/**
 * Tasks that can start now: still pending, with every dependency completed. A dependency
 * that failed, was cancelled, or was skipped never satisfies its dependents, so unrelated
 * work is never blocked by another task while blocked work is never run early.
 */
export function ready(tasks: readonly Task[]): readonly TaskID[] {
  const completed = new Set(tasks.filter((task) => satisfied.has(task.status)).map((task) => task.id))
  return tasks
    .filter((task) => task.status === "pending" && task.dependencies.every((dependency) => completed.has(dependency)))
    .map((task) => task.id)
}

export interface ValidationOptions {
  /** Agent IDs that may be assigned. Omitted skips the assignment check. */
  readonly agents?: readonly string[]
  readonly maxTasks?: number
}

/** Collects every reason a plan must not run. An empty result means the plan is usable. */
export function validate(plan: Plan, options: ValidationOptions = {}): readonly Issue[] {
  const issues: Issue[] = []
  if (plan.tasks.length === 0) issues.push({ code: "empty-plan", message: "A plan needs at least one task." })
  if (options.maxTasks !== undefined && plan.tasks.length > options.maxTasks)
    issues.push({
      code: "too-many-tasks",
      message: `The plan has ${plan.tasks.length} tasks, above the configured limit of ${options.maxTasks}.`,
    })

  const known = new Set<string>(plan.tasks.map((task) => task.id))
  const seen = new Set<string>()
  for (const task of plan.tasks) {
    if (seen.has(task.id))
      issues.push({ code: "duplicate-task", task: task.id, message: `Task ${task.id} appears more than once.` })
    seen.add(task.id)
    for (const dependency of task.dependencies) {
      if (dependency === task.id)
        issues.push({ code: "self-dependency", task: task.id, message: `Task ${task.id} depends on itself.` })
      else if (!known.has(dependency))
        issues.push({
          code: "unknown-dependency",
          task: task.id,
          message: `Task ${task.id} depends on unknown task ${dependency}.`,
        })
    }
    if (options.agents !== undefined && !options.agents.includes(task.agent))
      issues.push({
        code: "unknown-agent",
        task: task.id,
        message: `Task ${task.id} is assigned to unknown agent ${task.agent}.`,
      })
  }

  const { cycle } = order(plan)
  if (cycle.length > 0)
    issues.push({
      code: "cyclic-dependency",
      task: cycle[0],
      message: `Tasks form a dependency cycle: ${cycle.join(", ")}.`,
    })
  return issues
}
