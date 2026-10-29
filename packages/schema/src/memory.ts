export * as Memory from "./memory.js"

import { Schema } from "effect"

// WP-04 P1.01: the accounting contract only. It defines identity, units and the reconciliation rule that
// every later memory number in the app must satisfy; it measures nothing and enforces nothing.
//
// Terms follow WP-04-PLAN.md §4: a row is one measurable member (a process, or a declared reservation for
// a bounded transient cost), the footprint is its OS resident set, and a tree measurement is an
// independent cross-check that is never summed with the rows it covers.

export const Timestamp = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({
  identifier: "Memory.Timestamp",
  description: "Milliseconds since the Unix epoch.",
})

export const Bytes = Schema.Int.check(Schema.isGreaterThanOrEqualTo(0)).annotate({
  identifier: "Memory.Bytes",
  description: "A byte count. Telemetry stores bytes; only display rounds to MiB.",
})

export const Pid = Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)).annotate({
  identifier: "Memory.Pid",
  description: "An operating-system process id.",
})

export interface ProcessIdentity extends Schema.Schema.Type<typeof ProcessIdentity> {}
export const ProcessIdentity = Schema.Struct({
  pid: Pid,
  // Windows recycles PIDs, so a pid alone never identifies a process. The creation time is part of the
  // identity: two rows with the same pid and different start times are different processes, and a row
  // whose process died before the snapshot is stale rather than a second measurement of the same one.
  startTime: Timestamp,
}).annotate({ identifier: "Memory.ProcessIdentity" })

export const Owner = Schema.Literals(["electron", "server", "plugin", "unknown"]).annotate({
  identifier: "Memory.Owner",
  description: "The component that reports the row.",
})

export const Category = Schema.Literals([
  "electron.main",
  "electron.gpu",
  "electron.utility",
  "electron.renderer",
  "browser.view",
  "server.bun",
  "server.ripgrep",
  "server.shell",
  "server.pty",
  "server.mcp",
  "server.index",
  "agent.session",
  "lsp.server",
  "other",
]).annotate({ identifier: "Memory.Category", description: "What the row accounts for." })

export const Basis = Schema.Literals(["measured", "estimated"]).annotate({
  identifier: "Memory.Basis",
  description: "Measured rows are observed; estimated rows are declared reservations and never enter the measured total.",
})

export const Source = Schema.Literals([
  "electron-metrics",
  "server-self",
  "server-tree",
  "electron-tree",
  "reservation",
  "unsupported",
]).annotate({ identifier: "Memory.Source", description: "Where the number came from." })

export const RowStatus = Schema.Literals(["measured", "unsupported", "unavailable", "error"]).annotate({
  identifier: "Memory.RowStatus",
  description: "unsupported, unavailable and error rows are reported but never counted as usage.",
})

export interface Row extends Schema.Schema.Type<typeof Row> {}
export const Row = Schema.Struct({
  id: Schema.String,
  owner: Owner,
  category: Category,
  basis: Basis,
  source: Source,
  // Null for reservations, which account for a cost rather than a process.
  identity: Schema.NullOr(ProcessIdentity),
  // Null when the provider could not report a time; such a row is stale, never fresh.
  measuredAt: Schema.NullOr(Timestamp),
  footprintBytes: Schema.NullOr(Bytes),
  privateBytes: Schema.NullOr(Bytes),
  status: RowStatus,
  // Error message or unsupported/unavailable reason, so a missing number is never silent.
  detail: Schema.NullOr(Schema.String),
}).annotate({ identifier: "Memory.Row" })

export interface Tree extends Schema.Schema.Type<typeof Tree> {}
export const Tree = Schema.Struct({
  source: Source,
  measuredAt: Timestamp,
  footprintBytes: Bytes,
}).annotate({
  identifier: "Memory.Tree",
  description: "One OS walk of the same process tree at the snapshot instant. A cross-check, never a summand.",
})

export interface Unmeasured extends Schema.Schema.Type<typeof Unmeasured> {}
export const Unmeasured = Schema.Struct({
  subsystem: Schema.String,
  reason: Schema.String,
}).annotate({
  identifier: "Memory.Unmeasured",
  description: "A subsystem that reports nothing. An absent row is never read as zero usage.",
})

export interface Snapshot extends Schema.Schema.Type<typeof Snapshot> {}
export const Snapshot = Schema.Struct({
  at: Timestamp,
  rows: Schema.Array(Row),
  tree: Schema.NullOr(Tree),
  unmeasured: Schema.Array(Unmeasured),
}).annotate({ identifier: "Memory.Snapshot" })

export const STALE_AFTER_MS = 500

export type ReconcileOptions = {
  // WP-04-PLAN.md §4.2: a row measured further than this from the snapshot instant is excluded and
  // listed, never silently dropped.
  readonly staleAfterMs?: number
}

export type Reconciliation = {
  readonly at: number
  /** Sum of the counted rows' footprints. Never includes the tree total, estimates or stale rows. */
  readonly totalAccountedBytes: number
  readonly measuredRowCount: number
  readonly rows: ReadonlyArray<{ readonly id: string; readonly category: Schema.Schema.Type<typeof Category>; readonly footprintBytes: number }>
  readonly estimatedReservedBytes: number
  readonly estimatedRowCount: number
  readonly treeFootprintBytes: number | null
  /** `totalAccountedBytes − treeFootprintBytes`: shared pages counted once per row but once in the tree. */
  readonly overlapBytes: number | null
  /** False when the tree is larger than the rows, which means a process left mid-snapshot. */
  readonly treeConsistent: boolean | null
  readonly completeness: "complete" | "partial" | "unknown"
  readonly stale: ReadonlyArray<{ readonly id: string; readonly category: Schema.Schema.Type<typeof Category>; readonly ageMs: number | null; readonly footprintBytes: number }>
  readonly unsupported: ReadonlyArray<{ readonly id: string; readonly category: Schema.Schema.Type<typeof Category>; readonly reason: string }>
  readonly unavailable: ReadonlyArray<{ readonly id: string; readonly category: Schema.Schema.Type<typeof Category>; readonly reason: string }>
  readonly errors: ReadonlyArray<{ readonly id: string; readonly category: Schema.Schema.Type<typeof Category>; readonly message: string }>
  readonly duplicates: ReadonlyArray<{ readonly identity: Schema.Schema.Type<typeof ProcessIdentity>; readonly kept: string; readonly dropped: string }>
  readonly unmeasured: ReadonlyArray<Schema.Schema.Type<typeof Unmeasured>>
}

/**
 * Reconciles one snapshot against its own rows.
 *
 * Rules, in the order they are applied:
 * 1. Rows with `basis: "estimated"` are reservations: summed into `estimatedReservedBytes` and never into
 *    the measured total, so an estimate cannot masquerade as usage.
 * 2. Process rows are deduplicated by `(pid, startTime)` — the identity, not the pid. The newest
 *    measurement wins; a pid reused by a different process stays a separate row.
 * 3. A row that is `error`, `unsupported` or `unavailable`, or that has no footprint, is reported in its
 *    own list and excluded from the total.
 * 4. A row whose `measuredAt` is missing, or further than `staleAfterMs` from `at`, is stale: excluded and
 *    listed with its age.
 * 5. `totalAccountedBytes` is the sum of what remains. The tree measurement is only compared with that
 *    total (`overlapBytes`), never added to it: a parent tree total and its child rows describe the same
 *    memory.
 * 6. `completeness` is `unknown` when nothing was counted, `partial` when any row or subsystem is missing,
 *    stale or failed, and `complete` only when every row was counted with nothing outstanding.
 */
export function reconcile(snapshot: Snapshot, options: ReconcileOptions = {}): Reconciliation {
  const staleAfterMs = options.staleAfterMs ?? STALE_AFTER_MS
  const processes = new Map<string, Row>()
  const duplicates: Array<{ identity: Schema.Schema.Type<typeof ProcessIdentity>; kept: string; dropped: string }> = []
  const unavailable: Array<{ id: string; category: Row["category"]; reason: string }> = []
  const estimated: Row[] = []

  for (const row of snapshot.rows) {
    if (row.basis === "estimated") {
      estimated.push(row)
      continue
    }
    if (row.identity === null) {
      // A measured row without a process identity cannot be reconciled against anything. Its own detail
      // ("access denied", "no creation time") is the reason, so a provider's explanation is not replaced
      // by this layer's wording.
      unavailable.push({ id: row.id, category: row.category, reason: row.detail ?? "measured row has no process identity" })
      continue
    }
    const key = `${row.identity.pid}@${row.identity.startTime}`
    const existing = processes.get(key)
    if (existing === undefined) {
      processes.set(key, row)
      continue
    }
    const kept = preferred(existing, row)
    duplicates.push({ identity: row.identity, kept: kept.id, dropped: kept === existing ? row.id : existing.id })
    processes.set(key, kept)
  }

  const stale: Array<{ id: string; category: Row["category"]; ageMs: number | null; footprintBytes: number }> = []
  const unsupported: Array<{ id: string; category: Row["category"]; reason: string }> = []
  const errors: Array<{ id: string; category: Row["category"]; message: string }> = []
  const counted: Row[] = []

  for (const row of [...processes.values()].sort((left, right) => left.id.localeCompare(right.id))) {
    if (row.status === "error") {
      errors.push({ id: row.id, category: row.category, message: row.detail ?? "collection failed" })
      continue
    }
    if (row.status === "unsupported") {
      unsupported.push({ id: row.id, category: row.category, reason: row.detail ?? "unsupported on this platform" })
      continue
    }
    if (row.status === "unavailable") {
      unavailable.push({ id: row.id, category: row.category, reason: row.detail ?? "provider returned no memory data" })
      continue
    }
    if (row.footprintBytes === null) {
      unavailable.push({ id: row.id, category: row.category, reason: row.detail ?? "measurement has no footprint" })
      continue
    }
    if (row.measuredAt === null) {
      stale.push({ id: row.id, category: row.category, ageMs: null, footprintBytes: row.footprintBytes })
      continue
    }
    const ageMs = Math.abs(snapshot.at - row.measuredAt)
    if (ageMs > staleAfterMs) {
      stale.push({ id: row.id, category: row.category, ageMs, footprintBytes: row.footprintBytes })
      continue
    }
    counted.push(row)
  }

  const rows = counted
    .map((row) => ({ id: row.id, category: row.category, footprintBytes: row.footprintBytes ?? 0 }))
    .sort((left, right) => left.id.localeCompare(right.id))
  const totalAccountedBytes = rows.reduce((sum, row) => sum + row.footprintBytes, 0)
  const estimatedReservedBytes = estimated.reduce((sum, row) => sum + (row.footprintBytes ?? 0), 0)
  const treeFootprintBytes = snapshot.tree?.footprintBytes ?? null
  const overlapBytes = treeFootprintBytes === null ? null : totalAccountedBytes - treeFootprintBytes
  const completeness =
    rows.length === 0
      ? "unknown"
      : stale.length + unsupported.length + unavailable.length + errors.length + snapshot.unmeasured.length > 0
        ? "partial"
        : "complete"

  return {
    at: snapshot.at,
    totalAccountedBytes,
    measuredRowCount: rows.length,
    rows,
    estimatedReservedBytes,
    estimatedRowCount: estimated.length,
    treeFootprintBytes,
    overlapBytes,
    treeConsistent: overlapBytes === null ? null : overlapBytes >= 0,
    completeness,
    stale,
    unsupported,
    unavailable,
    errors,
    duplicates,
    unmeasured: snapshot.unmeasured,
  }
}

// Newest wins; a measured status wins an equal timestamp; the id breaks any remaining tie so the result
// never depends on row order.
function preferred(left: Row, right: Row) {
  const time = (row: Row) => row.measuredAt ?? -1
  if (time(left) !== time(right)) return time(left) > time(right) ? left : right
  const status = (row: Row) => (row.status === "measured" ? 1 : 0)
  if (status(left) !== status(right)) return status(left) > status(right) ? left : right
  return left.id <= right.id ? left : right
}
