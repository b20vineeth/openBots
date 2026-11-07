export * as TaskPlanView from "./task-plan-view.js"

import { Schema } from "effect"
import { Agent } from "./agent.js"
import { optional, NonNegativeInt } from "./schema.js"
import { TaskPlan } from "./task-plan.js"
import { TaskPlanRevision } from "./task-plan-revision.js"
import { TaskResult } from "./task-result.js"

/**
 * What a client reads to render a plan.
 *
 * This is a read model, not the execution contract: it carries the persisted state a panel can
 * show and the controls a task currently accepts, and nothing a client could mistake for having
 * started work. The scheduler remains the only thing that acts on a control request.
 */

export const Task = Schema.Struct({
  id: TaskPlan.TaskID,
  description: Schema.String,
  objective: Schema.String,
  type: TaskPlan.Type,
  agent: Agent.ID,
  access: TaskPlan.Access,
  status: TaskPlan.Status,
  dependencies: Schema.Array(TaskPlan.TaskID),
  attempts: NonNegativeInt,
  /** Why the task is where it is, including a dependency that blocked it. */
  reason: optional(Schema.String),
  error: optional(Schema.String),
  startedAt: optional(NonNegativeInt),
  completedAt: optional(NonNegativeInt),
  /** What the plan said would make this task verifiably done. */
  acceptance: optional(Schema.String),
  /** Lower runs first among tasks that become ready together. */
  priority: NonNegativeInt,
  /** The task's own summary, from its stored result envelope. */
  summary: optional(Schema.String),
  /** Pointers the task recorded as proof, so a reader can check the work itself. */
  evidence: Schema.Array(TaskResult.Evidence),
  /** The controls this status accepts; a client shows only these. */
  controls: Schema.Array(TaskPlan.Control),
}).annotate({ identifier: "TaskPlanView.Task" })
export type Task = typeof Task.Type

export const Plan = Schema.Struct({
  id: TaskPlan.ID,
  request: Schema.String,
  status: TaskPlan.PlanStatus,
  /** Whether a person paused the plan, so no new task is admitted. */
  paused: Schema.Boolean,
  /** The latest applied revision; an edit must name the revision it was written against. */
  revision: NonNegativeInt,
  createdAt: NonNegativeInt,
  tasks: Schema.Array(Task),
  /** Applied revisions, newest first, for the panel's history and undo. */
  revisions: Schema.Array(TaskPlanRevision.Revision),
}).annotate({ identifier: "TaskPlanView.Plan" })
export type Plan = typeof Plan.Type

export const Snapshot = Schema.Struct({
  /** Newest first, so the panel can show the current plan and still keep history. */
  plans: Schema.Array(Plan),
}).annotate({ identifier: "TaskPlanView.Snapshot" })
export type Snapshot = typeof Snapshot.Type

export const ControlRequest = Schema.Struct({
  planID: TaskPlan.ID,
  /** Omitted to control the whole plan. */
  taskID: optional(TaskPlan.TaskID),
  action: TaskPlan.Control,
  /** Shown in the audit trail and the recorded reason. */
  reason: optional(Schema.String),
}).annotate({ identifier: "TaskPlanView.ControlRequest" })
export type ControlRequest = typeof ControlRequest.Type

export const ControlResponse = Schema.Struct({
  /** Whether the scheduler accepted and applied the action. */
  accepted: Schema.Boolean,
  action: TaskPlan.Control,
  /** The task status after the action, when the scheduler applied it. */
  status: optional(TaskPlan.Status),
  /** Why it was refused, or what happened, for display next to the task. */
  message: optional(Schema.String),
}).annotate({ identifier: "TaskPlanView.ControlResponse" })
export type ControlResponse = typeof ControlResponse.Type

/** The evidence envelope a completed task exposes for review. */
export const Evidence = Schema.Array(TaskResult.Evidence)
export type Evidence = typeof Evidence.Type
