import { mkdir } from "node:fs/promises"
import path from "node:path"
import { Memory } from "@openbots/schema/memory"
import { MemoryManifest } from "@openbots/schema/memory-manifest"
import { MemoryProvider } from "@openbots/schema/memory-provider"
import { MemoryReport } from "@openbots/schema/memory-report"

// WP-04 P1.04: one on-demand capture. It samples an injected provider set for a bounded window, streams one
// timeline line per sample, and writes a memory.json v2 report plus a manifest last. Nothing here schedules
// itself: a capture runs when called and stops when it finishes, times out, is cancelled, or hits its buffer
// cap.

export type CaptureProvider = {
  readonly name: string
  /** False when the platform cannot provide this at all; it is recorded as unsupported and never called. */
  readonly supported?: boolean
  readonly reason?: string
  readonly read: () => MemoryProvider.ProviderOutput | Promise<MemoryProvider.ProviderOutput>
}

export type CaptureOptions = {
  /** Also the output directory name; the caller guarantees it is unique and does not exist yet. */
  readonly captureId: string
  /** Final output directory. Created here, and the capture refuses to write into an existing one. */
  readonly directory: string
  /** Sampling interval in milliseconds. */
  readonly intervalMs: number
  /** Sampling window in milliseconds; samples continue while elapsed < duration. */
  readonly durationMs: number
  /** Hard wall-clock limit; defaults to the window plus one interval. */
  readonly timeoutMs?: number
  /** Hard cap on buffered samples, so a long window cannot grow memory without bound. */
  readonly maxSamples?: number
  readonly staleAfterMs?: number
  readonly providers: ReadonlyArray<CaptureProvider>
  readonly environment: MemoryReport.Environment
  readonly git: MemoryReport.Git
  readonly signal?: AbortSignal
  /** Injected so tests can run a 60 s window in microseconds. */
  readonly now?: () => number
  readonly sleep?: (ms: number) => Promise<void>
}

export type CaptureResult = {
  readonly directory: string
  readonly status: MemoryManifest.Manifest["status"]
  readonly stopped: MemoryManifest.Manifest["stopped"]
  readonly samples: number
  readonly totalAccountedBytes: number
  readonly completeness: MemoryReport.Completeness
  readonly artifacts: ReadonlyArray<{ readonly name: string; readonly bytes: number; readonly sha256: string }>
  readonly report: MemoryReport.Report
  readonly manifest: MemoryManifest.Manifest
}

export const DEFAULT_INTERVAL_MS = 25
export const DEFAULT_DURATION_MS = 2_000
export const DEFAULT_MAX_SAMPLES = 512

type StopReason = MemoryManifest.Manifest["stopped"]

type Sample = {
  readonly index: number
  readonly at: number
  readonly snapshot: Memory.Snapshot
  readonly reconciliation: Memory.Reconciliation
  readonly providers: ReadonlyArray<MemoryManifest.Provider>
  readonly failures: ReadonlyArray<{ readonly provider: string; readonly message: string }>
}

/**
 * Runs one capture and writes `memory-timeline.jsonl`, `summary.md`, `memory.json` and `manifest.json`.
 *
 * The manifest is written last so a script can wait for it, matching the existing heap-snapshot capture.
 */
export async function capture(options: CaptureOptions): Promise<CaptureResult> {
  const now = options.now ?? Date.now
  const sleep = options.sleep ?? ((ms: number) => Bun.sleep(ms))
  const maxSamples = options.maxSamples ?? DEFAULT_MAX_SAMPLES
  const startedAt = now()
  const timeoutAt = startedAt + (options.timeoutMs ?? options.durationMs + options.intervalMs)

  // The parent may not exist yet; the capture directory itself is created without `recursive`, so an existing
  // directory means an existing capture and this throws instead of overwriting it.
  await mkdir(path.dirname(options.directory), { recursive: true })
  await mkdir(options.directory, { recursive: false })

  const timeline: string[] = []
  const warnings: string[] = []
  const transient: string[] = []
  let last: Sample | undefined
  let stopped: StopReason = "duration"

  const reason = (): "cancelled" | "timeout" | undefined => {
    if (options.signal?.aborted) return "cancelled"
    if (now() > timeoutAt) return "timeout"
    return undefined
  }

  while (timeline.length < maxSamples) {
    const interruption = reason()
    if (interruption !== undefined) {
      stopped = interruption
      break
    }
    if (last !== undefined && now() - startedAt >= options.durationMs) break

    const sampleStartedAt = now()
    last = await takeSample({ at: sampleStartedAt, index: timeline.length, providers: options.providers })
    if (last.failures.length > 0)
      transient.push(...last.failures.map((failure) => `${failure.provider}: ${failure.message}`))
    timeline.push(timelineLine(last))

    // No point sleeping past the end of the window or the timeout. The sample's own cost is subtracted, so the
    // cadence stays close to the requested interval instead of drifting by the walk time each round.
    const elapsed = now() - startedAt
    const remaining = Math.min(options.durationMs, options.timeoutMs ?? Number.POSITIVE_INFINITY) - elapsed
    if (remaining <= 0) {
      stopped = elapsed >= options.durationMs ? "duration" : "timeout"
      break
    }
    await sleep(Math.min(Math.max(0, options.intervalMs - (now() - sampleStartedAt)), remaining))
  }
  if (stopped === "duration" && timeline.length >= maxSamples) stopped = "sample-cap"

  // A sample cannot be missing here: the loop takes one before any condition can end it.
  const final = last ?? (await takeSample({ at: now(), index: 0, providers: options.providers }))
  if (last === undefined) timeline.push(timelineLine(final))

  const endedAt = now()
  if (stopped === "sample-cap")
    warnings.push(`stopped after ${timeline.length} samples at the ${maxSamples}-sample buffer cap`)
  if (stopped === "timeout") warnings.push(`timed out after ${endedAt - startedAt} ms with ${timeline.length} samples`)
  if (stopped === "cancelled") warnings.push(`cancelled after ${timeline.length} samples`)
  if (transient.length > 0)
    warnings.push(`${transient.length} provider failure(s) during capture: ${[...new Set(transient)].join("; ")}`)

  const report = MemoryReport.build({
    captureId: options.captureId,
    at: final.at,
    environment: options.environment,
    git: options.git,
    snapshot: final.snapshot,
    staleAfterMs: options.staleAfterMs,
    warnings,
  })
  const summary = summarize({
    report,
    providers: final.providers,
    samples: timeline.length,
    stopped,
    startedAt,
    endedAt,
    intervalMs: options.intervalMs,
    durationMs: options.durationMs,
    timeline: timeline.map((line) => JSON.parse(line) as TimelineLine),
  })

  const artifacts = {
    timeline: await writeArtifact(options.directory, "memory-timeline.jsonl", timeline.join("\n") + "\n"),
    summary: await writeArtifact(options.directory, "summary.md", summary),
    report: await writeArtifact(options.directory, "memory.json", MemoryReport.serialize(report) + "\n"),
  }
  const manifest = MemoryManifest.from({
    captureId: options.captureId,
    startedAt,
    endedAt,
    stopped,
    config: {
      staleAfterMs: report.policy.staleAfterMs,
      cadenceMs: options.intervalMs,
      durationMs: options.durationMs,
      providers: options.providers.map((provider) => provider.name),
    },
    providers: final.providers,
    artifacts: [artifacts.report, artifacts.timeline, artifacts.summary].map((artifact) => ({
      name: artifact.name,
      path: artifact.name,
      bytes: artifact.bytes,
      sha256: artifact.sha256,
    })),
    report,
    errors: final.failures.slice(),
    warnings,
  })
  // Written last: a reader waits for this file to know the capture is done.
  const manifestArtifact = await writeArtifact(options.directory, "manifest.json", MemoryManifest.serialize(manifest) + "\n")

  return {
    directory: options.directory,
    status: manifest.status,
    stopped,
    samples: timeline.length,
    totalAccountedBytes: report.totals.totalAccountedBytes,
    completeness: report.totals.completeness,
    artifacts: [...Object.values(artifacts), manifestArtifact].map((artifact) => ({
      name: artifact.name,
      bytes: artifact.bytes,
      sha256: artifact.sha256,
    })),
    report,
    manifest,
  }
}

/**
 * One sample. Providers run through `MemoryProvider.collect`, so a throw degrades to an `unmeasured` entry
 * by the contract's own rule; the wrapper only records which provider failed, for the manifest.
 */
async function takeSample(input: {
  at: number
  index: number
  providers: ReadonlyArray<CaptureProvider>
}): Promise<Sample> {
  const states: MemoryManifest.Provider[] = []
  const failures: Array<{ provider: string; message: string }> = []
  const tracked = input.providers.map((provider) => {
    if (provider.supported === false) {
      const reasonText = provider.reason ?? "unsupported on this platform"
      states.push({ name: provider.name, status: "unsupported", rowCount: 0, detail: reasonText })
      return { name: provider.name, read: () => ({ rows: [], unmeasured: [{ subsystem: provider.name, reason: reasonText }] }) }
    }
    return {
      name: provider.name,
      read: async () => {
        try {
          const output = await provider.read()
          states.push({ name: provider.name, status: "collected" as const, rowCount: output.rows.length, detail: null })
          return output
        } catch (cause) {
          const message = cause instanceof Error ? cause.message : String(cause)
          states.push({ name: provider.name, status: "failed" as const, rowCount: 0, detail: message })
          failures.push({ provider: provider.name, message })
          throw cause
        }
      },
    }
  })

  const snapshot = await MemoryProvider.collect({ at: input.at, providers: tracked })
  return {
    index: input.index,
    at: input.at,
    snapshot,
    reconciliation: Memory.reconcile(snapshot),
    // Request order, so the manifest reads like the configuration.
    providers: input.providers.map(
      (provider) => states.find((state) => state.name === provider.name) ?? {
        name: provider.name,
        status: "skipped" as const,
        rowCount: 0,
        detail: null,
      },
    ),
    failures,
  }
}

export type TimelineLine = {
  readonly i: number
  readonly at: number
  readonly totalAccountedBytes: number
  readonly measuredRowCount: number
  readonly completeness: MemoryReport.Completeness
  readonly overlapBytes: number | null
  readonly stale: number
  readonly unavailable: number
  readonly unmeasured: ReadonlyArray<{ readonly subsystem: string; readonly reason: string }>
  readonly rows: ReadonlyArray<{
    readonly pid: number | null
    readonly startTime: number | null
    readonly category: Memory.Row["category"]
    readonly source: Memory.Row["source"]
    readonly footprintBytes: number | null
    readonly privateBytes: number | null
    readonly status: Memory.Row["status"]
  }>
}

// Compact per-sample line: enough to see a trend and which process grew, small enough for a 25 ms cadence.
function timelineLine(sample: Sample): string {
  const line: TimelineLine = {
    i: sample.index,
    at: sample.at,
    totalAccountedBytes: sample.reconciliation.totalAccountedBytes,
    measuredRowCount: sample.reconciliation.measuredRowCount,
    completeness: sample.reconciliation.completeness,
    overlapBytes: sample.reconciliation.overlapBytes,
    stale: sample.reconciliation.stale.length,
    unavailable: sample.reconciliation.unavailable.length,
    unmeasured: sample.snapshot.unmeasured,
    rows: sample.snapshot.rows.map((row) => ({
      pid: row.identity?.pid ?? null,
      startTime: row.identity?.startTime ?? null,
      category: row.category,
      source: row.source,
      footprintBytes: row.footprintBytes,
      privateBytes: row.privateBytes,
      status: row.status,
    })),
  }
  return JSON.stringify(line)
}

async function writeArtifact(directory: string, name: string, text: string) {
  await Bun.write(path.join(directory, name), text)
  return {
    name,
    bytes: Buffer.byteLength(text),
    sha256: new Bun.CryptoHasher("sha256").update(text).digest("hex"),
  }
}

const MiB = 1024 * 1024
const mib = (bytes: number) => `${(bytes / MiB).toFixed(1)} MiB`

/**
 * The human summary: what was captured, whether it can be trusted, how it moved, and where the bytes went.
 * Every list is printed even when empty, so a reader cannot mistake an unmeasured subsystem for zero.
 */
export function summarize(input: {
  report: MemoryReport.Report
  providers: ReadonlyArray<MemoryManifest.Provider>
  samples: number
  stopped: StopReason
  startedAt: number
  endedAt: number
  intervalMs: number
  durationMs: number
  timeline: ReadonlyArray<TimelineLine>
}): string {
  const { report } = input
  const totals = report.totals
  const series = input.timeline.map((line) => line.totalAccountedBytes)
  const peak = series.length === 0 ? 0 : Math.max(...series)
  const peakAt = input.timeline.find((line) => line.totalAccountedBytes === peak)?.i ?? 0
  const top = [...report.snapshot.rows]
    .filter((row) => row.footprintBytes !== null)
    .sort((left, right) => (right.footprintBytes ?? 0) - (left.footprintBytes ?? 0))
    .slice(0, 5)

  const lines = [
    `# Memory capture ${report.captureId}`,
    "",
    `- **Status:** ${input.stopped === "duration" ? "window completed" : `stopped early (${input.stopped})`}`,
    `- **Completeness:** ${totals.completeness}`,
    `- **Window:** ${input.samples} sample(s) every ${input.intervalMs} ms, requested ${input.durationMs} ms`,
    `- **Started / ended:** ${new Date(input.startedAt).toISOString()} → ${new Date(input.endedAt).toISOString()}`,
    `- **Host:** ${report.environment.os}/${report.environment.arch}${report.environment.release === undefined ? "" : ` ${report.environment.release}`}`,
    `- **Physical memory:** ${report.environment.totalPhysicalBytes === null ? "not reported" : mib(report.environment.totalPhysicalBytes)}`,
    `- **Git:** ${report.git.commit ?? "unknown"} on ${report.git.branch ?? "unknown"}${report.git.dirty === null ? "" : report.git.dirty ? " (dirty)" : " (clean)"}`,
    "",
    "## Accounted memory",
    "",
    `- **Total accounted:** ${mib(totals.totalAccountedBytes)} (${totals.totalAccountedBytes} bytes) over ${totals.measuredRowCount} row(s)`,
    `- **Estimated reservations:** ${mib(totals.estimatedReservedBytes)} over ${totals.estimatedRowCount} row(s); never part of the total`,
    `- **Tree cross-check:** ${totals.treeFootprintBytes === null ? "not measured" : `${mib(totals.treeFootprintBytes)} (overlap ${mib(totals.overlapBytes ?? 0)})`}`,
    `- **Peak of the window:** ${mib(peak)} at sample ${peakAt}`,
    "",
    "## Providers",
    "",
    "| Provider | Status | Rows | Detail |",
    "| --- | --- | --- | --- |",
    ...input.providers.map(
      (provider) => `| ${provider.name} | ${provider.status} | ${provider.rowCount} | ${provider.detail ?? ""} |`,
    ),
    "",
    "## Largest rows in the final sample",
    "",
    ...(top.length === 0
      ? ["None. Nothing was measurable, which is not the same as zero usage."]
      : [
          "| Process | Category | Source | Footprint | Private |",
          "| --- | --- | --- | --- | --- |",
          ...top.map(
            (row) =>
              `| ${row.identity === null ? "unknown" : `${row.identity.pid}@${row.identity.startTime}`} | ${row.category} | ${row.source} | ${mib(row.footprintBytes ?? 0)} | ${row.privateBytes === null ? "—" : mib(row.privateBytes)} |`,
          ),
        ]),
    "",
    "## Not counted",
    "",
    `- **Stale:** ${listOrNone(totals.stale.map((row) => `${row.id} (${row.ageMs === null ? "age unknown" : `${row.ageMs} ms old`})`))}`,
    `- **Unavailable:** ${listOrNone(totals.unavailable.map((row) => `${row.id}: ${row.reason}`))}`,
    `- **Unsupported:** ${listOrNone(totals.unsupported.map((row) => `${row.id}: ${row.reason}`))}`,
    `- **Collection errors:** ${listOrNone(totals.errors.map((row) => `${row.id}: ${row.message}`))}`,
    `- **Unmeasured subsystems:** ${listOrNone(totals.unmeasured.map((entry) => `${entry.subsystem}: ${entry.reason}`))}`,
    `- **Duplicate rows dropped:** ${listOrNone(totals.duplicates.map((entry) => `${entry.dropped} kept as ${entry.kept}`))}`,
    "",
    "## Warnings",
    "",
    listOrNone(report.warnings),
    "",
  ]
  return lines.join("\n")
}

function listOrNone(values: ReadonlyArray<string>) {
  return values.length === 0 ? "none" : values.join("; ")
}
