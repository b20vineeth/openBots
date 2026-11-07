export * as TaskPlanRevision from "./task-plan-revision.js"

import { Schema } from "effect"
import { Agent } from "./agent.js"
import { optional, NonNegativeInt } from "./schema.js"
import { TaskPlan } from "./task-plan.js"

/**
 * One edit a person or the planner asks to make to a plan.
 *
 * Operations carry task IDs, never positions, so an edit made against one revision cannot
 * silently apply to a different task after another edit landed. Applying them is the
 * scheduler's job: it rejects an operation that would change work already running or finished,
 * validates the resulting graph, and records the revision.
 */

export const Priority = NonNegativeInt.annotate({ identifier: "TaskPlanRevision.Priority" })
export type Priority = typeof Priority.Type

export const Operation = Schema.Union([
  /** A task that did not exist in the plan yet. Its ID must be new. */
  Schema.Struct({ type: Schema.Literal("add"), task: TaskPlan.Task }),
  /** Changes to a task's instructions. Only allowed while it has not started. */
  Schema.Struct({
    type: Schema.Literal("update"),
    taskID: TaskPlan.TaskID,
    description: optional(Schema.String.check(Schema.isMaxLength(200))),
    objective: optional(Schema.String.check(Schema.isMaxLength(2_000))),
    acceptance: optional(Schema.String.check(Schema.isMaxLength(500))),
    agent: optional(Agent.ID),
  }),
  /** Removes a task that never ran. A task with dependents needs them handled first. */
  Schema.Struct({ type: Schema.Literal("remove"), taskID: TaskPlan.TaskID }),
  /** Settles a task as skipped without pretending it succeeded. */
  Schema.Struct({ type: Schema.Literal("skip"), taskID: TaskPlan.TaskID }),
  Schema.Struct({ type: Schema.Literal("priority"), taskID: TaskPlan.TaskID, priority: Priority }),
  /** Replaces the whole dependency list of one task. */
  Schema.Struct({
    type: Schema.Literal("dependencies"),
    taskID: TaskPlan.TaskID,
    dependencies: Schema.Array(TaskPlan.TaskID),
  }),
  /** A complete order for the unstarted tasks; tasks left out keep their relative order. */
  Schema.Struct({ type: Schema.Literal("reorder"), order: Schema.Array(TaskPlan.TaskID) }),
]).annotate({ identifier: "TaskPlanRevision.Operation" })
export type Operation = typeof Operation.Type

/** One line of the change summary a preview shows before anything is applied. */
export const Change = Schema.Struct({
  kind: Schema.Literals(["added", "modified", "removed", "skipped", "dependency", "priority", "reordered"]),
  taskID: optional(TaskPlan.TaskID),
  detail: Schema.String,
}).annotate({ identifier: "TaskPlanRevision.Change" })
export type Change = typeof Change.Type

/**
 * What a revision would do, computed from the persisted plan and the live run.
 *
 * A preview is not permission to apply: `valid` says the graph survives validation, and
 * `affectedRunning` lists the tasks a person must pause or cancel first.
 */
export const Preview = Schema.Struct({
  planID: TaskPlan.ID,
  /** The revision the proposal was computed against. Applying a stale one is refused. */
  baseRevision: NonNegativeInt,
  nextRevision: NonNegativeInt,
  changes: Schema.Array(Change),
  /** Empty when the revised graph is usable. */
  issues: Schema.Array(TaskPlan.Issue),
  /** Running or waiting tasks the edit would touch, which must be stopped first. */
  affectedRunning: Schema.Array(TaskPlan.TaskID),
  /** Tasks that would keep running untouched under the new plan. */
  unaffected: Schema.Array(TaskPlan.TaskID),
  valid: Schema.Boolean,
  requiresConfirmation: Schema.Boolean,
  summary: Schema.String,
}).annotate({ identifier: "TaskPlanRevision.Preview" })
export type Preview = typeof Preview.Type

export const Request = Schema.Struct({
  planID: TaskPlan.ID,
  /** The revision this edit was written against. A mismatch is a stale edit. */
  baseRevision: NonNegativeInt,
  operations: Schema.Array(Operation),
  /** Omitted means preview only; nothing changes until a request applies it. */
  apply: optional(Schema.Boolean),
  reason: optional(Schema.String.check(Schema.isMaxLength(500))),
  /** `user` for an edit made in the panel, `planner` for a generated proposal. */
  actor: optional(Schema.String.check(Schema.isMaxLength(40))),
}).annotate({ identifier: "TaskPlanRevision.Request" })
export type Request = typeof Request.Type

export const Response = Schema.Struct({
  /** Whether the revision was recorded. A preview is never applied. */
  applied: Schema.Boolean,
  preview: Preview,
  /** Why a request could not be applied, when it could not. */
  message: optional(Schema.String),
}).annotate({ identifier: "TaskPlanRevision.Response" })
export type Response = typeof Response.Type

/** One recorded revision, as the history in the panel reads it. */
export const Revision = Schema.Struct({
  planID: TaskPlan.ID,
  revision: NonNegativeInt,
  previousRevision: NonNegativeInt,
  actor: Schema.String,
  reason: optional(Schema.String),
  changes: Schema.Array(Change),
  timeCreated: NonNegativeInt,
}).annotate({ identifier: "TaskPlanRevision.Revision" })
export type Revision = typeof Revision.Type

/**
 * The tasks a set of operations would leave behind, computed without touching the plan.
 *
 * Pure, so a preview and the scheduler's validation cannot disagree about what an edit means.
 */
export function apply(tasks: readonly TaskPlan.Task[], operations: readonly Operation[]): readonly TaskPlan.Task[] {
  let current = [...tasks]
  for (const operation of operations) {
    switch (operation.type) {
      case "add":
        current = [...current, operation.task]
        break
      case "update":
        current = current.map((task) =>
          task.id === operation.taskID
            ? {
                ...task,
                ...(operation.description === undefined ? {} : { description: operation.description }),
                ...(operation.objective === undefined ? {} : { objective: operation.objective }),
                ...(operation.acceptance === undefined ? {} : { acceptance: operation.acceptance }),
                ...(operation.agent === undefined ? {} : { agent: operation.agent }),
              }
            : task,
        )
        break
      case "remove":
        current = current.filter((task) => task.id !== operation.taskID)
        break
      case "skip":
        current = current.map((task) =>
          task.id === operation.taskID ? { ...task, status: "skipped" as const } : task,
        )
        break
      case "priority":
        current = current.map((task) =>
          task.id === operation.taskID ? { ...task, priority: operation.priority } : task,
        )
        break
      case "dependencies":
        current = current.map((task) =>
          task.id === operation.taskID ? { ...task, dependencies: operation.dependencies } : task,
        )
        break
      case "reorder": {
        // The order names unstarted tasks; anything else keeps its place in the plan.
        const ranked = new Map(operation.order.map((task, index) => [task, index]))
        const untouched = current.filter((task) => !ranked.has(task.id))
        const reordered = current
          .filter((task) => ranked.has(task.id))
          .toSorted((left, right) => ranked.get(left.id)! - ranked.get(right.id)!)
        current = [...reordered, ...untouched]
        break
      }
    }
  }
  return current
}
