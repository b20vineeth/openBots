import type { TaskRow } from "@openbots/client/promise"

/**
 * The child agents a conversation started, as the server's task projection reports them. The
 * projection already owns state, progress labels and cancellation permission, so nothing here
 * decides whether an agent runs: it only selects this conversation's agents and counts them.
 */
export type AgentRow = TaskRow

export type Agents = {
  readonly rows: readonly AgentRow[]
  readonly total: number
  readonly running: number
  readonly queued: number
  readonly settled: number
  readonly completed: number
  readonly failed: number
  readonly cancelled: number
  /** The run as a whole: what the header shows while rows change underneath it. */
  readonly state: TaskRow["state"]
}

const ACTIVE: ReadonlySet<TaskRow["state"]> = new Set(["running", "queued", "unknown"])

/** No agents: what a conversation without children reports, and what a fixture starts from. */
export const NONE: Agents = {
  rows: [],
  total: 0,
  running: 0,
  queued: 0,
  settled: 0,
  completed: 0,
  failed: 0,
  cancelled: 0,
  state: "completed",
}

/** The child session behind a row, when the row points at one. */
export const sessionOf = (row: AgentRow): string | undefined =>
  row.target.kind === "session" ? String(row.target.sessionID) : undefined

/**
 * Selects the agents this conversation started. `since` bounds the list to the current turn, so
 * a finished batch does not follow the user into the next prompt; work that never got a start
 * time is still active and always belongs to the turn.
 */
export function projectAgents(input: {
  readonly rows: readonly TaskRow[]
  readonly parentSessionID: string
  readonly since?: number
}): Agents {
  const selected = input.rows.filter(
    (row) =>
      row.type === "subagent" &&
      String(row.parentTaskID ?? "") === input.parentSessionID &&
      (ACTIVE.has(row.state) || input.since === undefined || (row.startedAt ?? 0) >= input.since),
  )

  const running = selected.filter((row) => row.state === "running").length
  const queued = selected.filter((row) => row.state === "queued" || row.state === "unknown").length
  const completed = selected.filter((row) => row.state === "completed").length
  const failed = selected.filter((row) => row.state === "failed").length
  const cancelled = selected.filter((row) => row.state === "cancelled").length

  return {
    // Active work first, then the queue, then what finished, each in the order it was reached.
    rows: [...selected].sort(
      (left, right) =>
        rank(left.state) - rank(right.state) ||
        (left.startedAt ?? left.completedAt ?? 0) - (right.startedAt ?? right.completedAt ?? 0) ||
        (left.id < right.id ? -1 : left.id > right.id ? 1 : 0),
    ),
    total: selected.length,
    running,
    queued,
    settled: completed + failed + cancelled,
    completed,
    failed,
    cancelled,
    // A stopped run is not a successful one, so cancellation outranks success here too.
    state:
      running > 0
        ? "running"
        : queued > 0
          ? "queued"
          : cancelled > 0
            ? "cancelled"
            : failed > 0
              ? "failed"
              : "completed",
  }
}

function rank(state: TaskRow["state"]) {
  if (state === "running") return 0
  if (state === "queued") return 1
  if (state === "unknown") return 2
  return 3
}
