export * as TaskReport from "./task-report.js"

import { Schema } from "effect"
import { Agent } from "./agent.js"
import { optional } from "./schema.js"
import { TaskPlan } from "./task-plan.js"
import { TaskResult } from "./task-result.js"

/**
 * One answer built from every task of a plan.
 *
 * A report is derived, never authored by a model: it restates what the plan actually
 * settled, which evidence it carries, and which parts are still unverified. That is what
 * keeps a final response from claiming work that never ran.
 */

export const Outcome = Schema.Literals(["completed", "partial", "failed", "cancelled"]).annotate({
  identifier: "TaskReport.Outcome",
})
export type Outcome = typeof Outcome.Type

/** `verified` means it ran and succeeded; `failed` that it ran and did not; `not-run` neither. */
export const CheckState = Schema.Literals(["verified", "failed", "not-run"]).annotate({
  identifier: "TaskReport.CheckState",
})
export type CheckState = typeof CheckState.Type

export const Check = Schema.Struct({
  name: Schema.String,
  state: CheckState,
  /** The task that produced this check, when one did. */
  task: optional(TaskPlan.TaskID),
  detail: optional(Schema.String),
}).annotate({ identifier: "TaskReport.Check" })
export type Check = typeof Check.Type

export const Entry = Schema.Struct({
  taskID: TaskPlan.TaskID,
  agent: Agent.ID,
  status: TaskPlan.Status,
  mutation: TaskPlan.Mutation,
  durationMs: optional(Schema.Number),
  /** The task's own words, split and bounded; not a transcript. */
  findings: Schema.Array(Schema.String),
  evidence: Schema.Array(TaskResult.Evidence),
  changedFiles: Schema.Array(Schema.String),
  warnings: Schema.Array(Schema.String),
  error: optional(Schema.String),
  /** False when the task claims work the report could not confirm. */
  verified: Schema.Boolean,
  /** Why it is not verified, when it is not. */
  unverified: optional(Schema.String),
}).annotate({ identifier: "TaskReport.Entry" })
export type Entry = typeof Entry.Type

/** One finding, with every task that reported it. Two sources mean it was duplicated. */
export const Finding = Schema.Struct({
  text: Schema.String,
  sources: Schema.Array(TaskPlan.TaskID),
}).annotate({ identifier: "TaskReport.Finding" })
export type Finding = typeof Finding.Type

/** Two tasks said opposite things about the same subject. */
export const Contradiction = Schema.Struct({
  left: Schema.Struct({ task: TaskPlan.TaskID, finding: Schema.String }),
  right: Schema.Struct({ task: TaskPlan.TaskID, finding: Schema.String }),
}).annotate({ identifier: "TaskReport.Contradiction" })
export type Contradiction = typeof Contradiction.Type

export const Report = Schema.Struct({
  planID: TaskPlan.ID,
  outcome: Outcome,
  entries: Schema.Array(Entry),
  findings: Schema.Array(Finding),
  contradictions: Schema.Array(Contradiction),
  changedFiles: Schema.Array(Schema.String),
  verification: Schema.Array(Check),
  /** Everything the reader must not assume is done. */
  unresolved: Schema.Array(Schema.String),
  startedAt: Schema.Number,
  completedAt: optional(Schema.Number),
  durationMs: optional(Schema.Number),
}).annotate({ identifier: "TaskReport.Report" })
export type Report = typeof Report.Type

/** Caps for what a report repeats, so a large plan stays readable. */
export const Bounds = {
  findingsPerTask: 5,
  findings: 40,
  finding: 400,
  evidencePerTask: 6,
  changedFiles: 30,
  contradictions: 10,
  checks: 12,
  unresolved: 20,
  unresolvedLine: 400,
  text: 6_000,
} as const
