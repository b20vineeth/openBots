export * as PluginMarketplaceAggregate from "./aggregate.js"

import type { PluginMarketplace } from "@openbots/schema/plugin-marketplace"
import { httpFetcher, SourceError, type Fetcher } from "../marketplace/types.js"
import type { PluginAdapter } from "./types.js"

export type Options = {
  readonly fetcher?: Fetcher
  readonly adapters?: readonly PluginAdapter[]
  readonly cacheTtlMs?: number
  readonly maxCacheEntries?: number
  readonly now?: () => number
}

const defaultTtlMs = 60_000
const defaultMaxEntries = 64

/**
 * Plugin discovery across enabled sources. Installation is deliberately absent: plugins run inside
 * the server process, so a person must approve execution through the extension approval flow that is
 * not exposed yet. Discovery only lists and describes packages.
 */
export function createPluginMarketplace(options: Options = {}) {
  const fetcher = options.fetcher ?? httpFetcher
  const now = options.now ?? Date.now
  const ttl = options.cacheTtlMs ?? defaultTtlMs
  const maxEntries = options.maxCacheEntries ?? defaultMaxEntries
  const adapters = options.adapters ?? []
  const cache = new Map<string, { at: number; result: PluginMarketplace.Result }>()

  return {
    sources: (): PluginMarketplace.SourceInfo[] =>
      adapters.map((adapter) => ({
        id: adapter.id,
        name: adapter.name,
        capabilities: adapter.capabilities,
        enabled: true,
      })),

    search: async (query: PluginMarketplace.Query = {}): Promise<PluginMarketplace.Result> => {
      const key = JSON.stringify(query)
      const cached = cache.get(key)
      if (cached && now() - cached.at < ttl) return cached.result

      const selected = query.source ? adapters.filter((adapter) => adapter.id === query.source) : adapters
      const settled = await Promise.all(
        selected.map(async (adapter) => {
          try {
            return {
              adapter,
              result: await adapter.search({ text: query.text, limit: query.limit, from: query.from }, { fetcher }),
            }
          } catch (error) {
            return { adapter, failure: failureFor(adapter, error) }
          }
        }),
      )
      const entries = dedupe(settled.flatMap((item) => item.result?.entries ?? []))
        .filter((entry) => matches(entry, query))
        .sort((left, right) => left.name.localeCompare(right.name))
        .slice(0, query.limit ?? 50)
      const total = settled.length === 1 ? settled[0]?.result?.total : undefined
      const result: PluginMarketplace.Result = {
        entries,
        failures: settled.flatMap((item) => (item.failure ? [item.failure] : [])),
        partial: settled.some((item) => item.failure !== undefined),
        ...(total === undefined ? {} : { total }),
      }
      cache.set(key, { at: now(), result })
      if (cache.size > maxEntries) cache.delete(cache.keys().next().value!)
      return result
    },
  }
}

const blocked =
  "Third-party plugins run inside the server process and the plugin installation approval route is not exposed, so installation stays blocked."

export function installationStatus() {
  return { available: false as const, reason: blocked }
}

/** The permission categories an approved plugin install would need; nothing is installed here. */
export function installPlan(entry: PluginMarketplace.Entry): PluginMarketplace.Plan {
  return {
    entry,
    installable: false,
    reason: blocked,
    permissions: ["extension.install", "extension.source", "extension.execute"],
    approvalRequired: true,
  }
}

function failureFor(adapter: PluginAdapter, error: unknown): PluginMarketplace.Failure {
  const failure = error instanceof SourceError ? error : undefined
  return {
    source: adapter.id,
    code: (failure?.code ?? "UNAVAILABLE") as PluginMarketplace.Failure["code"],
    message: failure?.message ?? `${adapter.name} could not be reached.`,
  }
}

function matches(entry: PluginMarketplace.Entry, query: PluginMarketplace.Query) {
  if (query.text) {
    const text = query.text.toLowerCase()
    if (!`${entry.name} ${entry.packageName ?? ""} ${entry.description ?? ""}`.toLowerCase().includes(text)) return false
  }
  if (query.source && entry.source !== query.source) return false
  if (query.compatibility && entry.compatibility !== query.compatibility) return false
  return true
}

const rank = { compatible: 4, limitations: 3, configuration: 2, "needs-review": 1, unsupported: 0, invalid: 0 } as const

/** Merges only an identical package and version; similar names stay separate entries. */
function dedupe(entries: readonly PluginMarketplace.Entry[]) {
  const byKey = new Map<string, PluginMarketplace.Entry>()
  for (const entry of entries) {
    const key = entry.packageName ? `${entry.packageName}@${entry.version ?? ""}` : entry.id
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
