export * as Task from "./task.js"

import { DateTime, Schema } from "effect"
import { Project } from "./project.js"
import { ProjectV2 } from "./project-v2.js"
import { Shell } from "./shell.js"
import { Pty } from "./pty.js"
import { NonNegativeInt, optional, PositiveInt } from "./schema.js"

/**
 * Read-only Task Center contract (WP-09 package, WP-09.02).
 *
 * A task is a projection over existing orchestration — a session drain, a subagent
 * child session, a background shell, or a terminal — never a new unit of execution.
 * Nothing here starts, cancels or reschedules work: the contract maps existing models
 * and events onto one row shape, merges duplicate and out-of-order observations, and
 * bounds what is retained.
 *
 * Times are Unix epoch milliseconds. A timestamp the source does not record stays
 * absent; nothing is estimated to fill a gap.
 */

// ---------------------------------------------------------------------------------------------
// Vocabulary

export const Type = Schema.Literals(["conversation", "subagent", "shell", "terminal"]).annotate({
  identifier: "Task.Type",
})
export type Type = typeof Type.Type

export const State = Schema.Literals(["queued", "running", "completed", "failed", "cancelled", "unknown"]).annotate({
  identifier: "Task.State",
})
export type State = typeof State.Type

const TERMINAL: ReadonlySet<State> = new Set(["completed", "failed", "cancelled"])

export const isTerminal = (state: State) => TERMINAL.has(state)

/**
 * Stable identity: the native ID of the work (session, shell or PTY). IDs are unique across
 * types because each source prefixes its own (`ses_`, `sh_`, `pty_`), so an event can address
 * a row without knowing its type.
 */
// A native ID from one of the sources (`ses_`, `sh_`, `pty_`). It stays an unbranded string so the
// generated client types match the contract exactly; the source prefix already namespaces it.
export const ID = Schema.String.pipe(Schema.annotate({ identifier: "Task.ID" }))
export type ID = typeof ID.Type

export const Progress = Schema.Struct({
  kind: Schema.Literals(["step", "tool", "queued"]),
  label: Schema.String.check(Schema.isMaxLength(200)),
  at: NonNegativeInt,
}).annotate({ identifier: "Task.Progress" })
export type Progress = typeof Progress.Type

/**
 * A sanitized error. `redacted` records that the message was changed to remove a credential,
 * so a consumer can tell "nothing was there" from "we removed something".
 */
export const ErrorSummary = Schema.Struct({
  type: Schema.String.check(Schema.isMaxLength(120)),
  message: Schema.String.check(Schema.isMaxLength(500)),
  redacted: Schema.Boolean,
}).annotate({ identifier: "Task.Error" })
export type ErrorSummary = typeof ErrorSummary.Type

export const Target = Schema.Union([
  Schema.Struct({ kind: Schema.tag("session"), sessionID: ID }),
  Schema.Struct({ kind: Schema.tag("shell"), shellID: ID }),
  Schema.Struct({ kind: Schema.tag("terminal"), ptyID: ID }),
]).pipe(Schema.toTaggedUnion("kind"), Schema.annotate({ identifier: "Task.Target" }))
export type Target = typeof Target.Type

export const Actions = Schema.Struct({
  open: Schema.Boolean,
  cancel: Schema.Boolean,
}).annotate({ identifier: "Task.Actions" })
export type Actions = typeof Actions.Type

/**
 * A complete row. `type` is fixed at creation; `id` is the native ID of the work.
 */
export const Row = Schema.Struct({
  id: ID,
  type: Type,
  title: Schema.String.check(Schema.isMaxLength(200)),
  projectID: Project.ID,
  projectV2ID: optional(ProjectV2.ID),
  conversationID: optional(ID),
  parentTaskID: optional(ID),
  state: State,
  startedAt: optional(NonNegativeInt),
  completedAt: optional(NonNegativeInt),
  progress: optional(Progress),
  error: optional(ErrorSummary),
  target: Target,
  actions: Actions,
}).annotate({ identifier: "Task.Row" })
export type Row = typeof Row.Type

/**
 * A partial observation of a task. Mappers produce complete enough changes to create a row;
 * events produce patches that only apply to a row that already exists.
 */
export const Change = Schema.Struct({
  id: ID,
  type: Type,
  /** Source clock for this observation: `event.created`, or the snapshot time for a seed. */
  at: NonNegativeInt,
  title: optional(Schema.String.check(Schema.isMaxLength(200))),
  projectID: optional(Project.ID),
  projectV2ID: optional(ProjectV2.ID),
  conversationID: optional(ID),
  parentTaskID: optional(ID),
  state: optional(State),
  startedAt: optional(NonNegativeInt),
  completedAt: optional(NonNegativeInt),
  progress: optional(Progress),
  error: optional(ErrorSummary),
  /** The server owns the running execution, so it alone may offer cancellation. */
  owned: optional(Schema.Boolean),
}).annotate({ identifier: "Task.Change" })
export type Change = typeof Change.Type

export const Snapshot = Schema.Struct({
  at: NonNegativeInt,
  rows: Schema.Array(Row),
  truncated: Schema.Boolean,
}).annotate({ identifier: "Task.Snapshot" })
export type Snapshot = typeof Snapshot.Type

export const Limits = Schema.Struct({
  completed: PositiveInt,
  failed: PositiveInt,
}).annotate({ identifier: "Task.Limits" })
export type Limits = typeof Limits.Type

export const DEFAULT_LIMITS: Limits = { completed: 25, failed: 25 }

export const id = (value: string): ID => value

// ---------------------------------------------------------------------------------------------
// Status normalization

export type Evidence =
  | { readonly kind: "execution"; readonly outcome: "succeeded" | "failed" | "interrupted" }
  | { readonly kind: "job"; readonly status: "running" | "completed" | "error" | "cancelled" }
  | { readonly kind: "shell"; readonly status: Shell.Status; readonly exit?: number }
  | { readonly kind: "terminal"; readonly status: "running" | "exited"; readonly exitCode?: number }
  /** Admitted work that is waiting for a turn. */
  | { readonly kind: "enqueued" }
  /** A durable execution claim with no live owner: the process died mid-turn. */
  | { readonly kind: "claim" }

/**
 * Maps a native status onto the task vocabulary. A shell that exited without a code counts as
 * completed; only a recorded non-zero code is a failure, because the missing code is not
 * evidence of one.
 */
export function stateOf(evidence: Evidence): State {
  switch (evidence.kind) {
    case "execution":
      return evidence.outcome === "succeeded" ? "completed" : evidence.outcome === "failed" ? "failed" : "cancelled"
    case "job":
      return evidence.status === "running"
        ? "running"
        : evidence.status === "completed"
          ? "completed"
          : evidence.status === "error"
            ? "failed"
            : "cancelled"
    case "shell":
      if (evidence.status === "running") return "running"
      if (evidence.status === "timeout") return "failed"
      if (evidence.status === "killed") return "cancelled"
      return evidence.exit !== undefined && evidence.exit !== 0 ? "failed" : "completed"
    case "terminal":
      return evidence.status === "running"
        ? "running"
        : evidence.exitCode !== undefined && evidence.exitCode !== 0
          ? "failed"
          : "completed"
    case "enqueued":
      return "queued"
    case "claim":
      return "unknown"
  }
}

/**
 * Resolves the next state for one generation. The first terminal state wins (a duplicate or
 * later observation cannot rewrite history), running never downgrades to queued or unknown,
 * and a missing next state keeps the current one.
 */
export function normalize(current: State | undefined, next: State | undefined): State | undefined {
  if (next === undefined) return current
  if (current === undefined) return next
  if (isTerminal(current)) return current
  if (current === "running" && (next === "queued" || next === "unknown")) return current
  return next
}

// ---------------------------------------------------------------------------------------------
// Error sanitization

const REDACTIONS: ReadonlyArray<(input: string) => string> = [
  // `api_key=...`, `Bearer ...`, `password: ...` keep their label so the text still reads.
  (input) =>
    input.replace(
      /(?:api[_-]?key|access[_-]?token|auth[_-]?token|secret|password|bearer)[=:\s]+["']?([a-zA-Z0-9_\-.]{12,})["']?/gi,
      (match, captured: string) => match.replace(captured, "[REDACTED]"),
    ),
  (input) => input.replace(/\b(?:sk|rk)-[a-zA-Z0-9_-]{16,}\b/g, "[REDACTED]"),
  (input) => input.replace(/\b(?:ghp|gho|ghu|ghs|ghr)_[a-zA-Z0-9]{36,}\b/g, "[REDACTED]"),
  (input) => input.replace(/\bAKIA[0-9A-Z]{16}\b/g, "[REDACTED]"),
  (input) => input.replace(/\bey[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\.[a-zA-Z0-9_-]{10,}\b/g, "[REDACTED]"),
  (input) =>
    input.replace(/-----BEGIN [A-Z ]*PRIVATE KEY-----[\s\S]*?-----END [A-Z ]*PRIVATE KEY-----/g, "[REDACTED]"),
  (input) => input.replace(/(\b[a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi, "$1[REDACTED]@"),
]

/** Removes credentials and URL userinfo from text that will be displayed. */
export function redact(input: string): string {
  if (!input) return input
  return REDACTIONS.reduce((output, redact) => redact(output), input)
}

const line = (input: string, maximum: number) => {
  const collapsed = input.replace(/\s+/g, " ").trim()
  if (collapsed.length <= maximum) return collapsed
  return `${collapsed.slice(0, maximum - 1)}…`
}

/**
 * Builds the displayable error of a failed task: one line, bounded, and stripped of
 * credentials. `type` is kept short because it indexes the row's category, not its text.
 */
export function summarize(error: { readonly type: string; readonly message: string }): ErrorSummary {
  const type = line(error.type, 120) || "error"
  const raw = line(error.message, 500)
  const message = redact(raw)
  return { type, message, redacted: message !== raw }
}

// ---------------------------------------------------------------------------------------------
// Mapping existing models

/**
 * The fields of `Session.Info` a task row needs. A session with a `parentID` is a subagent:
 * its child session is the task, so the same session never produces two rows.
 */
export type SessionSource = {
  readonly id: string
  readonly parentID?: string
  readonly projectID: string
  readonly projectV2ID?: string
  readonly title?: string
  readonly outcome?: "succeeded" | "failed" | "interrupted"
  readonly time: { readonly idle?: DateTime.Utc }
}

export type SessionOptions = {
  readonly at: number
  /** The process owns a live drain for this session. */
  readonly running?: boolean
  /** Admitted work is waiting for a turn. */
  readonly queued?: boolean
  readonly owned?: boolean
  /** Start of the current turn: the durable claim time, which `Session.Info` does not expose. */
  readonly startedAt?: number
  readonly error?: { readonly type: string; readonly message: string }
  readonly progress?: Progress
  /**
   * An event already decided this observation's state (a terminal event lands before the
   * source row records its outcome), so it wins over `running`/`queued`/`info.outcome`.
   */
  readonly state?: State
}

export function fromSession(info: SessionSource, options: SessionOptions): Change {
  const derived = options.state === undefined
  const state =
    options.state ??
    (options.running
      ? "running"
      : options.queued
        ? "queued"
        : info.outcome === undefined
          ? "unknown"
          : stateOf({ kind: "execution", outcome: info.outcome }))
  // A recorded idle time belongs to the outcome, not to an event that arrived later.
  const completedAt =
    !derived || info.time.idle === undefined || !isTerminal(state) ? undefined : DateTime.toEpochMillis(info.time.idle)
  return {
    id: id(info.id),
    type: info.parentID === undefined ? "conversation" : "subagent",
    at: options.at,
    title: line(info.title ?? "", 200) || info.id,
    projectID: Project.ID.make(info.projectID),
    projectV2ID: info.projectV2ID === undefined ? undefined : ProjectV2.ID.make(info.projectV2ID),
    conversationID: id(info.id),
    parentTaskID: info.parentID === undefined ? undefined : id(info.parentID),
    state,
    startedAt: options.startedAt,
    completedAt,
    progress: options.progress,
    error: options.error === undefined || state !== "failed" ? undefined : summarize(options.error),
    owned: options.owned,
  }
}

/** Re-observes a row that came from somewhere else, such as a snapshot after a reconnect. */
export function fromRow(row: Row): Change {
  return {
    id: row.id,
    type: row.type,
    at: row.completedAt ?? row.startedAt ?? 0,
    title: row.title,
    projectID: row.projectID,
    projectV2ID: row.projectV2ID,
    conversationID: row.conversationID,
    parentTaskID: row.parentTaskID,
    state: row.state,
    startedAt: row.startedAt,
    completedAt: row.completedAt,
    progress: row.progress,
    error: row.error,
    owned: row.actions.cancel,
  }
}

export type ShellOptions = {
  readonly at: number
  readonly projectID?: string
  readonly projectV2ID?: string
  readonly owned?: boolean
}

/** A background or foreground shell. `shell.list` only returns running commands. */
export function fromShell(info: Shell.Info, options: ShellOptions): Change {
  const state = stateOf({ kind: "shell", status: info.status, exit: info.exit })
  const sessionID = typeof info.metadata.sessionID === "string" ? info.metadata.sessionID : undefined
  return {
    id: id(info.id),
    type: "shell",
    at: options.at,
    title: line(info.command, 200) || info.id,
    projectID: options.projectID === undefined ? undefined : Project.ID.make(options.projectID),
    projectV2ID: options.projectV2ID === undefined ? undefined : ProjectV2.ID.make(options.projectV2ID),
    conversationID: sessionID === undefined ? undefined : id(sessionID),
    state,
    startedAt: info.time.started,
    completedAt: isTerminal(state) ? info.time.completed : undefined,
    owned: options.owned,
  }
}

export type PtySource = {
  readonly id: string
  readonly title: string
  readonly status: "running" | "exited"
  readonly exitCode?: number
  /** Present on a persistent PTY; a raw terminal has no conversation. */
  readonly sessionID?: string
}

export type PtyOptions = {
  readonly at: number
  readonly projectID?: string
  readonly projectV2ID?: string
}

/**
 * A terminal. It carries a navigation target but no open or cancel permission in v1: the
 * application owns terminals as client tabs (no route to an existing PTY), and removing one
 * kills the user's shell.
 */
export function fromPty(info: PtySource, options: PtyOptions): Change {
  const state = stateOf({ kind: "terminal", status: info.status, exitCode: info.exitCode })
  return {
    id: id(info.id),
    type: "terminal",
    at: options.at,
    title: line(info.title, 200) || info.id,
    projectID: options.projectID === undefined ? undefined : Project.ID.make(options.projectID),
    projectV2ID: options.projectV2ID === undefined ? undefined : ProjectV2.ID.make(options.projectV2ID),
    conversationID: info.sessionID === undefined ? undefined : id(info.sessionID),
    state,
  }
}

/**
 * The fields of `Job.Info` a task row needs, structurally. The job registry lives in Core and
 * Schema must not depend on it, so the caller passes the value unchanged.
 */
export type JobSource = {
  readonly id: string
  readonly type: string
  readonly title?: string
  readonly status: "running" | "completed" | "error" | "cancelled"
  readonly started_at: number
  readonly completed_at?: number
  readonly error?: string
  /** Shell jobs tag the originating conversation here (`{ sessionID }`). */
  readonly metadata?: Readonly<Record<string, unknown>>
}

export type JobOptions = {
  readonly at: number
  readonly projectID?: string
  readonly projectV2ID?: string
  /** The conversation a shell job belongs to, or the parent session of a subagent job. */
  readonly conversationID?: string
  readonly parentSessionID?: string
  readonly owned?: boolean
}

/**
 * A job row. A subagent job is keyed by its child session, so it merges into the row that the
 * child session already produced instead of adding a second one.
 */
export function fromJob(info: JobSource, options: JobOptions): Change | undefined {
  if (info.type !== "subagent" && info.type !== "shell") return undefined
  const state = stateOf({ kind: "job", status: info.status })
  // A subagent job's parent is only carried by its recovery record, which `Job.Info` does not
  // expose; the caller reads it from the child session instead.
  const parentSessionID = info.type === "subagent" ? options.parentSessionID : undefined
  const metadataSessionID = typeof info.metadata?.sessionID === "string" ? info.metadata.sessionID : undefined
  const sessionID = options.conversationID ?? metadataSessionID
  return {
    id: id(info.id),
    type: info.type,
    at: options.at,
    title: line(info.title ?? "", 200) || info.id,
    projectID: options.projectID === undefined ? undefined : Project.ID.make(options.projectID),
    projectV2ID: options.projectV2ID === undefined ? undefined : ProjectV2.ID.make(options.projectV2ID),
    conversationID: info.type === "subagent" ? id(info.id) : sessionID === undefined ? undefined : id(sessionID),
    parentTaskID: parentSessionID === undefined ? undefined : id(parentSessionID),
    state,
    startedAt: info.started_at,
    completedAt: isTerminal(state) ? (info.completed_at ?? options.at) : undefined,
    error: info.error === undefined || state !== "failed" ? undefined : summarize({ type: "job", message: info.error }),
    owned: options.owned,
  }
}

// ---------------------------------------------------------------------------------------------
// Mapping existing events

/**
 * The event fields the projection reads. Real payloads carry more (the durable envelope, the
 * event ID, location); this shape keeps the mapper honest about what it depends on, and a real
 * event that stops providing one of these fields stops compiling at the call site.
 */
export type Event =
  | { readonly type: "session.execution.started"; readonly created: number; readonly data: { readonly sessionID: string } }
  | { readonly type: "session.execution.succeeded"; readonly created: number; readonly data: { readonly sessionID: string } }
  | {
      readonly type: "session.execution.failed"
      readonly created: number
      readonly data: { readonly sessionID: string; readonly error: { readonly type: string; readonly message: string } }
    }
  | {
      readonly type: "session.execution.interrupted"
      readonly created: number
      readonly data: { readonly sessionID: string; readonly reason: string }
    }
  | { readonly type: "shell.created"; readonly created: number; readonly data: { readonly info: Shell.Info } }
  | {
      readonly type: "shell.exited"
      readonly created: number
      readonly data: { readonly id: string; readonly status: Shell.Status; readonly exit?: number }
    }
  | {
      readonly type: "pty.created" | "pty.updated"
      readonly created: number
      readonly data: { readonly info: Pick<Pty.Info, "id" | "title" | "status" | "exitCode"> }
    }
  | { readonly type: "pty.exited"; readonly created: number; readonly data: { readonly id: string; readonly exitCode: number } }

export type EventContext = {
  /** Observation time when it differs from the event's own clock. Defaults to `event.created`. */
  readonly at?: number
  readonly projectID?: string
  readonly projectV2ID?: string
  /** A child session is a subagent; pass it for `/api/session/active` events on child sessions. */
  readonly type?: "conversation" | "subagent"
  readonly owned?: boolean
}

const sessionChange = (event: Extract<Event, { type: `session.execution.${string}` }>, context: EventContext): Change => {
  const base = {
    id: id(event.data.sessionID),
    type: context.type ?? ("conversation" as const),
    at: context.at ?? event.created,
    projectID: context.projectID === undefined ? undefined : Project.ID.make(context.projectID),
    projectV2ID: context.projectV2ID === undefined ? undefined : ProjectV2.ID.make(context.projectV2ID),
    conversationID: id(event.data.sessionID),
    owned: context.owned,
  }
  switch (event.type) {
    case "session.execution.started":
      return { ...base, state: "running", startedAt: event.created }
    case "session.execution.succeeded":
      return { ...base, state: "completed", completedAt: event.created }
    case "session.execution.failed":
      return {
        ...base,
        state: "failed",
        completedAt: event.created,
        error: summarize({ type: event.data.error.type, message: event.data.error.message }),
      }
    default:
      return { ...base, state: "cancelled", completedAt: event.created }
  }
}

/**
 * Maps a live event to a patch. Events cannot create a row without a project, and a session
 * event cannot tell a conversation from a subagent without `context.type`; both are left to
 * the caller, which knows the location and the session's parent.
 */
export function fromEvent(event: Event, context: EventContext = {}): Change | undefined {
  switch (event.type) {
    case "session.execution.started":
    case "session.execution.succeeded":
    case "session.execution.failed":
    case "session.execution.interrupted":
      return sessionChange(event, context)
    case "shell.created": {
      const info = event.data.info
      const state = stateOf({ kind: "shell", status: info.status, exit: info.exit })
      const sessionID = typeof info.metadata.sessionID === "string" ? info.metadata.sessionID : undefined
      return {
        id: id(info.id),
        type: "shell",
        at: context.at ?? event.created,
        title: line(info.command, 200) || info.id,
        projectID: context.projectID === undefined ? undefined : Project.ID.make(context.projectID),
        projectV2ID: context.projectV2ID === undefined ? undefined : ProjectV2.ID.make(context.projectV2ID),
        conversationID: sessionID === undefined ? undefined : id(sessionID),
        state,
        startedAt: info.time.started,
        completedAt: isTerminal(state) ? info.time.completed : undefined,
      }
    }
    case "shell.exited":
      return {
        id: id(event.data.id),
        type: "shell",
        at: context.at ?? event.created,
        state: stateOf({ kind: "shell", status: event.data.status, exit: event.data.exit }),
        completedAt: event.created,
      }
    case "pty.created":
    case "pty.updated": {
      const info = event.data.info
      return {
        id: id(info.id),
        type: "terminal",
        at: context.at ?? event.created,
        title: line(info.title, 200) || info.id,
        projectID: context.projectID === undefined ? undefined : Project.ID.make(context.projectID),
        projectV2ID: context.projectV2ID === undefined ? undefined : ProjectV2.ID.make(context.projectV2ID),
        state: stateOf({ kind: "terminal", status: info.status, exitCode: info.exitCode }),
      }
    }
    case "pty.exited":
      return {
        id: id(event.data.id),
        type: "terminal",
        at: context.at ?? event.created,
        state: stateOf({ kind: "terminal", status: "exited", exitCode: event.data.exitCode }),
        completedAt: event.created,
      }
  }
}

// ---------------------------------------------------------------------------------------------
// Merge, ordering and retention

const targetOf = (type: Type, value: ID): Target => {
  switch (type) {
    case "conversation":
    case "subagent":
      return { kind: "session", sessionID: value }
    case "shell":
      return { kind: "shell", shellID: value }
    case "terminal":
      return { kind: "terminal", ptyID: value }
  }
}

const CANCELLABLE: ReadonlySet<Type> = new Set(["conversation", "subagent"])

const actionsOf = (type: Type, state: State, owned: boolean, conversationID: ID | undefined): Actions => ({
  open: type === "conversation" || type === "subagent" ? true : type === "shell" ? conversationID !== undefined : false,
  cancel: owned && state === "running" && CANCELLABLE.has(type),
})

const newer = (left: number | undefined, right: number | undefined) => {
  if (left === undefined) return right
  if (right === undefined) return left
  return Math.min(left, right)
}

const create = (change: Change): Row | undefined => {
  if (change.projectID === undefined || change.state === undefined) return undefined
  const owned = change.owned === true
  return {
    id: change.id,
    type: change.type,
    title: change.title ?? change.id,
    projectID: change.projectID,
    projectV2ID: change.projectV2ID,
    conversationID: change.conversationID,
    parentTaskID: change.parentTaskID,
    state: change.state,
    startedAt: change.startedAt,
    completedAt: isTerminal(change.state) ? (change.completedAt ?? change.at) : undefined,
    progress: isTerminal(change.state) ? undefined : change.progress,
    error: change.state === "failed" ? change.error : undefined,
    target: targetOf(change.type, change.id),
    actions: actionsOf(change.type, change.state, owned, change.conversationID),
  }
}

const sameRow = (left: Row, right: Row) =>
  left.title === right.title &&
  left.projectID === right.projectID &&
  left.projectV2ID === right.projectV2ID &&
  left.conversationID === right.conversationID &&
  left.parentTaskID === right.parentTaskID &&
  left.state === right.state &&
  left.startedAt === right.startedAt &&
  left.completedAt === right.completedAt &&
  left.progress === right.progress &&
  left.error === right.error &&
  left.actions.open === right.actions.open &&
  left.actions.cancel === right.actions.cancel

const merge = (row: Row, change: Change): Row => {
  if (change.type !== row.type) return row

  const generation = row.completedAt ?? row.startedAt ?? 0
  if (change.at < generation) return row

  const settled = isTerminal(row.state)
  if (settled && change.state === "running" && change.at <= (row.completedAt ?? 0)) return row

  const reset = settled && change.state !== undefined && !isTerminal(change.state)
  const state = reset ? (change.state as State) : (normalize(row.state, change.state) as State)
  const conversationID = change.conversationID ?? row.conversationID
  const owned = change.owned ?? row.actions.cancel
  // Work that leaves the queue is no longer waiting, so a "queued" placeholder must not survive
  // into the running state unless the new observation supplies its own progress.
  const waiting = row.state === "queued" && state === "running"
  const progress = isTerminal(state)
    ? undefined
    : reset
      ? change.progress
      : (change.progress ?? (waiting ? undefined : row.progress))
  const next: Row = {
    ...row,
    title: change.title ?? row.title,
    projectID: change.projectID ?? row.projectID,
    projectV2ID: change.projectV2ID ?? row.projectV2ID,
    conversationID,
    parentTaskID: change.parentTaskID ?? row.parentTaskID,
    state,
    startedAt: reset ? (change.startedAt ?? change.at) : newer(row.startedAt, change.startedAt),
    // The first terminal observation owns the completion time; a later duplicate cannot move it.
    completedAt: !isTerminal(state)
      ? undefined
      : settled
        ? row.completedAt
        : (change.completedAt ?? row.completedAt ?? change.at),
    progress,
    error: state === "failed" ? (change.error ?? (change.state === "failed" ? undefined : row.error)) : undefined,
    actions: actionsOf(row.type, state, owned, conversationID),
  }
  return sameRow(row, next) ? row : next
}

/**
 * Applies one observation. A change older than the row's current generation is ignored, so a
 * duplicate or an out-of-order delivery cannot move a task backwards. A change that cannot
 * place a task (no project) never creates a row.
 */
export function apply(rows: readonly Row[], change: Change): readonly Row[] {
  const index = rows.findIndex((row) => row.id === change.id)
  if (index === -1) {
    const row = create(change)
    return row === undefined ? rows : [...rows, row]
  }
  const current = rows[index]
  const next = merge(current, change)
  if (next === current) return rows
  const copy = rows.slice()
  copy[index] = next
  return copy
}

/** Drops a task whose source was deleted. */
export function retire(rows: readonly Row[], taskID: ID): readonly Row[] {
  if (!rows.some((row) => row.id === taskID)) return rows
  return rows.filter((row) => row.id !== taskID)
}

const RANK: Record<State, number> = {
  running: 0,
  queued: 1,
  unknown: 2,
  failed: 3,
  cancelled: 4,
  completed: 5,
}

const recency = (row: Row) => row.completedAt ?? row.startedAt ?? 0

const compareID = (left: ID, right: ID) => (left < right ? -1 : left > right ? 1 : 0)

/**
 * Deterministic order: active work first, then failures, then completions; newest first
 * inside a group, with the ID as the tie-break so two runs of the same data agree exactly.
 */
export function order(rows: readonly Row[]): readonly Row[] {
  return [...rows].sort(
    (left, right) => RANK[left.state] - RANK[right.state] || recency(right) - recency(left) || compareID(left.id, right.id),
  )
}

/**
 * Bounds terminal history while keeping every active task. Completed and failed rows are
 * counted separately so a burst of failures cannot hide what succeeded.
 */
export function retain(rows: readonly Row[], limits: Limits = DEFAULT_LIMITS): { rows: Row[]; truncated: boolean } {
  const active = rows.filter((row) => !isTerminal(row.state))
  const failed = rows
    .filter((row) => row.state === "failed" || row.state === "cancelled")
    .sort((left, right) => recency(right) - recency(left) || compareID(left.id, right.id))
  const completed = rows
    .filter((row) => row.state === "completed")
    .sort((left, right) => recency(right) - recency(left) || compareID(left.id, right.id))
  const keptFailed = failed.slice(0, limits.failed)
  const keptCompleted = completed.slice(0, limits.completed)
  return {
    rows: [...active, ...keptFailed, ...keptCompleted],
    truncated: failed.length > keptFailed.length || completed.length > keptCompleted.length,
  }
}

/** The bounded, ordered view a client receives. */
export function snapshot(rows: readonly Row[], at: number, limits: Limits = DEFAULT_LIMITS): Snapshot {
  const retained = retain(rows, limits)
  return { at, rows: [...order(retained.rows)], truncated: retained.truncated }
}
