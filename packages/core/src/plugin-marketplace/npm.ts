export * as PluginNpm from "./npm.js"

import type { PluginMarketplace } from "@openbots/schema/plugin-marketplace"
import { at, list, record, requireOk, string, type Fetcher } from "../marketplace/types.js"
import type { PluginAdapter } from "./types.js"

/**
 * npm discovery through the public registry API. Search results do not declare an entry point or API
 * version, so they are reported as needing review; `detail` reads the package manifest statically and
 * never imports the package.
 */

const baseUrl = "https://registry.npmjs.org"
/** Package keywords the existing plugin loader already treats as plugin markers. */
const pluginKeywords = ["openbots-plugin", "opencode-plugin", "openbots", "opencode"]

export function npmAdapter(options: { readonly baseUrl?: string } = {}): PluginAdapter {
  const root = options.baseUrl ?? baseUrl
  return {
    id: "npm",
    name: "npm Registry",
    capabilities: { search: true, detail: true, versions: true },
    search: async (input, { fetcher, signal }) => {
      const url = new URL(`${root}/-/v1/search`)
      url.searchParams.set("text", input.text ?? "keywords:openbots-plugin keywords:opencode-plugin")
      url.searchParams.set("size", String(Math.min(input.limit ?? 20, 250)))
      if (input.from !== undefined) url.searchParams.set("from", String(input.from))
      const result = await fetcher({ url: url.href, signal })
      requireOk(result, "The npm registry")
      return parseSearch(result.json)
    },
    detail: async (input, { fetcher, signal }) => {
      const url = new URL(`${root}/${encodeURIComponent(input.id).replace(/^%40/, "@")}`)
      const result = await fetcher({ url: url.href, signal })
      requireOk(result, "The npm registry")
      return parseDetail(input.id, input.version, result.json)
    },
  }
}

function parseSearch(json: unknown): { entries: PluginMarketplace.Entry[]; total?: number } {
  const entries = list(at(json, "objects")).flatMap((item) => {
    const pkg = record(record(item)?.package)
    const name = string(pkg?.name)
    if (!pkg || !name) return []
    const links = record(pkg.links)
    return [
      {
        id: `npm:${name}`,
        sourceId: name,
        source: "npm",
        sourceName: "npm Registry",
        name,
        packageName: name,
        ...(string(pkg.description) ? { description: string(pkg.description) } : {}),
        ...(string(record(pkg.publisher)?.username) ? { publisher: string(record(pkg.publisher)?.username) } : {}),
        ...(string(pkg.version) ? { version: string(pkg.version) } : {}),
        ...(string(links?.repository) ? { repository: string(links?.repository) } : {}),
        compatibility: "needs-review",
        compatibilityDetail: "A search result does not declare the package's entry point; inspect the package before installing.",
        dependencies: [],
        alsoAvailableFrom: [],
        warnings: [],
      } satisfies PluginMarketplace.Entry,
    ]
  })
  const total = at(json, "total")
  return { entries, ...(typeof total === "number" ? { total } : {}) }
}

export function parseDetail(name: string, version: string | undefined, json: unknown): PluginMarketplace.Entry | undefined {
  const document = record(json)
  if (!document || string(document.name) !== name) return undefined
  const versions = record(document.versions)
  const latest = string(record(document["dist-tags"])?.latest)
  const wanted = version ?? latest
  const manifest = wanted ? record(versions?.[wanted]) : undefined
  if (!manifest) return undefined
  const keywords = list(manifest.keywords).flatMap((item) => (typeof item === "string" ? [item.toLowerCase()] : []))
  const plugin = keywords.some((keyword) => pluginKeywords.includes(keyword))
  const entrypoint = entrypointOf(manifest)
  const compatibility: PluginMarketplace.Compatibility = !plugin ? "unsupported" : entrypoint ? "compatible" : "invalid"

  return {
    id: `npm:${name}`,
    sourceId: name,
    source: "npm",
    sourceName: "npm Registry",
    name,
    packageName: name,
    ...(string(manifest.description) ? { description: string(manifest.description) } : {}),
    ...(string(record(manifest.repository)?.url) ? { repository: string(record(manifest.repository)?.url) } : {}),
    ...(string(manifest.version) ? { version: string(manifest.version) } : {}),
    ...(entrypoint ? { entrypoint } : {}),
    compatibility,
    compatibilityDetail: !plugin
      ? "The package does not declare an OpenBots or plugin keyword."
      : entrypoint
        ? "The package declares a server entry point; it is not executed during inspection."
        : "The package declares no loadable server entry point.",
    dependencies: Object.keys(record(manifest.dependencies) ?? {}),
    alsoAvailableFrom: [],
    warnings: plugin
      ? ["Plugins run inside the server process; compatibility is not a sandbox."]
      : ["This package is not declared as a plugin."],
  }
}

function entrypointOf(manifest: Record<string, unknown>) {
  const exports = record(manifest.exports)
  const server = exports?.["./server"]
  if (typeof server === "string") return server
  const serverObject = record(server)
  if (string(serverObject?.import)) return string(serverObject?.import)
  if (string(serverObject?.default)) return string(serverObject?.default)
  const root = exports?.["."]
  if (typeof root === "string") return root
  return string(record(root)?.import) ?? string(manifest.main)
}

export const httpManifestFetcher: Fetcher = async (input) => {
  const response = await fetch(input.url, {
    headers: { accept: "application/json", ...input.headers },
    signal: input.signal ?? AbortSignal.timeout(20_000),
  })
  return { status: response.status, json: await response.json().catch(() => undefined) }
}
