export * as MemoryManifest from "./memory-manifest.js"

import { Schema } from "effect"
import { Memory } from "./memory.js"
import { MemoryReport } from "./memory-report.js"
import { NonNegativeInt, optional } from "./schema.js"

// WP-04 P1.03: the manifest written alongside a capture. It answers "what did this capture try, what did it
// get, and may I trust it as complete" — and it is the place where a partial capture stays visibly partial.
// A missing measurement is never written as zero, here or in the report.

export const MANIFEST_VERSION = 2

export const ProviderStatus = Schema.Literals(["collected", "failed", "unsupported", "skipped"]).annotate({
  identifier: "MemoryManifest.ProviderStatus",
  description:
    "collected: rows arrived. failed: the provider errored. unsupported: this platform has no provider. skipped: not requested for this capture.",
})

export const Status = Schema.Literals(["complete", "partial", "failed"]).annotate({
  identifier: "MemoryManifest.Status",
  description:
    "complete: the full window was sampled, every requested provider collected and the report is complete. partial: written, but something is missing, unknown or cut short. failed: no report was produced.",
})

/**
 * Why sampling ended. A capture that stopped early is a smaller capture, not a complete one, so `status`
 * cannot be `complete` unless the requested window was actually sampled.
 */
export const Stopped = Schema.Literals(["duration", "sample-cap", "timeout", "cancelled"]).annotate({
  identifier: "MemoryManifest.Stopped",
  description: "duration: the requested window finished. Any other value means sampling ended early.",
})

export interface Provider extends Schema.Schema.Type<typeof Provider> {}
export const Provider = Schema.Struct({
  name: Schema.String,
  status: ProviderStatus,
  /** 0 is a real answer here: the provider ran and found nothing to report. */
  rowCount: NonNegativeInt,
  detail: Schema.NullOr(Schema.String),
}).annotate({ identifier: "MemoryManifest.Provider" })

export interface Artifact extends Schema.Schema.Type<typeof Artifact> {}
export const Artifact = Schema.Struct({
  name: Schema.String,
  /** Relative to the capture directory, so a capture stays movable. */
  path: Schema.String,
  bytes: optional(NonNegativeInt),
  sha256: optional(Schema.String),
}).annotate({ identifier: "MemoryManifest.Artifact" })

export const Config = Schema.Struct({
  staleAfterMs: NonNegativeInt,
  /** Null means one frame was taken, not a sampled run. */
  cadenceMs: Schema.NullOr(NonNegativeInt),
  durationMs: Schema.NullOr(NonNegativeInt),
  /** Providers this capture asked for, in request order. */
  providers: Schema.Array(Schema.String),
}).annotate({ identifier: "MemoryManifest.Config" })

export const ReportSummary = Schema.Struct({
  version: NonNegativeInt,
  accountingVersion: NonNegativeInt,
  completeness: MemoryReport.Completeness,
  totalAccountedBytes: Memory.Bytes,
  measuredRowCount: NonNegativeInt,
  /** Carried so a reader of the manifest alone cannot mistake an unmeasured subsystem for zero bytes. */
  unmeasured: Schema.Array(Memory.Unmeasured),
}).annotate({ identifier: "MemoryManifest.ReportSummary" })

export interface Manifest extends Schema.Schema.Type<typeof Manifest> {}
export const Manifest = Schema.Struct({
  version: Schema.Literal(MANIFEST_VERSION),
  accountingVersion: NonNegativeInt,
  captureId: Schema.String.check(Schema.isNonEmpty()),
  status: Status,
  stopped: Stopped,
  startedAt: Memory.Timestamp,
  /** Null when the capture never finished; that is what makes an aborted run distinguishable. */
  endedAt: Schema.NullOr(Memory.Timestamp),
  config: Config,
  providers: Schema.Array(Provider),
  artifacts: Schema.Array(Artifact),
  /** Null when no `memory.json` was produced. */
  report: Schema.NullOr(ReportSummary),
  errors: Schema.Array(Schema.Struct({ provider: Schema.String, message: Schema.String })),
  warnings: Schema.Array(Schema.String),
}).annotate({ identifier: "MemoryManifest.Manifest" })

export type FromInput = {
  readonly captureId: string
  readonly startedAt: number
  readonly endedAt: number | null
  readonly stopped: Schema.Schema.Type<typeof Stopped>
  readonly config: Schema.Schema.Type<typeof Config>
  readonly providers: ReadonlyArray<Provider>
  readonly artifacts: ReadonlyArray<Artifact>
  /** The report this manifest describes, or null when the capture failed. */
  readonly report: MemoryReport.Report | null
  readonly errors?: ReadonlyArray<{ provider: string; message: string }>
  readonly warnings?: ReadonlyArray<string>
}

/**
 * Builds a manifest and derives `status` from what actually happened, so a writer cannot label a capture
 * complete while a provider failed or the report was `unknown`.
 */
export function from(input: FromInput): Manifest {
  const base: Omit<Manifest, "status"> = {
    version: MANIFEST_VERSION,
    accountingVersion: input.report?.accountingVersion ?? MemoryReport.ACCOUNTING_VERSION,
    captureId: input.captureId,
    stopped: input.stopped,
    startedAt: input.startedAt,
    endedAt: input.endedAt,
    config: input.config,
    providers: [...input.providers],
    artifacts: [...input.artifacts],
    report: input.report === null ? null : summaryOf(input.report),
    errors: [...(input.errors ?? [])],
    warnings: [...(input.warnings ?? [])],
  }
  const manifest: Manifest = { ...base, status: deriveStatus(base) }
  const problems = verify(manifest, input.report ?? undefined)
  if (problems.length > 0) throw new Error(`invalid capture manifest: ${problems.join("; ")}`)
  return manifest
}

/**
 * Checks an already-written manifest. Pass the report to also cross-check that the two artifacts describe
 * the same capture and agree on its totals.
 */
export function verify(manifest: Manifest, report?: MemoryReport.Report): string[] {
  const problems: string[] = []
  if (manifest.endedAt !== null && manifest.endedAt < manifest.startedAt)
    problems.push(`endedAt ${manifest.endedAt} precedes startedAt ${manifest.startedAt}`)

  const requested = manifest.config.providers
  const reported = manifest.providers.map((provider) => provider.name)
  for (const name of requested) {
    const matches = reported.filter((reportedName) => reportedName === name)
    if (matches.length === 0) problems.push(`requested provider ${name} has no result entry`)
    if (matches.length > 1) problems.push(`provider ${name} appears ${matches.length} times`)
  }
  for (const name of reported) {
    if (!requested.includes(name)) problems.push(`provider ${name} is not part of the requested configuration`)
  }

  if (manifest.status !== deriveStatus(manifest))
    problems.push(`status ${manifest.status} does not follow from provider results and report completeness`)

  const hasReportArtifact = manifest.artifacts.some((artifact) => artifact.name === "memory.json")
  if (manifest.report === null && hasReportArtifact) problems.push("manifest references memory.json but has no report summary")
  if (manifest.report !== null && !hasReportArtifact) problems.push("report summary present but no memory.json artifact")

  if (manifest.report !== null && manifest.report.accountingVersion !== manifest.accountingVersion)
    problems.push(
      `report accountingVersion ${manifest.report.accountingVersion} differs from manifest ${manifest.accountingVersion}`,
    )

  if (report === undefined) return problems
  if (manifest.report === null) {
    problems.push("report supplied for a manifest that has none")
    return problems
  }
  if (manifest.captureId !== report.captureId)
    problems.push(`captureId ${manifest.captureId} does not match report ${report.captureId}`)
  if (manifest.accountingVersion !== report.accountingVersion)
    problems.push(`accountingVersion ${manifest.accountingVersion} does not match report ${report.accountingVersion}`)
  const summary = summaryOf(report)
  if (JSON.stringify(summary) !== JSON.stringify(manifest.report))
    problems.push(`report summary disagrees with the report: ${JSON.stringify(summary)}`)
  return problems
}

/**
 * Canonical serialization: pretty two-space JSON, no trailing newline. Decoding first fixes key order to the
 * schema, so a re-serialized manifest is byte-identical to the file it was read from.
 */
export function serialize(manifest: Manifest): string {
  return JSON.stringify(Schema.decodeUnknownSync(Manifest)(manifest), null, 2)
}

/** Decodes a manifest and rejects it when it is malformed or its status contradicts its own evidence. */
export function parse(input: unknown, report?: MemoryReport.Report): Manifest {
  const value = typeof input === "string" ? JSON.parse(input) : input
  const manifest = Schema.decodeUnknownSync(Manifest)(value)
  const problems = verify(manifest, report)
  if (problems.length > 0) throw new Error(`inconsistent capture manifest: ${problems.join("; ")}`)
  return manifest
}

function summaryOf(report: MemoryReport.Report): Schema.Schema.Type<typeof ReportSummary> {
  return {
    version: report.version,
    accountingVersion: report.accountingVersion,
    completeness: report.totals.completeness,
    totalAccountedBytes: report.totals.totalAccountedBytes,
    measuredRowCount: report.totals.measuredRowCount,
    unmeasured: report.totals.unmeasured,
  }
}

// The one place completion is decided. `verify` re-derives it from the written artifact, so a status that was
// asserted rather than earned is rejected.
function deriveStatus(manifest: Omit<Manifest, "status">): Manifest["status"] {
  if (manifest.report === null || manifest.endedAt === null) return "failed"
  // A window that was cut short sampled less than it promised, however clean its rows were.
  if (manifest.stopped !== "duration") return "partial"
  const allCollected = manifest.config.providers.every(
    (name) => manifest.providers.find((provider) => provider.name === name)?.status === "collected",
  )
  return allCollected && manifest.report.completeness === "complete" && manifest.providers.length > 0
    ? "complete"
    : "partial"
}
