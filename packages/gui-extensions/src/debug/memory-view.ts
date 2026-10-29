import { Memory } from "@openbots/schema/memory"
import { MemoryReport } from "@openbots/schema/memory-report"

// WP-04 P2.02: everything the Memory Usage page shows, derived from the P2.01 snapshot.
//
// The snapshot's `totals` are `Memory.reconcile`'s output, but they do not carry the counted row list, and the table
// needs ids, categories and bytes per counted row. Rather than restating the accounting rules here, the view calls
// the same `Memory.reconcile` on the same snapshot: one rule, one implementation, and the table, the groups and the
// headline total are all that one answer. A test pins the local answer to the totals the Ipc delivered.

/** What the `debug.memory` Ipc answers; the page reads no other source. */
export type MemoryReading = {
  readonly at: number
  readonly rows: ReadonlyArray<Memory.Row>
  readonly totals: MemoryReport.Totals
  readonly warnings: ReadonlyArray<string>
  readonly durationMs: number
}

const MIB = 1_048_576

/** Bytes as MiB with one decimal. Telemetry stays in bytes; only display rounds. */
export function formatMiB(bytes: number): string {
  return `${(bytes / MIB).toFixed(1)} MiB`
}

/** Local wall-clock time, HH:MM:SS. Built by hand so no locale decides the width. */
export function formatClock(at: number): string {
  const date = new Date(at)

  return [date.getHours(), date.getMinutes(), date.getSeconds()].map((part) => String(part).padStart(2, "0")).join(":")
}

/** How long a measurement took, from milliseconds. */
export function formatDuration(ms: number): string {
  return `${Math.round(ms)} ms`
}

/** How old a stale measurement is. */
export function formatAge(ms: number): string {
  if (ms < 1_000) return `${Math.round(ms)} ms`

  if (ms < 60_000) return `${(ms / 1_000).toFixed(1)} s`

  return `${Math.round(ms / 60_000)} min`
}

export type RowState = "measured" | "stale" | "unavailable" | "unsupported" | "error"

/** One process in the table. A row without a number is listed with the reason, never as zero. */
export type ProcessRow = {
  readonly id: string
  readonly pid: number | null
  readonly category: Memory.Row["category"]
  /** Where the measurement came from; null only for a counted row the snapshot no longer lists, which cannot happen. */
  readonly source: Memory.Row["source"] | null
  /** The counted footprint. Null when the row is not part of the total. */
  readonly bytes: number | null
  readonly state: RowState
  /** Why the row has no counted number. */
  readonly reason: string | null
  /** The measurement age of a stale row; null otherwise. */
  readonly ageMs: number | null
}

export type FamilyKey = "electron" | "server" | "other"

export type CategoryTotal = {
  readonly category: Memory.Row["category"]
  readonly bytes: number
  readonly count: number
}

/** Counted rows grouped by where they were measured, with the categories inside each group. */
export type Family = {
  readonly key: FamilyKey
  readonly bytes: number
  readonly count: number
  readonly categories: ReadonlyArray<CategoryTotal>
}

export type Notice = {
  readonly kind: "unmeasured" | "warning"
  /** The subsystem an unmeasured notice is about; empty for a snapshot warning. */
  readonly subject: string
  readonly detail: string
}

export type Summary = {
  readonly at: number
  readonly durationMs: number
  /** The only measured total: `totalAccountedBytes`. */
  readonly totalBytes: number
  /** Declared reservations, kept apart from the measured total. */
  readonly estimatedBytes: number
  readonly processCount: number
  /** Rows the table lists but the total excludes. */
  readonly unmeasuredCount: number
  readonly completeness: Memory.Reconciliation["completeness"]
  readonly families: ReadonlyArray<Family>
  readonly rows: ReadonlyArray<ProcessRow>
  readonly notices: ReadonlyArray<Notice>
}

/** Builds everything the page renders from one snapshot. */
export function summarize(reading: MemoryReading): Summary {
  const totals = Memory.reconcile({
    at: reading.at,
    rows: reading.rows,
    tree: null,
    unmeasured: reading.totals.unmeasured,
  })

  const rows = processRows(reading, totals)

  return {
    at: reading.at,
    durationMs: reading.durationMs,
    totalBytes: totals.totalAccountedBytes,
    estimatedBytes: totals.estimatedReservedBytes,
    processCount: totals.measuredRowCount,
    unmeasuredCount: rows.filter((row) => row.state !== "measured").length,
    completeness: totals.completeness,
    families: familiesOf(reading, totals),
    rows,
    notices: noticesOf(reading, totals),
  }
}

/**
 * Lists every row the reconciliation classified: a row counted once appears once, duplicate measurements collapse
 * into the row that was kept, and reservations stay out of a process table.
 */
function processRows(reading: MemoryReading, totals: Memory.Reconciliation): ProcessRow[] {
  const known = new Map(reading.rows.map((row) => [row.id, row]))

  const base = (id: string, category: Memory.Row["category"]) => {
    const row = known.get(id)

    return { id, pid: row?.identity?.pid ?? null, category, source: row?.source ?? null }
  }

  return [
    ...totals.rows.map<ProcessRow>((row) => ({
      ...base(row.id, row.category),
      bytes: row.footprintBytes,
      state: "measured",
      reason: null,
      ageMs: null,
    })),
    ...totals.stale.map<ProcessRow>((row) => ({
      ...base(row.id, row.category),
      bytes: null,
      state: "stale",
      reason: null,
      ageMs: row.ageMs,
    })),
    ...totals.unavailable.map<ProcessRow>((row) => ({
      ...base(row.id, row.category),
      bytes: null,
      state: "unavailable",
      reason: row.reason,
      ageMs: null,
    })),
    ...totals.unsupported.map<ProcessRow>((row) => ({
      ...base(row.id, row.category),
      bytes: null,
      state: "unsupported",
      reason: row.reason,
      ageMs: null,
    })),
    ...totals.errors.map<ProcessRow>((row) => ({
      ...base(row.id, row.category),
      bytes: null,
      state: "error",
      reason: row.message,
      ageMs: null,
    })),
  ].toSorted((left, right) => {
    if (left.state === "measured" && right.state !== "measured") return -1

    if (right.state === "measured" && left.state !== "measured") return 1

    if (left.state === "measured" && right.state === "measured" && left.bytes !== right.bytes)
      return (right.bytes ?? 0) - (left.bytes ?? 0)

    return left.id.localeCompare(right.id)
  })
}

/** Groups the counted rows by measurement source. The groups sum to `totalAccountedBytes` by construction. */
function familiesOf(reading: MemoryReading, totals: Memory.Reconciliation): Family[] {
  const sourceOf = new Map(reading.rows.map((row) => [row.id, row.source]))
  const groups = new Map<FamilyKey, Map<Memory.Row["category"], CategoryTotal>>()

  for (const row of totals.rows) {
    const key = familyOf(sourceOf.get(row.id))
    const categories = groups.get(key) ?? new Map<Memory.Row["category"], CategoryTotal>()
    const category = categories.get(row.category) ?? { category: row.category, bytes: 0, count: 0 }

    categories.set(row.category, {
      category: row.category,
      bytes: category.bytes + row.footprintBytes,
      count: category.count + 1,
    })
    groups.set(key, categories)
  }

  return (["electron", "server", "other"] as const).flatMap((key) => {
    const categories = groups.get(key)

    if (categories === undefined) return []

    const listed = [...categories.values()].toSorted(
      (left, right) => right.bytes - left.bytes || left.category.localeCompare(right.category),
    )

    return [
      {
        key,
        bytes: listed.reduce((sum, category) => sum + category.bytes, 0),
        count: listed.reduce((sum, category) => sum + category.count, 0),
        categories: listed,
      },
    ]
  })
}

function familyOf(source: Memory.Row["source"] | undefined): FamilyKey {
  if (source === "electron-metrics" || source === "electron-tree") return "electron"

  if (source === "server-self" || source === "server-tree") return "server"

  return "other"
}

function noticesOf(reading: MemoryReading, totals: Memory.Reconciliation): Notice[] {
  return [
    ...totals.unmeasured.map<Notice>((item) => ({
      kind: "unmeasured",
      subject: item.subsystem,
      detail: item.reason,
    })),
    ...reading.warnings.map<Notice>((message) => ({ kind: "warning", subject: "", detail: message })),
  ]
}
