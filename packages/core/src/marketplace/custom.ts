export * as CustomRegistry from "./custom.js"

import type { Marketplace } from "@openbots/schema/marketplace"
import { at, list, requireOk, SourceError, sourceUrl, string, type Adapter } from "./types.js"

/**
 * A custom registry is an explicit mapping, never an assumption: the operator names the endpoint, the
 * fields to read, and the authentication header. A registry that does not fit the mapping is reported
 * as invalid metadata instead of being guessed at.
 */

export type CustomConfig = {
  readonly id: string
  readonly name: string
  readonly baseUrl: string
  readonly search: {
    readonly path: string
    readonly queryParam?: string
    readonly pageParam?: string
    readonly pageSizeParam?: string
    /** Dot path to the item array; `servers` when absent. */
    readonly itemsPath?: string
    readonly fields: {
      readonly id: string
      readonly name: string
      readonly description?: string
      readonly version?: string
      readonly repository?: string
      readonly endpoint?: string
      readonly transport?: string
      readonly method?: string
    }
  }
  readonly auth?: { readonly header: string; readonly tokenEnv: string }
  readonly headers?: Readonly<Record<string, string>>
  /** Loopback and plain-HTTP targets are refused unless the operator accepts them explicitly. */
  readonly allowLocalNetwork?: boolean
}

export function customAdapter(config: CustomConfig, options: { readonly token?: string } = {}): Adapter {
  sourceUrl(config.baseUrl, config.allowLocalNetwork)
  const token = options.token ?? (config.auth ? process.env[config.auth.tokenEnv] : undefined)
  return {
    id: "custom",
    name: config.name,
    capabilities: { search: true, list: true, detail: false, versions: false },
    search: async (input, { fetcher, signal }) => {
      if (config.auth && !token)
        throw new SourceError("AUTHENTICATION_REQUIRED", `${config.name} requires the ${config.auth.tokenEnv} token.`)
      const url = new URL(config.search.path, config.baseUrl)
      if (config.search.queryParam && input.text) url.searchParams.set(config.search.queryParam, input.text)
      if (config.search.pageParam) url.searchParams.set(config.search.pageParam, input.cursor ?? "1")
      if (config.search.pageSizeParam) url.searchParams.set(config.search.pageSizeParam, String(input.limit ?? 20))
      const result = await fetcher({
        url: url.href,
        signal,
        headers: {
          ...config.headers,
          ...(config.auth && token ? { [config.auth.header]: `Bearer ${token}` } : {}),
        },
      })
      requireOk(result, config.name)
      return parse(config, result.json)
    },
  }
}

function parse(config: CustomConfig, json: unknown): { entries: Marketplace.Entry[] } {
  const items = at(json, config.search.itemsPath ?? "servers")
  if (!Array.isArray(items)) throw new SourceError("INVALID_METADATA", `${config.name} did not return a server list.`)
  const entries = list(items).flatMap((item) => {
    const sourceId = string(at(item, config.search.fields.id))
    const name = string(at(item, config.search.fields.name))
    if (!sourceId || !name) return []
    const transport = normalizeTransport(string(at(item, config.search.fields.transport ?? "")))
    const method = normalizeMethod(string(at(item, config.search.fields.method ?? "")))
    const endpoint = config.search.fields.endpoint ? string(at(item, config.search.fields.endpoint)) : undefined
    const repository = config.search.fields.repository ? string(at(item, config.search.fields.repository)) : undefined
    const description = config.search.fields.description ? string(at(item, config.search.fields.description)) : undefined
    const version = config.search.fields.version ? string(at(item, config.search.fields.version)) : undefined
    return [
      {
        id: `custom:${config.id}:${sourceId}`,
        sourceId,
        source: "custom",
        sourceName: config.name,
        name,
        ...(description ? { description } : {}),
        ...(version ? { version } : {}),
        ...(repository ? { repository } : {}),
        ...(endpoint ? { endpoint } : {}),
        transports: [transport],
        methods: [method],
        environment: [],
        authentication: false,
        compatibility: endpoint || repository ? "needs-review" : "unsupported",
        compatibilityDetail:
          endpoint || repository
            ? "A custom registry's metadata is not verified by this application."
            : "The entry names neither a repository nor an endpoint.",
        alsoAvailableFrom: [],
        warnings: ["Listed by a custom registry; review the source before installing."],
      } satisfies Marketplace.Entry,
    ]
  })
  return { entries }
}

function normalizeTransport(value: string | undefined): Marketplace.Transport {
  if (value === "stdio" || value === "http" || value === "sse") return value
  if (value === "streamable-http") return "http"
  return "unknown"
}

function normalizeMethod(value: string | undefined): Marketplace.InstallMethod {
  if (value === "npm" || value === "pypi" || value === "oci" || value === "remote" || value === "git" || value === "binary")
    return value
  return "unknown"
}
