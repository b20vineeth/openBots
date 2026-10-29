import { Memory } from "@openbots/schema/memory"
import { MemoryProvider } from "@openbots/schema/memory-provider"
import { MemoryReport } from "@openbots/schema/memory-report"

// WP-04 P2.01: one read-only snapshot for the live panel. It measures on demand through the P1 providers and
// accounts through `Memory.reconcile`, so the panel and a capture can never disagree about what a row means.
//
// Three rules keep it safe to expose to a window:
// - nothing runs until a caller asks, and there is no timer in this module;
// - a second request while one is in flight joins it instead of starting a second OS walk;
// - the whole collection has one deadline, so a wedged provider cannot hang a renderer.

/** One measuring source, as the callers of this module supply them. */
export type LiveProvider = {
  readonly name: string
  /** False when the platform or runtime cannot provide this at all; reported, never called. */
  readonly supported?: boolean
  readonly reason?: string
  readonly read: () => MemoryProvider.ProviderOutput | Promise<MemoryProvider.ProviderOutput>
}

export type LiveSnapshot = {
  readonly at: number
  readonly rows: ReadonlyArray<Memory.Row>
  readonly totals: MemoryReport.Totals
  readonly warnings: ReadonlyArray<string>
  readonly durationMs: number
}

export type LiveMemory = {
  /** Collects one snapshot, or joins the collection already running. */
  readonly read: () => Promise<LiveSnapshot>
  /** Whether a collection is in flight; for tests and for a panel that wants to disable its button. */
  readonly pending: () => boolean
}

export type LiveOptions = {
  readonly providers: ReadonlyArray<LiveProvider>
  /** Whole-snapshot deadline. The plan's §12 degradation budget is 250 ms. */
  readonly timeoutMs?: number
  /** Injected so tests do not depend on wall-clock time. */
  readonly now?: () => number
}

export const DEFAULT_TIMEOUT_MS = 250

const EXPIRED = Symbol("expired")

/**
 * Builds the snapshot reader. Concurrent callers share one collection: the first call starts the walk, later
 * calls resolve with the same result rather than doubling the process-table load.
 */
export function liveMemory(options: LiveOptions): LiveMemory {
  const now = options.now ?? Date.now
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  let inFlight: Promise<LiveSnapshot> | undefined

  const collect = async (): Promise<LiveSnapshot> => {
    const at = now()
    const deadline = at + timeoutMs
    const warnings: string[] = []

    const providers = options.providers.map((provider) => ({
      name: provider.name,
      read: () => readWithinDeadline(provider, () => deadline - now(), timeoutMs, warnings),
    }))

    // `collect` owns the "a provider threw becomes unmeasured" rule; this module only adds the deadline.
    const snapshot = await MemoryProvider.collect({ at, providers })

    return {
      at,
      rows: snapshot.rows,
      totals: MemoryReport.totalsOf(Memory.reconcile(snapshot)),
      warnings,
      durationMs: now() - at,
    }
  }

  return {
    read: () => {
      inFlight ??= collect().finally(() => {
        inFlight = undefined
      })

      return inFlight
    },
    pending: () => inFlight !== undefined,
  }
}

/**
 * Reads one provider within what is left of the budget. An unsupported provider answers without being called; a
 * read that outlives the budget throws, which `collect` records as `unmeasured` for that subsystem alone.
 */
async function readWithinDeadline(
  provider: LiveProvider,
  remaining: () => number,
  timeoutMs: number,
  warnings: string[],
): Promise<MemoryProvider.ProviderOutput> {
  if (provider.supported === false) {
    const reason = provider.reason ?? "unsupported on this platform"

    return { rows: [], unmeasured: [{ subsystem: provider.name, reason }] }
  }

  const left = remaining()

  if (left <= 0) throw new Error(`not collected: the ${timeoutMs} ms snapshot deadline passed before it ran`)

  const reading = Promise.resolve().then(() => provider.read())
  // If the deadline wins, the read continues; its later rejection must not surface as an unhandled one.
  reading.catch(() => undefined)

  let timer: ReturnType<typeof setTimeout> | undefined

  const expired = new Promise<typeof EXPIRED>((resolve) => {
    timer = setTimeout(() => resolve(EXPIRED), left)
  })

  try {
    const outcome = await Promise.race([reading, expired])

    if (outcome !== EXPIRED) return outcome
    warnings.push(`${provider.name} did not answer within ${left} ms`)
    throw new Error(`timed out after ${left} ms`)
  } finally {
    clearTimeout(timer)
  }
}
