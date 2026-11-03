export * as OfficialRegistry from "./official.js"

import type { Marketplace } from "@openbots/schema/marketplace"
import { at, list, record, requireOk, string, type Adapter, type Fetcher } from "./types.js"

/**
 * The Official MCP Registry (`registry.modelcontextprotocol.io/v0`). Its listing publishes package,
 * remote, environment, and repository metadata, but no compatibility or trust claim: a local package
 * is reported as needing review because its runtime and platform are not verified here.
 */

const baseUrl = "https://registry.modelcontextprotocol.io/v0"
const metaKey = "io.modelcontextprotocol.registry/official"

export function officialAdapter(options: { readonly baseUrl?: string } = {}): Adapter {
  const root = options.baseUrl ?? baseUrl
  return {
    id: "official",
    name: "Official MCP Registry",
    capabilities: { search: true, list: true, detail: false, versions: true },
    search: async (input, { fetcher, signal }) => {
      const url = new URL(`${root}/servers`)
      if (input.text) url.searchParams.set("search", input.text)
      url.searchParams.set("limit", String(Math.min(input.limit ?? 20, 100)))
      if (input.cursor) url.searchParams.set("cursor", input.cursor)
      return parse(await fetchJson(fetcher, url, signal))
    },
  }
}

async function fetchJson(fetcher: Fetcher, url: URL, signal?: AbortSignal) {
  const result = await fetcher({ url: url.href, signal })
  requireOk(result, "The Official MCP Registry")
  return result.json
}

/** One entry per server name: the registry lists every published version separately. */
function parse(json: unknown) {
  const rows = list(at(json, "servers"))
  const latest = new Map<string, Record<string, unknown>>()
  for (const row of rows) {
    const server = record(record(row)?.server)
    const name = string(server?.name)
    if (!server || !name) continue
    const official = record(record(record(row)?._meta)?.[metaKey])
    const current = latest.get(name)
    if (!current || official?.isLatest === true) latest.set(name, record(row)!)
  }

  const entries = Array.from(latest.values()).flatMap((row) => entry(row))
  const cursor = string(at(json, "metadata.nextCursor"))
  return { entries, ...(cursor ? { nextCursor: cursor } : {}) } satisfies { entries: Marketplace.Entry[]; nextCursor?: string }
}

function entry(row: Record<string, unknown>): Marketplace.Entry[] {
  const server = record(row.server)
  const name = string(server?.name)
  if (!server || !name) return []
  const packages = list(server.packages).flatMap((item) => {
    const entry = record(item)
    return entry ? [entry] : []
  })
  const remotes = list(server.remotes).flatMap((item) => {
    const entry = record(item)
    return entry ? [entry] : []
  })
  const transports = new Set<Marketplace.Transport>()
  for (const item of packages) {
    const type = string(record(item.transport)?.type)
    transports.add(type === "stdio" ? "stdio" : type === "sse" ? "sse" : type ? "http" : "unknown")
  }
  for (const item of remotes) {
    const type = string(item.type)
    transports.add(type === "sse" ? "sse" : "http")
  }

  const methods = new Set<Marketplace.InstallMethod>()
  for (const item of packages) {
    const registry = string(item.registryType)
    methods.add(
      registry === "npm" ? "npm" : registry === "pypi" ? "pypi" : registry === "oci" || registry === "docker" ? "oci" : "unknown",
    )
  }
  if (remotes.length) methods.add("remote")

  const repository = record(server.repository)
  const base = string(repository?.url)
  const subfolder = string(repository?.subfolder)
  const environment = environmentFor(packages)
  const remoteOnly = remotes.length > 0 && packages.length === 0
  const endpoint = remotes.length === 1 ? string(remotes[0]?.url) : undefined

  return [
    {
      id: `official:${name}`,
      sourceId: name,
      source: "official",
      sourceName: "Official MCP Registry",
      name,
      ...(string(server.description) ? { description: string(server.description) } : {}),
      ...(name.includes("/") ? { publisher: name.slice(0, name.lastIndexOf("/")) } : {}),
      ...(string(server.version) ? { version: string(server.version) } : {}),
      ...(base ? { repository: subfolder ? `${base}/tree/HEAD/${subfolder}` : base } : {}),
      ...(endpoint ? { endpoint } : {}),
      transports: transports.size ? Array.from(transports) : ["unknown"],
      methods: methods.size ? Array.from(methods) : ["unknown"],
      environment,
      authentication: false,
      compatibility: remoteOnly ? "compatible" : "needs-review",
      ...(remoteOnly ? {} : { compatibilityDetail: "The server runs locally; its runtime and platform are not verified." }),
      alsoAvailableFrom: [],
      warnings: [
        ...(subfolder ? [`The server lives in the repository subdirectory ${subfolder}.`] : []),
        ...(environment.some((item) => item.secret) ? ["The server requires secret values."] : []),
      ],
    },
  ]
}

function environmentFor(packages: readonly Record<string, unknown>[]): Marketplace.Environment[] {
  const byName = new Map<string, Marketplace.Environment>()
  for (const item of packages) {
    for (const raw of list(item.environmentVariables)) {
      const variable = record(raw)
      const name = string(variable?.name)
      if (!variable || !name) continue
      byName.set(name, {
        name,
        required: variable.isRequired === true || byName.get(name)?.required === true,
        secret: variable.isSecret === true || byName.get(name)?.secret === true,
        ...(string(variable.description) ? { description: string(variable.description) } : {}),
      })
    }
  }
  return Array.from(byName.values())
}
