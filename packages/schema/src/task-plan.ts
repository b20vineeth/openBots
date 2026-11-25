export * as TaskPlan from "./task-plan.js"

import { Schema } from "effect"
import { Agent } from "./agent.js"
import { optional, NonNegativeInt, PositiveInt } from "./schema.js"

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
 * Execution status of one task; the one vocabulary the scheduler, the durable store and the
 * task center share.
 *
 * A fresh plan only holds `pending` tasks. A scheduler moves a task through `ready`
 * (dependencies satisfied, admitted) and `waiting` (admitted, agent not started yet) to
 * `running`, then settles it as `completed`, `failed`, or `cancelled`. `waiting_for_approval`
 * and `paused` are the two non-running holds a person can put a task in. `skipped` records a
 * task that never ran because a dependency did not complete; it is terminal, not a failure
 * of the task itself. `interrupted` records a task the process stopped without being asked
 * to, such as an application shutdown; it cannot be assumed to have finished its work, so it
 * is never treated as a failure and never repeated without authorization.
 */
export const Status = Schema.Literals([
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
  /**
   * The task this one was split out of, when a plan nests work one level below another task.
   * Omitted by a flat plan, which is every plan the current planner produces.
   */
  parent: optional(TaskID),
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
  /**
   * What makes this task verifiably done. A plan states it up front so a finished task is
   * checked against a criterion instead of being trusted because an agent answered.
   */
  acceptance: optional(Schema.String.check(Schema.isMaxLength(500))),
  /** Lower runs first among tasks that are ready at the same time. Omitted means 0. */
  priority: optional(NonNegativeInt),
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

/**
 * Statuses a task has settled in. A settled task never re-enters work on its own; the only way out
 * is the explicit retry reopen below, which returns a failed or interrupted task to `ready`.
 */
export const Terminal: ReadonlySet<Status> = new Set(["completed", "failed", "cancelled", "skipped", "interrupted"])

/**
 * Whether a failed task may simply be run again. Only a task that changes nothing is safe to
 * repeat: a write, a build, a Git command, or an external call may already have had an
 * effect that nobody has checked.
 */
export function retryable(task: Task): boolean {
  return mutation(task) === "read"
}

/**
 * Every status a task may move to from each status. Re-applying the status a task already has
 * is allowed and idempotent, so a repeated durable event never changes anything; a finished task
 * has no outgoing transition, so late or duplicated completions can never revive work. The one
 * exception is a person's retry: a failed or interrupted task may be reopened as `ready`, which
 * is the only way the scheduler records a fresh attempt.
 *
 * `waiting_for_approval` and `paused` are holds: a held task goes back to `ready` (or straight
 * to `running` when a person releases it into work that was already admitted) before it can
 * settle, and a hold may itself be cancelled, interrupted or rejected.
 */
const transitions: Readonly<Record<Status, readonly Status[]>> = {
  pending: ["ready", "waiting_for_approval", "paused", "cancelled", "skipped", "interrupted"],
  ready: ["waiting", "waiting_for_approval", "running", "paused", "failed", "cancelled", "skipped", "interrupted"],
  waiting: ["waiting_for_approval", "running", "paused", "failed", "cancelled", "skipped", "interrupted"],
  waiting_for_approval: ["ready", "waiting", "running", "paused", "cancelled", "skipped", "interrupted"],
  running: ["completed", "failed", "cancelled", "paused", "waiting_for_approval", "interrupted"],
  paused: ["ready", "waiting", "running", "waiting_for_approval", "cancelled", "interrupted"],
  completed: [],
  failed: ["ready"],
  cancelled: [],
  skipped: [],
  interrupted: ["ready"],
}

/** Whether a task may hold this status after holding `from`. Same-status writes are idempotent. */
export function canTransition(from: Status, to: Status): boolean {
  return from === to || transitions[from].includes(to)
}

/** Every status this one may move to. */
export function next(from: Status): readonly Status[] {
  return transitions[from]
}

/**
 * What a person may ask a task to do from the task panel or the API.
 *
 * These are requests, never proof: a pause is acknowledged only once the scheduler has stopped
 * the attempt, and a retry is only accepted for work that is not claimed to have finished. The
 * scheduler is the only place that decides whether an action applies, and it records what it
 * actually did.
 */
export const Control = Schema.Literals([
  "pause",
  "resume",
  "retry",
  "cancel",
  "skip",
  "approve",
  "deny",
]).annotate({ identifier: "TaskPlan.Control" })
export type Control = typeof Control.Type

/** Which controls a task in this status may accept. A control outside this set is rejected. */
const controls: Readonly<Record<Control, readonly Status[]>> = {
  pause: ["ready", "waiting", "running"],
  resume: ["paused"],
  retry: ["failed", "interrupted"],
  cancel: ["pending", "ready", "waiting", "waiting_for_approval", "running", "paused"],
  skip: ["pending", "ready", "paused", "waiting_for_approval"],
  approve: ["waiting_for_approval"],
  deny: ["waiting_for_approval"],
}

/** Whether this action applies to a task in `status`. */
export function controlAllowed(status: Status, action: Control): boolean {
  return controls[action].includes(status)
}

/** Every control a task in this status accepts, in a stable order for a menu. */
export function controlsFor(status: Status): readonly Control[] {
  const order: readonly Control[] = ["pause", "resume", "retry", "approve", "deny", "skip", "cancel"]
  return order.filter((action) => controlAllowed(status, action))
}

/**
 * Why a task cannot start yet, derived from its dependencies rather than stored as another
 * status: dependency blocking is a reason a task is still `pending`, never a competing state.
 * `undefined` means nothing is blocking it.
 */
export function blocked(task: Task, statuses: ReadonlyMap<TaskID, Status>): string | undefined {
  if (task.status !== "pending") return undefined
  const unmet = task.dependencies.filter((dependency) => statuses.get(dependency) !== "completed")
  if (unmet.length === 0) return undefined
  return unmet.length === 1 ? `Waiting for ${unmet[0]}.` : `Waiting for ${unmet.join(", ")}.`
}

/**
 * The status of a whole plan, folded from its tasks. A plan with any unsettled task is still
 * pending; a plan that was cancelled or interrupted is cancelled, never failed.
 */
export const PlanStatus = Schema.Literals(["pending", "completed", "failed", "cancelled"]).annotate({
  identifier: "TaskPlan.PlanStatus",
})
export type PlanStatus = typeof PlanStatus.Type

export function planStatus(statuses: readonly Status[]): PlanStatus {
  if (statuses.some((status) => !Terminal.has(status))) return "pending"
  if (statuses.some((status) => status === "cancelled" || status === "interrupted")) return "cancelled"
  return statuses.every((status) => status === "completed") ? "completed" : "failed"
}

/**
 * The statuses the `todowrite` tool has always used, kept as its own vocabulary and mapped
 * here so an interactive checklist and a scheduled task graph agree on what a task is doing.
 */
export const TodoStatus = Schema.Literals(["pending", "in_progress", "completed", "failed", "blocked", "cancelled"])
export type TodoStatus = typeof TodoStatus.Type

/**
 * Maps one checklist item onto the unified model. `blocked` is a pending task with a reason,
 * not a status of its own, and the two "doing something now" names collapse into `running`.
 */
export function fromTodo(status: TodoStatus): { readonly status: Status; readonly reason?: string } {
  switch (status) {
    case "pending":
      return { status: "pending" }
    case "in_progress":
      return { status: "running" }
    case "completed":
      return { status: "completed" }
    case "failed":
      return { status: "failed" }
    case "blocked":
      return { status: "pending", reason: "Blocked by an unmet dependency." }
    case "cancelled":
      return { status: "cancelled" }
  }
}

/**
 * Maps a task result onto the unified model. Every result status already exists in it; the
 * mapping is named so a reader never has to assume the two vocabularies happen to agree.
 */
export function fromResult(status: "completed" | "failed" | "cancelled" | "skipped" | "interrupted"): Status {
  return status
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
