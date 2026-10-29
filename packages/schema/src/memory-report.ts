export * as MemoryReport from "./memory-report.js"

import { Schema } from "effect"
import { Memory } from "./memory.js"
import { NonNegativeInt, optional } from "./schema.js"

// WP-04 P1.03: the persisted `memory.json` v2 artifact. It carries the P1.01 snapshot unchanged and the
// reconciliation of that snapshot, so every number in a capture can be re-derived from the capture itself.
// There is one accounting rule — `Memory.reconcile` — and this module stores and checks its output rather
// than restating it.

/** The artifact's own shape. Bumps when a field is added, renamed or removed. */
export const REPORT_VERSION = 2
/**
 * The reconciliation rules the numbers were produced with. Bumps when `Memory.reconcile` changes meaning, so
 * a reader can refuse to compare against an older capture instead of silently mixing definitions.
 */
export const ACCOUNTING_VERSION = 2

const captureId = Schema.String.check(Schema.isNonEmpty())

export interface Environment extends Schema.Schema.Type<typeof Environment> {}
export const Environment = Schema.Struct({
  /** `process.platform`, e.g. "win32". */
  os: Schema.String,
  /** `process.arch`, e.g. "x64". */
  arch: Schema.String,
  /** OS release string; absent when the host could not report one. */
  release: optional(Schema.String),
  runtime: Schema.Struct({
    bun: optional(Schema.String),
    node: optional(Schema.String),
    electron: optional(Schema.String),
  }),
  /**
   * Physical memory of the host in bytes. Null when the platform did not report it — never 0, which would
   * read as an empty machine.
   */
  totalPhysicalBytes: Schema.NullOr(Memory.Bytes),
}).annotate({ identifier: "MemoryReport.Environment" })

export interface Git extends Schema.Schema.Type<typeof Git> {}
export const Git = Schema.Struct({
  commit: Schema.NullOr(Schema.String),
  branch: Schema.NullOr(Schema.String),
  /** Null when the state is unknown, e.g. no repository at the captured path. */
  dirty: Schema.NullOr(Schema.Boolean),
}).annotate({ identifier: "MemoryReport.Git" })

export const Completeness = Schema.Literals(["complete", "partial", "unknown"]).annotate({
  identifier: "MemoryReport.Completeness",
  description: "complete: every row counted. partial: something is stale, failed or unmeasured. unknown: nothing could be counted.",
})

const Reason = Schema.Struct({ id: Schema.String, category: Memory.Category, reason: Schema.String })

export type Completeness = Schema.Schema.Type<typeof Completeness>

export interface Totals extends Schema.Schema.Type<typeof Totals> {}
export const Totals = Schema.Struct({
  at: Memory.Timestamp,
  totalAccountedBytes: Memory.Bytes,
  measuredRowCount: NonNegativeInt,
  /** Estimates stay separate: they are never part of `totalAccountedBytes`. */
  estimatedReservedBytes: Memory.Bytes,
  estimatedRowCount: NonNegativeInt,
  treeFootprintBytes: Schema.NullOr(Memory.Bytes),
  /** Signed on purpose: a tree larger than the rows is a real, reportable state. */
  overlapBytes: Schema.NullOr(Schema.Int),
  treeConsistent: Schema.NullOr(Schema.Boolean),
  completeness: Completeness,
  stale: Schema.Array(
    Schema.Struct({
      id: Schema.String,
      category: Memory.Category,
      ageMs: Schema.NullOr(NonNegativeInt),
      footprintBytes: Memory.Bytes,
    }),
  ),
  unsupported: Schema.Array(Reason),
  unavailable: Schema.Array(Reason),
  /** Collection failures, kept apart from `unavailable`: a failed read is not a missing metric. */
  errors: Schema.Array(Schema.Struct({ id: Schema.String, category: Memory.Category, message: Schema.String })),
  duplicates: Schema.Array(
    Schema.Struct({ identity: Memory.ProcessIdentity, kept: Schema.String, dropped: Schema.String }),
  ),
  unmeasured: Schema.Array(Memory.Unmeasured),
}).annotate({ identifier: "MemoryReport.Totals", description: "Memory.reconcile's output, persisted verbatim." })

export interface Report extends Schema.Schema.Type<typeof Report> {}
export const Report = Schema.Struct({
  version: Schema.Literal(REPORT_VERSION),
  accountingVersion: Schema.Literal(ACCOUNTING_VERSION),
  captureId,
  at: Memory.Timestamp,
  /** The staleness window these totals were computed with, so `stale[]` can be re-derived. */
  policy: Schema.Struct({ staleAfterMs: NonNegativeInt }),
  environment: Environment,
  git: Git,
  snapshot: Memory.Snapshot,
  totals: Totals,
  warnings: Schema.Array(Schema.String),
}).annotate({ identifier: "MemoryReport.Report" })

export type BuildInput = {
  readonly captureId: string
  readonly at: number
  readonly environment: Environment
  readonly git: Git
  readonly snapshot: Memory.Snapshot
  /** Defaults to `Memory.STALE_AFTER_MS`. Recorded in the artifact either way. */
  readonly staleAfterMs?: number
  readonly warnings?: ReadonlyArray<string>
}

/** Builds a report, deriving `totals` from the snapshot through the P1.01 contract. */
export function build(input: BuildInput): Report {
  const staleAfterMs = input.staleAfterMs ?? Memory.STALE_AFTER_MS
  // Sorted input makes the artifact independent of provider completion order.
  const snapshot = { ...input.snapshot, rows: input.snapshot.rows.toSorted((left, right) => left.id.localeCompare(right.id)) }
  const report: Report = {
    version: REPORT_VERSION,
    accountingVersion: ACCOUNTING_VERSION,
    captureId: input.captureId,
    at: input.at,
    policy: { staleAfterMs },
    environment: input.environment,
    git: input.git,
    snapshot,
    totals: totalsOf(Memory.reconcile(snapshot, { staleAfterMs })),
    warnings: [...(input.warnings ?? [])],
  }
  const problems = verify(report)
  if (problems.length > 0) throw new Error(`invalid memory report: ${problems.join("; ")}`)
  return report
}

/**
 * Checks a decoded report against its own snapshot. Empty means consistent.
 *
 * The stored totals are a convenience for readers; this is what stops a hand-edited or half-written artifact
 * from claiming an account the rows do not support.
 */
export function verify(report: Report): string[] {
  const problems: string[] = []
  if (report.at !== report.snapshot.at)
    problems.push(`report.at ${report.at} does not equal snapshot.at ${report.snapshot.at}`)
  if (report.totals.at !== report.at) problems.push(`totals.at ${report.totals.at} does not equal report.at ${report.at}`)
  const expected = totalsOf(Memory.reconcile(report.snapshot, { staleAfterMs: report.policy.staleAfterMs }))
  if (JSON.stringify(expected) === JSON.stringify(report.totals)) return problems

  for (const key of Object.keys(expected) as Array<keyof typeof expected>) {
    if (JSON.stringify(expected[key]) === JSON.stringify(report.totals[key])) continue
    problems.push(`totals.${key} disagrees with its rows: stored ${JSON.stringify(report.totals[key])}, recomputed ${JSON.stringify(expected[key])}`)
  }
  return problems
}

/**
 * Canonical serialization: pretty two-space JSON, no trailing newline.
 *
 * The value is decoded first so key order follows the schema rather than whatever order the caller built the
 * object in. Without that, `serialize(parse(text))` would differ from `text` and two captures of the same
 * state would not be byte-identical.
 */
export function serialize(report: Report): string {
  return JSON.stringify(Schema.decodeUnknownSync(Report)(report), null, 2)
}

/**
 * Decodes an artifact — an object or its JSON text — and rejects it when it is malformed or its totals do
 * not match its rows.
 */
export function parse(input: unknown): Report {
  const value = typeof input === "string" ? JSON.parse(input) : input
  const report = Schema.decodeUnknownSync(Report)(value)
  const problems = verify(report)
  if (problems.length > 0) throw new Error(`inconsistent memory report: ${problems.join("; ")}`)
  return report
}

/**
 * The persisted shape of one reconciliation. Exported because the live snapshot returns the identical totals:
 * the panel and a capture must report the same numbers for the same rows, from one mapping rather than two.
 */
export function totalsOf(reconciliation: Memory.Reconciliation): Totals {
  return {
    at: reconciliation.at,
    totalAccountedBytes: reconciliation.totalAccountedBytes,
    measuredRowCount: reconciliation.measuredRowCount,
    estimatedReservedBytes: reconciliation.estimatedReservedBytes,
    estimatedRowCount: reconciliation.estimatedRowCount,
    treeFootprintBytes: reconciliation.treeFootprintBytes,
    overlapBytes: reconciliation.overlapBytes,
    treeConsistent: reconciliation.treeConsistent,
    completeness: reconciliation.completeness,
    stale: reconciliation.stale.map((row) => ({
      id: row.id,
      category: row.category,
      ageMs: row.ageMs,
      footprintBytes: row.footprintBytes,
    })),
    unsupported: reconciliation.unsupported,
    unavailable: reconciliation.unavailable,
    errors: reconciliation.errors,
    duplicates: reconciliation.duplicates,
    unmeasured: reconciliation.unmeasured,
  }
}
