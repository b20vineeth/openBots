import type { TaskRow } from "@openbots/client/promise"

/**
 * Task Center view model (WP-09.04).
 *
 * Pure presentation over the `TaskSnapshot` the server projects. Nothing here starts, cancels or
 * retries work, invents a state, or computes a percentage: progress is only whatever label the
 * projection carries.
 */

export type SectionKey = "active" | "failed" | "cancelled" | "recent"

export const SECTIONS: ReadonlyArray<{ readonly key: SectionKey; readonly title: string; readonly empty: string }> = [
  { key: "active", title: "Active", empty: "Nothing running" },
  { key: "failed", title: "Failed", empty: "No failures" },
  { key: "cancelled", title: "Cancelled", empty: "Nothing cancelled" },
  { key: "recent", title: "Recent", empty: "No completed tasks yet" },
]

const ACTIVE: ReadonlySet<TaskRow["state"]> = new Set(["running", "queued", "unknown"])

export const sectionOf = (state: TaskRow["state"]): SectionKey =>
  ACTIVE.has(state) ? "active" : state === "failed" ? "failed" : state === "cancelled" ? "cancelled" : "recent"

/** Per-section rendering bound. The projection is already bounded; this is the render cap. */
export const ROWS_PER_SECTION = 50

export type Group = {
  readonly key: SectionKey
  readonly title: string
  readonly empty: string
  readonly rows: ReadonlyArray<TaskRow>
}

export type Counts = Record<SectionKey, number>

export const counts = (rows: ReadonlyArray<TaskRow>): Counts =>
  rows.reduce<Counts>(
    (result, row) => {
      result[sectionOf(row.state)] += 1
      return result
    },
    { active: 0, failed: 0, cancelled: 0, recent: 0 },
  )

export const groups = (rows: ReadonlyArray<TaskRow>, limit = ROWS_PER_SECTION): ReadonlyArray<Group> =>
  SECTIONS.map((section) => ({
    ...section,
    rows: rows.filter((row) => sectionOf(row.state) === section.key).slice(0, limit),
  }))

export type Icon = "dot" | "hollow" | "check" | "alert" | "slash" | "clock"

export const icon = (state: TaskRow["state"]): Icon =>
  state === "running"
    ? "dot"
    : state === "queued"
      ? "clock"
      : state === "unknown"
        ? "hollow"
        : state === "completed"
          ? "check"
          : state === "failed"
            ? "alert"
            : "slash"

export const stateLabel = (state: TaskRow["state"]): string =>
  state === "running"
    ? "Running"
    : state === "queued"
      ? "Queued"
      : state === "completed"
        ? "Completed"
        : state === "failed"
          ? "Failed"
          : state === "cancelled"
            ? "Cancelled"
            : "Recovering"

/**
 * Semantic colour roles, not literal colours: the same class resolves in light and dark, and no
 * component picks a hex value. `unknown` is neutral on purpose; it is not a warning.
 */
export const stateClass = (state: TaskRow["state"]): string => {
  switch (icon(state)) {
    case "dot":
      return "text-[var(--v2-state-fg-success)]"
    case "check":
      return "text-[var(--v2-state-fg-success)]"
    case "clock":
      return "text-[var(--v2-state-fg-warning)]"
    case "alert":
      return "text-[var(--v2-state-fg-danger)]"
    case "slash":
      return "text-text-weak"
    case "hollow":
      return "text-text-weaker"
  }
}

export const typeLabel = (type: TaskRow["type"]): string =>
  type === "conversation" ? "Conversation" : type === "subagent" ? "Subagent" : type === "shell" ? "Command" : "Terminal"

const SECOND = 1_000
const MINUTE = 60 * SECOND
const HOUR = 60 * MINUTE
const DAY = 24 * HOUR

/** Omits a zero remainder so "1 m ago" does not read "1 m 0 s ago". */
const part = (major: number, majorUnit: string, minor: number, minorUnit: string) =>
  minor === 0 ? `${major} ${majorUnit}` : `${major} ${majorUnit} ${minor} ${minorUnit}`

/** Coarse, monotonic formatting; no clock-derived animation. */
export const elapsed = (milliseconds: number): string => {
  if (milliseconds < 0) return "—"
  if (milliseconds < SECOND) return "<1 s"
  if (milliseconds < MINUTE) return `${Math.floor(milliseconds / SECOND)} s`
  if (milliseconds < HOUR) return part(Math.floor(milliseconds / MINUTE), "m", Math.floor((milliseconds % MINUTE) / SECOND), "s")
  if (milliseconds < DAY) return part(Math.floor(milliseconds / HOUR), "h", Math.floor((milliseconds % HOUR) / MINUTE), "m")
  return `${Math.floor(milliseconds / DAY)} d`
}

/**
 * Duration for a running task, age for a settled one. Both come from recorded timestamps only; a
 * row without a start time reports "—" rather than an estimate.
 */
export const timing = (row: TaskRow, now: number): { readonly label: string; readonly title: string } => {
  if (row.state === "running" && row.startedAt !== undefined)
    return { label: elapsed(now - row.startedAt), title: `Running for ${elapsed(now - row.startedAt)}` }
  if (row.completedAt !== undefined)
    return { label: `${elapsed(now - row.completedAt)} ago`, title: `Finished ${new Date(row.completedAt).toLocaleString()}` }
  if (row.startedAt !== undefined) return { label: "started", title: `Started ${new Date(row.startedAt).toLocaleString()}` }
  return { label: "—", title: "No recorded time" }
}

export const sessionHref = (serverKey: string, row: TaskRow): string | undefined =>
  row.target.kind === "session" ? `/server/${serverKey}/session/${row.target.sessionID}` : undefined

/** The row's own identity in the meta line: type, project and the sharing conversation. */
export const meta = (
  row: TaskRow,
  parents: ReadonlyMap<string, TaskRow>,
): { readonly text: string; readonly project: string } => {
  const parent = row.parentTaskID === undefined ? undefined : parents.get(row.parentTaskID)
  const where = parent === undefined ? typeLabel(row.type) : `${typeLabel(row.type)} in ${parent.title}`
  return { text: where, project: (row.projectV2ID ?? row.projectID).slice(-8) }
}

export const progress = (row: TaskRow): string | undefined =>
  row.state === "completed" || row.state === "cancelled" || row.state === "failed" ? undefined : row.progress?.label

export const errorLine = (row: TaskRow): string | undefined => row.error?.message

export type ViewState = "loading" | "error" | "empty" | "ready"

export const viewState = (input: {
  readonly loading: boolean
  readonly error?: string
  readonly rows: ReadonlyArray<TaskRow>
}): ViewState => (input.loading ? "loading" : input.error !== undefined ? "error" : input.rows.length === 0 ? "empty" : "ready")

/** Indexes rows by task ID so a subagent can name its parent without a second pass. */
export const index = (rows: ReadonlyArray<TaskRow>): ReadonlyMap<string, TaskRow> =>
  new Map(rows.map((row) => [String(row.id), row]))
