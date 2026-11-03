export * as MarketplaceAggregate from "./aggregate.js"

import type { Marketplace } from "@openbots/schema/marketplace"
import { glamaAdapter } from "./glama.js"
import { officialAdapter } from "./official.js"
import { smitheryAdapter } from "./smithery.js"
import { httpFetcher, SourceError, type Adapter, type Fetcher } from "./types.js"

export type Options = {
  readonly fetcher?: Fetcher
  readonly adapters?: readonly Adapter[]
  readonly cacheTtlMs?: number
  readonly maxCacheEntries?: number
  readonly now?: () => number
}

const defaultTtlMs = 60_000
const defaultMaxEntries = 64

/**
 * Discovery across every enabled source. A failing source contributes a failure record and never
 * removes another source's results, and nothing here installs or executes anything.
 */
export function createMarketplace(options: Options = {}) {
  const fetcher = options.fetcher ?? httpFetcher
  const now = options.now ?? Date.now
  const ttl = options.cacheTtlMs ?? defaultTtlMs
  const maxEntries = options.maxCacheEntries ?? defaultMaxEntries
  const adapters = options.adapters ?? [officialAdapter(), smitheryAdapter(), glamaAdapter()]
  const cache = new Map<string, { at: number; result: Marketplace.Result }>()

  return {
    sources: (): Marketplace.SourceInfo[] =>
      adapters.map((adapter) => ({
        id: adapter.id,
        name: adapter.name,
        capabilities: adapter.capabilities,
        enabled: true,
      })),

    search: async (query: Marketplace.Query = {}): Promise<Marketplace.Result> => {
      const key = JSON.stringify(query)
      const cached = cache.get(key)
      if (cached && now() - cached.at < ttl) return cached.result

      const selected = query.source ? adapters.filter((adapter) => adapter.id === query.source) : adapters
      const settled = await Promise.all(
        selected.map(async (adapter) => {
          try {
            return { adapter, result: await adapter.search({ text: query.text, limit: query.limit, cursor: query.cursor }, { fetcher }) }
          } catch (error) {
            return { adapter, failure: failureFor(adapter, error) }
          }
        }),
      )

      const failures = settled.flatMap((item) => (item.failure ? [item.failure] : []))
      const merged = dedupe(settled.flatMap((item) => item.result?.entries ?? []))
      const entries = merged
        .filter((entry) => matches(entry, query))
        .sort((left, right) => left.name.localeCompare(right.name))
        .slice(0, query.limit ?? 50)
      const nextCursor = settled.length === 1 ? settled[0]?.result?.nextCursor : undefined
      const result: Marketplace.Result = {
        entries,
        failures,
        partial: failures.length > 0,
        ...(nextCursor ? { nextCursor } : {}),
      }

      cache.set(key, { at: now(), result })
      if (cache.size > maxEntries) cache.delete(cache.keys().next().value!)
      return result
    },
  }
}

function failureFor(adapter: Adapter, error: unknown): Marketplace.SourceFailure {
  const failure = error instanceof SourceError ? error : undefined
  return {
    source: adapter.id,
    code: failure?.code ?? "UNAVAILABLE",
    message: failure?.message ?? `${adapter.name} could not be reached.`,
  }
}

function matches(entry: Marketplace.Entry, query: Marketplace.Query) {
  if (query.text) {
    const text = query.text.toLowerCase()
    const haystack = `${entry.name} ${entry.description ?? ""} ${entry.publisher ?? ""}`.toLowerCase()
    if (!haystack.includes(text)) return false
  }
  if (query.source && entry.source !== query.source) return false
  if (query.transport && !entry.transports.includes(query.transport)) return false
  if (query.method && !entry.methods.includes(query.method)) return false
  if (query.compatibility && entry.compatibility !== query.compatibility) return false
  return true
}

const rank = { compatible: 2, "needs-review": 1, unsupported: 0 } as const

/** Same server name and version across sources becomes one row that still names every source. */
function dedupe(entries: readonly Marketplace.Entry[]) {
  const byKey = new Map<string, Marketplace.Entry>()
  for (const entry of entries) {
    const key = `${entry.name.trim().toLowerCase()}::${entry.version ?? ""}`
    const current = byKey.get(key)
    if (!current) {
      byKey.set(key, entry)
      continue
    }
    const better = rank[entry.compatibility] > rank[current.compatibility] ? entry : current
    const other = better === entry ? current : entry
    byKey.set(key, {
      ...better,
      alsoAvailableFrom: Array.from(new Set([...better.alsoAvailableFrom, other.source, ...other.alsoAvailableFrom])),
    })
  }
  return Array.from(byKey.values())
}
