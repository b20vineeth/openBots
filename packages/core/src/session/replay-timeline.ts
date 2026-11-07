export * as ReplayTimeline from "./replay-timeline.js"

import { Replay } from "@openbots/schema/replay"
import type { Evidence, Plan, TaskState, TimelineEntry } from "./replay.js"

/**
 * A read-only projection of the rows the scheduler already persisted into one ordered execution
 * timeline, plus the navigation and comparison a replay reader needs.
 *
 * Nothing here spawns a process, reads a workspace, mutates a row or resolves a tool reference: a
 * tool event is a citation of what was recorded, never a callable action. Events that are folded
 * from evidence rather than stored as their own row are marked `recorded: false`, so a reader can
 * tell a durable boundary from a reconstruction.
 */

export interface VerificationRecord {
  readonly taskID: string
  readonly attempt?: number
  readonly status: string
  readonly evidence: readonly string[]
}

export interface InvestigationRecord {
  readonly taskID: string
  readonly signature: string
  readonly findings: readonly string[]
}

export interface TimelineInput {
  readonly sessionID: string
  readonly projectID: string
  readonly plan: Plan
  readonly tasks: readonly TaskState[]
  readonly evidence: readonly Evidence[]
  readonly timeline?: readonly TimelineEntry[]
  readonly verification?: readonly VerificationRecord[]
  readonly investigations?: readonly InvestigationRecord[]
  readonly checkpoints?: readonly Replay.Checkpoint[]
}

/** A timeline event before its position in the ordered history is assigned. */
type Draft = Omit<Replay.Event, "sequence"> & { readonly order: number }

const TIMELINE_TYPE: Readonly<Record<string, Replay.EventType>> = {
  plan_created: "execution_started",
  task_created: "task_created",
  task_started: "task_started",
  task_retried: "task_retried",
  task_resumed: "task_resumed",
  task_completed: "task_completed",
  task_failed: "task_failed",
  task_skipped: "task_stopped",
  task_cancelled: "task_stopped",
  task_interrupted: "execution_interrupted",
  approval_requested: "approval_requested",
  approval_granted: "approval_granted",
  approval_denied: "approval_denied",
  control: "approval_requested",
  plan_completed: "execution_completed",
}

/** Timeline rows record their own kind; events expose the state it produced instead. */
const TIMELINE_STATUS: Readonly<Record<string, string>> = {
  plan_created: "created",
  plan_completed: "completed",
  task_created: "created",
  task_started: "running",
  task_retried: "retried",
  task_resumed: "running",
  task_completed: "completed",
  task_failed: "failed",
  task_skipped: "skipped",
  task_cancelled: "cancelled",
  task_interrupted: "interrupted",
  approval_requested: "pending",
  approval_granted: "granted",
  approval_denied: "denied",
  control: "pending",
}

const STATE_TYPE: Readonly<Record<string, Replay.EventType>> = {
  running: "task_started",
  completed: "task_completed",
  failed: "task_failed",
  cancelled: "task_stopped",
  skipped: "task_stopped",
  interrupted: "execution_interrupted",
}

const TEST_TYPES: ReadonlySet<string> = new Set([
  "unit_test",
  "integration_test",
  "e2e_test",
  "browser",
  "security",
])
const TOOL_TYPES: ReadonlySet<string> = new Set([
  "command",
  "file_changed",
  "file_created",
  "screenshot",
  "api",
  "migration",
  "ci",
  "git_commit",
  "git_push",
  "git_merge",
  "pull_request",
])

/**
 * The ordered timeline of one plan.
 *
 * Timeline rows are authoritative because they are the durable boundary record. Task state, evidence
 * and derived verification records fill gaps a row cannot express; each carries a stable ID derived
 * from its own key, so reading twice cannot invent a second event for the same fact.
 */
export function events(input: TimelineInput): readonly Replay.Event[] {
  const drafts: Draft[] = []
  const semantic = new Map<string, number>()
  const checkpointIDs = new Set((input.checkpoints ?? []).map((checkpoint) => checkpoint.id))
  // Indexed once: a linear search per evidence row made a large history quadratic.
  const stateOf = new Map(input.tasks.map((state) => [state.taskID, state]))
  const entryOf = new Map((input.plan.entries ?? []).map((entry) => [entry.id, entry]))
  const parentOf = (taskID: string) => {
    const parent = entryOf.get(taskID)?.parent
    return parent === undefined ? {} : { parentTaskID: parent }
  }

  const correlation = (taskID?: string, attempt?: number) =>
    `${input.plan.id}:${taskID ?? "plan"}:${attempt ?? 0}`

  const push = (draft: Draft, key?: string) => {
    if (key !== undefined) {
      const existing = semantic.get(key)
      if (existing !== undefined) return
      semantic.set(key, drafts.length)
    }
    drafts.push(draft)
  }

  for (const [index, entry] of (input.timeline ?? []).entries()) {
    const type = TIMELINE_TYPE[entry.kind]
    if (type === undefined) continue
    const checkpointID = `cp:${input.plan.id}:${entry.id}`
    const checkpoint = checkpointIDs.has(checkpointID) ? checkpointID : undefined
    push(
      {
        id: `ev:${input.plan.id}:tl:${entry.id}`,
        executionID: input.plan.id,
        projectID: input.projectID,
        sessionID: input.sessionID,
        planID: input.plan.id,
        ...(entry.taskID === undefined ? {} : { taskID: entry.taskID }),
        ...(entry.taskID === undefined ? {} : parentOf(entry.taskID)),
        ...(entry.taskID === undefined ? {} : agentOf(stateOf.get(entry.taskID))),
        type,
        at: entry.at,
        status: TIMELINE_STATUS[entry.kind] ?? entry.kind,
        evidence: [],
        correlationID: correlation(entry.taskID, entry.attempt),
        ...(entry.attempt === undefined ? {} : { attempt: entry.attempt }),
        ...(entry.detail === undefined ? {} : { outputRef: entry.detail }),
        ...(checkpoint === undefined ? {} : { checkpointID: checkpoint }),
        recorded: true,
        order: index,
      },
      `${entry.taskID ?? "plan"}:${entry.attempt ?? 0}:${type}`,
    )
  }

  for (const [index, state] of input.tasks.entries()) {
    const type = STATE_TYPE[state.status]
    if (type === undefined) continue
    const at = state.completedAt ?? state.startedAt
    // A task with no recorded time has no place in an ordered history; state alone is not a
    // boundary and inventing a timestamp would misrepresent when it happened.
    if (at === undefined) continue
    const checkpointID = `cp:${input.plan.id}:${state.taskID}:${state.attempt ?? 0}:${state.status === "running" ? "task_started" : (STATE_TYPE[state.status] ?? "task_stopped")}`
    const checkpoint = checkpointIDs.has(checkpointID) ? checkpointID : undefined
    push(
      {
        id: `ev:${input.plan.id}:task:${state.taskID}:${state.attempt ?? 0}:${type}`,
        executionID: input.plan.id,
        projectID: input.projectID,
        sessionID: input.sessionID,
        planID: input.plan.id,
        taskID: state.taskID,
        ...parentOf(state.taskID),
        ...agentOf(state),
        type,
        at,
        status: state.status,
        ...(state.startedAt === undefined || state.completedAt === undefined
          ? {}
          : { duration: Math.max(0, state.completedAt - state.startedAt) }),
        ...(state.error === undefined ? {} : { error: state.error }),
        evidence: [],
        correlationID: correlation(state.taskID, state.attempt),
        ...(checkpoint === undefined ? {} : { checkpointID: checkpoint }),
        recorded: true,
        order: 1000 + index,
      },
      `${state.taskID}:${state.attempt ?? 0}:${type}`,
    )
  }

  for (const [index, item] of input.evidence.entries()) {
    if (item.type === "session" || item.type === "subagent") {
      push(
        {
          id: `ev:${input.plan.id}:ev:${item.taskID}:${item.type}:${item.reference}`,
          executionID: input.plan.id,
          projectID: input.projectID,
          sessionID: input.sessionID,
          planID: input.plan.id,
          taskID: item.taskID,
          ...parentOf(item.taskID),
          ...agentOf(stateOf.get(item.taskID)),
          type: "agent_delegated",
          at: item.timeCreated,
          status: item.status,
          tool: item.type,
          outputRef: item.reference,
          evidence: [`${item.type}:${item.reference}`],
          correlationID: correlation(item.taskID, item.attempt),
          recorded: true,
          order: 2000 + index,
        },
        `ev:${item.taskID}:${item.type}:${item.reference}`,
      )
      continue
    }
    if (TEST_TYPES.has(item.type)) {
      push(
        {
          id: `ev:${input.plan.id}:ev:${item.taskID}:${item.type}:${item.reference}`,
          executionID: input.plan.id,
          projectID: input.projectID,
          sessionID: input.sessionID,
          planID: input.plan.id,
          taskID: item.taskID,
          ...parentOf(item.taskID),
          ...agentOf(stateOf.get(item.taskID)),
          type: "verification_completed",
          at: item.timeCreated,
          status: item.status,
          tool: item.type,
          outputRef: item.reference,
          evidence: [`${item.type}:${item.reference}`],
          correlationID: correlation(item.taskID, item.attempt),
          recorded: true,
          order: 2000 + index,
        },
        `ev:${item.taskID}:${item.type}:${item.reference}`,
      )
      continue
    }
    if (!TOOL_TYPES.has(item.type)) continue
    push(
      {
        id: `ev:${input.plan.id}:ev:${item.taskID}:${item.type}:${item.reference}`,
        executionID: input.plan.id,
        projectID: input.projectID,
        sessionID: input.sessionID,
        planID: input.plan.id,
        taskID: item.taskID,
        ...parentOf(item.taskID),
        ...agentOf(stateOf.get(item.taskID)),
        type: item.status === "failed" ? "tool_failed" : "tool_completed",
        at: item.timeCreated,
        status: item.status,
        tool: item.type,
        outputRef: item.reference,
        evidence: [`${item.type}:${item.reference}`],
        correlationID: correlation(item.taskID, item.attempt),
        recorded: true,
        order: 2000 + index,
      },
      `ev:${item.taskID}:${item.type}:${item.reference}`,
    )
  }

  // Verification and investigation summaries are folded, not stored: they only appear when the
  // evidence they summarise exists, and `recorded: false` keeps that distinction visible.
  for (const [index, record] of (input.verification ?? []).entries()) {
    if (record.evidence.length === 0) continue
    push(
      {
        id: `ev:${input.plan.id}:verification:${record.taskID}:${record.attempt ?? 0}`,
        executionID: input.plan.id,
        projectID: input.projectID,
        sessionID: input.sessionID,
        planID: input.plan.id,
        taskID: record.taskID,
        ...parentOf(record.taskID),
        ...agentOf(stateOf.get(record.taskID)),
        type: "verification_completed",
        at: timeOf(stateOf.get(record.taskID)) ?? 0,
        status: record.status,
        tool: "verification",
        evidence: record.evidence,
        correlationID: correlation(record.taskID, record.attempt),
        recorded: false,
        order: 3000 + index,
      },
      `verified:${record.taskID}:${record.attempt ?? 0}`,
    )
  }

  for (const [index, record] of (input.investigations ?? []).entries()) {
    if (record.findings.length === 0) continue
    push(
      {
        id: `ev:${input.plan.id}:investigation:${record.taskID}:${record.signature}`,
        executionID: input.plan.id,
        projectID: input.projectID,
        sessionID: input.sessionID,
        planID: input.plan.id,
        taskID: record.taskID,
        ...parentOf(record.taskID),
        type: "investigation_completed",
        at: timeOf(stateOf.get(record.taskID)) ?? 0,
        status: "completed",
        tool: "investigation",
        evidence: record.findings,
        correlationID: correlation(record.taskID, undefined),
        recorded: false,
        order: 4000 + index,
      },
      `investigation:${record.taskID}:${record.signature}`,
    )
  }

  return drafts
    .toSorted((left, right) => left.at - right.at || left.order - right.order)
    .map(({ order: _order, ...draft }, sequence) => ({ ...draft, sequence }))
}

/**
 * A bounded window around a selected event.
 *
 * `direction` moves one boundary, `first`/`last` jump, and an unknown cursor falls back to the last
 * event rather than silently showing the first one. The window never exceeds `limit`, so a reader
 * opening a 100,000-event execution fetches one slice.
 */
export function windowOf(
  all: readonly Replay.Event[],
  input: { cursor?: string; direction?: Replay.Direction; limit?: number } = {},
): { events: readonly Replay.Event[]; window: Replay.Window } {
  const total = all.length
  if (total === 0)
    return {
      events: [],
      window: { start: 0, end: 0, total: 0, hasPrevious: false, hasNext: false },
    }
  const found = input.cursor === undefined ? -1 : all.findIndex((event) => event.id === input.cursor)
  const last = total - 1
  const selected =
    input.direction === "first"
      ? 0
      : input.direction === "previous"
        ? Math.max(0, (found < 0 ? last : found) - 1)
        : input.direction === "next"
          ? Math.min(last, (found < 0 ? last : found) + 1)
          : input.direction === "last"
            ? last
            : found < 0
              ? last
              : found
  const limit = Math.max(1, Math.min(input.limit ?? 50, 200))
  const start = Math.max(0, Math.min(selected - Math.floor(limit / 2), total - limit))
  const end = Math.min(total, start + limit)
  return {
    events: all.slice(start, end),
    window: { start, end, total, hasPrevious: start > 0, hasNext: end < total, selected },
  }
}

/** The reconstructed state at one cursor, folded from the events up to and including it. */
export interface Frame {
  readonly index: number
  readonly event?: Replay.Event
  readonly tasks: Readonly<Record<string, string>>
  readonly agents: Readonly<Record<string, string>>
  readonly tools: readonly string[]
  readonly verification: readonly string[]
  readonly approvals: readonly string[]
  readonly errors: readonly string[]
  readonly artifacts: readonly string[]
}

export function frame(all: readonly Replay.Event[], index: number): Frame {
  const tasks: Record<string, string> = {}
  const agents: Record<string, string> = {}
  const tools: string[] = []
  const verification: string[] = []
  const approvals: string[] = []
  const errors: string[] = []
  const artifacts: string[] = []
  const bounded = Math.max(0, Math.min(index, all.length - 1))
  for (const event of all.slice(0, bounded + 1)) {
    if (event.taskID !== undefined && event.type.startsWith("task_")) tasks[event.taskID] = event.status
    if (event.taskID !== undefined && event.agentID !== undefined) agents[event.taskID] = event.agentID
    if (event.type === "tool_completed" || event.type === "tool_failed")
      tools.push(`${event.tool ?? "tool"}:${event.outputRef ?? "no result"}`)
    if (event.type === "verification_completed") verification.push(`${event.taskID ?? "plan"}:${event.status}`)
    if (event.type.startsWith("approval_")) approvals.push(`${event.type}:${event.status}`)
    if (event.error !== undefined) errors.push(event.error)
    artifacts.push(...event.evidence)
  }
  return {
    index: bounded,
    ...(all[bounded] === undefined ? {} : { event: all[bounded] }),
    tasks,
    agents,
    tools,
    verification,
    approvals,
    errors,
    artifacts: [...new Set(artifacts)],
  }
}

/**
 * Two reconstructed states side by side.
 *
 * Rows report only what the events establish: a metric neither side recorded says so instead of
 * being guessed, and file contents are never claimed because no event stores them.
 */
export function compare(
  all: readonly Replay.Event[],
  planID: string,
  leftID: string,
  rightID: string,
): Replay.FrameComparison {
  const leftIndex = all.findIndex((event) => event.id === leftID)
  const rightIndex = all.findIndex((event) => event.id === rightID)
  const left = frame(all, leftIndex)
  const right = frame(all, rightIndex)
  const statuses = (value: Frame) =>
    Object.entries(value.tasks)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([task, status]) => `${task}=${status}`)
      .join(", ") || "not recorded"
  const agents = (value: Frame) =>
    Object.entries(value.agents)
      .toSorted(([a], [b]) => a.localeCompare(b))
      .map(([task, agent]) => `${task}=${agent}`)
      .join(", ") || "not recorded"
  const list = (value: readonly string[]) => (value.length === 0 ? "none" : value.join(", "))
  const rows: Replay.Comparison[] = [
    { metric: "Task status", left: statuses(left), right: statuses(right) },
    { metric: "Agent assignment", left: agents(left), right: agents(right) },
    { metric: "Tool results", left: list(left.tools), right: list(right.tools) },
    { metric: "Verification status", left: list(left.verification), right: list(right.verification) },
    { metric: "Error state", left: list(left.errors), right: list(right.errors) },
    { metric: "Approval state", left: list(left.approvals), right: list(right.approvals) },
    { metric: "Artifact references", left: list(left.artifacts), right: list(right.artifacts) },
    // No event stores a revision, so this row names the limitation instead of inventing one.
    { metric: "Source revision", left: "not recorded", right: "not recorded" },
  ]
  return {
    planID,
    left: left.event?.id ?? leftID,
    right: right.event?.id ?? rightID,
    rows,
  }
}

/**
 * Integrity of the recorded timeline.
 *
 * Duplicate IDs, a sequence that disagrees with position or a row from another project/session all
 * make the history unreadable for recovery purposes: the caller must block a restart rather than
 * choose a boundary from a contradictory record.
 */
export function integrity(
  all: readonly Replay.Event[],
  expected: { readonly projectID: string; readonly sessionID: string; readonly planID: string },
): Replay.Integrity {
  const seen = new Set<string>()
  const duplicateEvents = new Set<string>()
  for (const event of all) {
    if (seen.has(event.id)) duplicateEvents.add(event.id)
    seen.add(event.id)
  }
  const outOfOrder = all.some((event, index) => event.sequence !== index)
  const foreign = all.filter(
    (event) =>
      event.projectID !== expected.projectID ||
      event.sessionID !== expected.sessionID ||
      event.planID !== expected.planID,
  )
  const issues: string[] = []
  if (duplicateEvents.size > 0) issues.push(`${duplicateEvents.size} duplicate event id(s)`)
  if (outOfOrder) issues.push("event sequence disagrees with chronological position")
  if (foreign.length > 0) issues.push(`${foreign.length} event(s) do not belong to this project, session and plan`)
  return {
    schemaVersion: Replay.SCHEMA_VERSION,
    duplicateEvents: [...duplicateEvents].toSorted(),
    outOfOrder,
    corrupt: issues.length > 0,
    issues,
  }
}

/** One lineage row per attempt. A restart appends; it never rewrites the attempt it came from. */
export function lineage(input: {
  readonly planID: string
  readonly attempts: readonly {
    readonly attempt: number
    readonly status: string
    readonly startedAt?: number
    readonly checkpointID?: string
  }[]
}): readonly Replay.Lineage[] {
  const ordered = input.attempts.toSorted((left, right) => left.attempt - right.attempt)
  return ordered.map((attempt, index) => ({
    executionID: `${input.planID}:a${attempt.attempt}`,
    attempt: attempt.attempt,
    ...(index === 0 ? {} : { parentExecutionID: `${input.planID}:a${ordered[index - 1]!.attempt}` }),
    ...(attempt.checkpointID === undefined ? {} : { checkpointID: attempt.checkpointID }),
    createdAt: attempt.startedAt ?? 0,
    status: attempt.status,
  }))
}

function agentOf(state: TaskState | undefined): { readonly agentID?: string } {
  return state?.agent === undefined ? {} : { agentID: state.agent }
}

function timeOf(state: TaskState | undefined): number | undefined {
  return state?.completedAt ?? state?.startedAt
}
