export * as TaskResult from "./task-result.js"

import { Schema } from "effect"
import { Agent } from "./agent.js"
import { Project } from "./project.js"
import { optional } from "./schema.js"
import { SessionID } from "./session-id.js"
import { TaskPlan } from "./task-plan.js"

/**
 * What one finished task tells the tasks that depend on it.
 *
 * A result is a summary plus references, never a transcript: it carries no conversation,
 * tool output, environment, or credentials. `normalize` is the boundary a result crosses
 * before another agent sees it — it bounds every field and removes secret-shaped text a
 * model may have copied into its summary.
 */

export const Status = Schema.Literals(["completed", "failed", "cancelled", "skipped", "interrupted"]).annotate({
  identifier: "TaskResult.Status",
})
export type Status = typeof Status.Type

export const Evidence = Schema.Struct({
  kind: Schema.Literals(["session", "file", "command", "unit_test", "url", "e2e_test", "browser"]),
  /**
   * Where to look: a session ID, a workspace path, a command, a URL, a Playwright result file
   * for `e2e_test`, or an artifact path for `browser`.
   */
  reference: Schema.String,
  note: optional(Schema.String),
  /**
   * `failed` marks a check that really ran and did not pass. `not_run` marks evidence that exists
   * but never executed (blocked or cancelled), so it cannot aggregate into a passing verification.
   * Absent means merely recorded.
   */
  status: optional(Schema.Literals(["recorded", "failed", "not_run"])),
}).annotate({ identifier: "TaskResult.Evidence" })
export type Evidence = typeof Evidence.Type

/** A file two tasks changed while both were running. */
export const Conflict = Schema.Struct({
  file: Schema.String,
  /** The other task that changed the same file at the same time. */
  task: TaskPlan.TaskID,
}).annotate({ identifier: "TaskResult.Conflict" })
export type Conflict = typeof Conflict.Type

export const Result = Schema.Struct({
  planID: TaskPlan.ID,
  taskID: TaskPlan.TaskID,
  agent: Agent.ID,
  status: Status,
  /** What the task did or found, in its own words. */
  summary: Schema.String,
  /** Pointers a dependent task can follow, instead of copied tool output. */
  evidence: Schema.Array(Evidence),
  changedFiles: Schema.Array(Schema.String),
  warnings: Schema.Array(Schema.String),
  /** Overlapping changes another task made to the same file at the same time. */
  conflicts: Schema.Array(Conflict),
  error: optional(Schema.String),
  /** The child Session that produced the result, when the task ran in one. */
  sessionID: optional(SessionID),
  /** The project the result belongs to; a result never crosses into another project. */
  projectID: optional(Project.ID),
}).annotate({ identifier: "TaskResult.Result" })
export type Result = typeof Result.Type

/** Caps applied when a result leaves the task that produced it. */
export const Bounds = {
  summary: 2_000,
  error: 1_000,
  evidence: 8,
  reference: 500,
  note: 300,
  changedFiles: 20,
  warnings: 5,
  warning: 300,
  conflicts: 20,
} as const

/**
 * Credential shapes worth removing from anything another agent reads. This is a safety net
 * for text a model chose to repeat, not a scanner: nothing else is copied between tasks.
 */
const secrets: readonly RegExp[] = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g,
  /\b(?:sk|rk)-[A-Za-z0-9_-]{16,}/g,
  /\bgh[pousr]_[A-Za-z0-9]{20,}/g,
  /\bgithub_pat_[A-Za-z0-9_]{20,}/g,
  /\bAKIA[0-9A-Z]{16}\b/g,
  /\bxox[abposr]-[A-Za-z0-9-]{10,}/g,
  /\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}/g,
  /\bBearer\s+[A-Za-z0-9._~+/-]{16,}=*/g,
  /\b(?:api[_-]?key|access[_-]?token|client[_-]?secret|password|passwd)\s*[:=]\s*["']?[^\s"',]{12,}/gi,
]

/** Replaces secret-shaped text with `[redacted]`. */
export function redact(text: string): string {
  return secrets.reduce((value, pattern) => value.replace(pattern, "[redacted]"), text)
}

export function truncate(text: string, max: number): string {
  if (text.length <= max) return text
  return text.slice(0, Math.max(0, max - 1)).trimEnd() + "…"
}

/** Deduplicates by key, keeping the first occurrence so ordering stays deterministic. */
function unique<T>(values: readonly T[], key: (value: T) => string = String): readonly T[] {
  const seen = new Set<string>()
  return values.filter((value) => {
    const id = key(value)
    if (seen.has(id)) return false
    seen.add(id)
    return true
  })
}

/**
 * Applies every bound and redaction to a result. Cheap and pure, so both the scheduler and
 * whoever renders a result can call it rather than trusting the other side.
 */
export function normalize(result: Result): Result {
  return {
    ...result,
    summary: truncate(redact(result.summary), Bounds.summary),
    evidence: unique(
      result.evidence.map((item) => ({
        ...item,
        reference: truncate(redact(item.reference), Bounds.reference),
        ...(item.note === undefined ? {} : { note: truncate(redact(item.note), Bounds.note) }),
      })),
      (item) => `${item.kind}:${item.reference}`,
    ).slice(0, Bounds.evidence),
    changedFiles: unique(result.changedFiles.map((file) => truncate(file, Bounds.reference))).slice(
      0,
      Bounds.changedFiles,
    ),
    warnings: unique(result.warnings.map((warning) => truncate(redact(warning), Bounds.warning))).slice(
      0,
      Bounds.warnings,
    ),
    conflicts: unique(
      result.conflicts.map((conflict) => ({ ...conflict, file: truncate(conflict.file, Bounds.reference) })),
      (conflict) => `${conflict.task}:${conflict.file}`,
    ).slice(0, Bounds.conflicts),
    ...(result.error === undefined ? {} : { error: truncate(redact(result.error), Bounds.error) }),
  }
}
