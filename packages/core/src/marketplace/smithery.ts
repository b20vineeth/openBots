export * as SmitheryRegistry from "./smithery.js"

import type { Marketplace } from "@openbots/schema/marketplace"
import { at, list, record, requireOk, string, type Adapter } from "./types.js"

/**
 * Smithery's public registry (`registry.smithery.ai/servers`). Its listing says whether a server is
 * remotely hosted and whether the publisher is verified, but it does not publish a connection URL or
 * the authentication a remote server would need, so those entries stay "needs-review". The listing's
 * `search` parameter is accepted but not applied, so text filtering happens here instead.
 */

const baseUrl = "https://registry.smithery.ai"

export function smitheryAdapter(options: { readonly baseUrl?: string; readonly apiKey?: string } = {}): Adapter {
  const root = options.baseUrl ?? baseUrl
  return {
    id: "smithery",
    name: "Smithery",
    capabilities: { search: true, list: true, detail: false, versions: false },
    search: async (input, { fetcher, signal }) => {
      const url = new URL(`${root}/servers`)
      if (input.text) url.searchParams.set("search", input.text)
      url.searchParams.set("page", input.cursor ?? "1")
      url.searchParams.set("pageSize", String(Math.min(input.limit ?? 20, 100)))
      const result = await fetcher({
        url: url.href,
        signal,
        ...(options.apiKey ? { headers: { authorization: `Bearer ${options.apiKey}` } } : {}),
      })
      requireOk(result, "Smithery")
      const listing = parse(result.json)
      if (!input.text) return listing
      const text = input.text.toLowerCase()
      return {
        ...listing,
        entries: listing.entries.filter((entry) => `${entry.name} ${entry.description ?? ""}`.toLowerCase().includes(text)),
      }
    },
  }
}

function parse(json: unknown): { entries: Marketplace.Entry[]; nextCursor?: string } {
  const entries = list(at(json, "servers")).flatMap((item) => {
    const server = record(item)
    const sourceId = string(server?.qualifiedName) ?? string(server?.id)
    if (!server || !sourceId) return []
    const remote = server.remote === true
    const verified = server.verified === true
    const transports: Marketplace.Transport[] = remote ? ["http"] : ["unknown"]
    const methods: Marketplace.InstallMethod[] = remote ? ["remote"] : ["unknown"]
    return [
      {
        id: `smithery:${sourceId}`,
        sourceId,
        source: "smithery",
        sourceName: "Smithery",
        name: string(server.displayName) ?? sourceId,
        ...(string(server.description) ? { description: string(server.description) } : {}),
        ...(string(server.namespace) ? { publisher: string(server.namespace) } : {}),
        transports,
        methods,
        environment: [],
        authentication: false,
        compatibility: "needs-review",
        compatibilityDetail: remote
          ? "The registry does not publish this hosted server's connection URL or authentication requirements."
          : "The registry does not publish how this server is installed or run.",
        alsoAvailableFrom: [],
        warnings: [
          ...(verified ? [] : ["The publisher is not verified by Smithery."]),
          ...(remote ? ["Smithery hosts this server; connection details are not part of the listing."] : []),
        ],
      } satisfies Marketplace.Entry,
    ]
  })

  const current = Number(at(json, "pagination.currentPage") ?? 1)
  const total = Number(at(json, "pagination.totalPages") ?? current)
  return { entries, ...(current < total ? { nextCursor: String(current + 1) } : {}) }
}
