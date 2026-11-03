import { describe, expect, test } from "bun:test"
import { createMarketplace, installationStatus, previewEntry } from "../src/marketplace/index.js"
import { customAdapter, type CustomConfig } from "../src/marketplace/custom.js"
import { officialAdapter } from "../src/marketplace/official.js"
import { smitheryAdapter } from "../src/marketplace/smithery.js"
import { glamaAdapter } from "../src/marketplace/glama.js"
import type { FetchResult, Fetcher } from "../src/marketplace/types.js"

const officialPayload = {
  servers: [
    {
      server: {
        name: "ac.example/filesystem",
        description: "Filesystem access",
        version: "1.2.0",
        repository: { url: "https://github.com/example/fs", subfolder: "packages/fs" },
        packages: [
          {
            registryType: "npm",
            identifier: "fs-mcp",
            version: "1.2.0",
            transport: { type: "stdio" },
            environmentVariables: [
              { name: "ROOT", isRequired: true, description: "Root directory" },
              { name: "TOKEN", isSecret: true },
            ],
          },
        ],
        remotes: [],
      },
      _meta: { "io.modelcontextprotocol.registry/official": { isLatest: true } },
    },
    {
      server: { name: "ac.example/filesystem", version: "1.1.0", packages: [] },
      _meta: { "io.modelcontextprotocol.registry/official": { isLatest: false } },
    },
  ],
  metadata: { nextCursor: "cursor-1", count: 2 },
}

const smitheryPayload = {
  servers: [
    {
      id: "50f26566",
      qualifiedName: "brave",
      namespace: "brave",
      displayName: "Brave Search",
      description: "Search the web",
      verified: true,
      remote: true,
    },
  ],
  pagination: { currentPage: 1, pageSize: 1, totalPages: 250 },
}

const routed = (routes: Record<string, () => FetchResult>) => {
  const calls: string[] = []
  const fetcher: Fetcher = async (input) => {
    calls.push(input.url)
    const host = new URL(input.url).host
    const route = routes[host]
    if (!route) return { status: 404 }
    return route()
  }
  return { fetcher, calls }
}

const fixed = (json: unknown) => {
  const calls: string[] = []
  const headers: (Readonly<Record<string, string>> | undefined)[] = []
  const fetcher: Fetcher = async (input) => {
    calls.push(input.url)
    headers.push(input.headers)
    return { status: 200, json }
  }
  return { fetcher, calls, headers }
}

const customConfig = (overrides: { auth?: CustomConfig["auth"]; baseUrl?: string } = {}): CustomConfig => ({
  id: "acme",
  name: "Acme Registry",
  baseUrl: "https://registry.example",
  search: {
    path: "/search",
    queryParam: "q",
    pageParam: "page",
    itemsPath: "items",
    fields: { id: "key", name: "title", description: "summary", version: "v", repository: "repo", transport: "tr", method: "how" },
  },
  ...overrides,
})

describe("official MCP registry adapter", () => {
  test("normalizes package, repository, and environment metadata", async () => {
    const { fetcher } = fixed(officialPayload)
    const { entries } = await officialAdapter().search({ limit: 10 }, { fetcher })
    expect(entries).toHaveLength(1)
    const entry = entries[0]!
    expect(entry.id).toBe("official:ac.example/filesystem")
    expect(entry.sourceId).toBe("ac.example/filesystem")
    expect(entry.publisher).toBe("ac.example")
    expect(entry.version).toBe("1.2.0")
    expect(entry.repository).toBe("https://github.com/example/fs/tree/HEAD/packages/fs")
    expect(entry.transports).toEqual(["stdio"])
    expect(entry.methods).toEqual(["npm"])
    expect(entry.compatibility).toBe("needs-review")
    expect(entry.environment).toEqual([
      { name: "ROOT", required: true, secret: false, description: "Root directory" },
      { name: "TOKEN", required: false, secret: true },
    ])
    expect(entry.warnings).toContain("The server lives in the repository subdirectory packages/fs.")
  })

  test("keeps one entry per server name, preferring the latest version", async () => {
    const { fetcher } = fixed(officialPayload)
    const { entries } = await officialAdapter().search({}, { fetcher })
    expect(entries.map((entry) => entry.version)).toEqual(["1.2.0"])
  })

  test("returns the registry cursor and encodes the search text", async () => {
    const { fetcher, calls } = fixed(officialPayload)
    const result = await officialAdapter().search({ text: "file system", limit: 5 }, { fetcher })
    expect(result.nextCursor).toBe("cursor-1")
    expect(calls[0]).toContain("search=file+system")
  })
})

describe("smithery adapter", () => {
  test("maps hosted servers without inventing a connection URL", async () => {
    const { fetcher } = fixed(smitheryPayload)
    const { entries, nextCursor } = await smitheryAdapter().search({ limit: 1 }, { fetcher })
    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      id: "smithery:brave",
      name: "Brave Search",
      publisher: "brave",
      transports: ["http"],
      methods: ["remote"],
      compatibility: "needs-review",
      alsoAvailableFrom: [],
    })
    expect(entries[0]!.endpoint).toBeUndefined()
    expect(entries[0]!.warnings[0]).toContain("Smithery hosts this server")
    expect(nextCursor).toBe("2")
  })

  test("reports a missing API key as authentication required", async () => {
    const fetcher: Fetcher = async () => ({ status: 401 })
    const marketplace = createMarketplace({ fetcher, adapters: [smitheryAdapter()] })
    const result = await marketplace.search({ text: "brave" })
    expect(result.entries).toEqual([])
    expect(result.failures).toEqual([{ source: "smithery", code: "AUTHENTICATION_REQUIRED", message: "Smithery requires an API key." }])
  })

  test("uses the search parameter this registry accepts", async () => {
    const { fetcher, calls } = fixed(smitheryPayload)
    await smitheryAdapter().search({ text: "brave" }, { fetcher })
    expect(calls[0]).toContain("search=brave")
    expect(calls[0]).not.toContain("q=brave")
  })

  test("filters text locally because the registry ignores the search parameter", async () => {
    const { fetcher } = fixed(smitheryPayload)
    const unmatched = await smitheryAdapter().search({ text: "filesystem" }, { fetcher })
    expect(unmatched.entries).toEqual([])
    const matched = await smitheryAdapter().search({ text: "brave" }, { fetcher })
    expect(matched.entries.map((entry) => entry.id)).toEqual(["smithery:brave"])
  })
})

describe("marketplace search", () => {
  const adapters = () => [
    officialAdapter({ baseUrl: "https://official.test/v0" }),
    smitheryAdapter({ baseUrl: "https://smithery.test" }),
  ]

  test("keeps results when another marketplace fails", async () => {
    const { fetcher } = routed({
      "official.test": () => ({ status: 200, json: officialPayload }),
      "smithery.test": () => ({ status: 503 }),
    })
    const result = await createMarketplace({ fetcher, adapters: adapters() }).search({})
    expect(result.entries.map((entry) => entry.id)).toEqual(["official:ac.example/filesystem"])
    expect(result.failures).toEqual([{ source: "smithery", code: "UNAVAILABLE", message: "Smithery is unavailable (503)." }])
    expect(result.partial).toBe(true)
  })

  test("reports Glama as unsupported instead of scraping it", async () => {
    const { fetcher } = routed({ "official.test": () => ({ status: 200, json: officialPayload }) })
    const marketplace = createMarketplace({
      fetcher,
      adapters: [officialAdapter({ baseUrl: "https://official.test/v0" }), glamaAdapter()],
    })
    const result = await marketplace.search({})
    expect(result.entries).toHaveLength(1)
    expect(result.failures[0]).toMatchObject({ source: "glama", code: "UNSUPPORTED" })
    expect(marketplace.sources().find((source) => source.id === "glama")?.capabilities.search).toBe(false)
  })

  test("filters by transport, method, compatibility, source, and text", async () => {
    const { fetcher } = routed({
      "official.test": () => ({ status: 200, json: officialPayload }),
      "smithery.test": () => ({ status: 200, json: smitheryPayload }),
    })
    const marketplace = createMarketplace({ fetcher, adapters: adapters() })
    expect((await marketplace.search({ transport: "stdio" })).entries.map((entry) => entry.id)).toEqual([
      "official:ac.example/filesystem",
    ])
    expect((await marketplace.search({ method: "remote" })).entries.map((entry) => entry.id)).toEqual(["smithery:brave"])
    expect((await marketplace.search({ source: "smithery" })).entries.map((entry) => entry.id)).toEqual(["smithery:brave"])
    expect((await marketplace.search({ compatibility: "needs-review" })).entries).toHaveLength(2)
    expect((await marketplace.search({ text: "filesystem access" })).entries.map((entry) => entry.id)).toEqual([
      "official:ac.example/filesystem",
    ])
    expect((await marketplace.search({ text: "nothing here" })).entries).toEqual([])
  })

  test("merges the same server from two sources and keeps both source names", async () => {
    const { fetcher } = routed({
      "official.test": () => ({ status: 200, json: officialPayload }),
      "registry.example": () => ({
        status: 200,
        json: {
          items: [
            {
              key: "fs",
              title: "ac.example/filesystem",
              summary: "A different description",
              v: "1.2.0",
              repo: "https://github.com/example/fs",
            },
          ],
        },
      }),
    })
    const marketplace = createMarketplace({
      fetcher,
      adapters: [officialAdapter({ baseUrl: "https://official.test/v0" }), customAdapter(customConfig())],
    })
    const { entries } = await marketplace.search({})
    expect(entries).toHaveLength(1)
    expect(entries[0]!.alsoAvailableFrom).toContain("custom")
    expect(entries[0]!.source).toBe("official")
  })

  test("caches repeat searches and refreshes after the TTL", async () => {
    const { fetcher, calls } = fixed(officialPayload)
    let clock = 0
    const marketplace = createMarketplace({
      fetcher,
      adapters: [officialAdapter()],
      now: () => clock,
      cacheTtlMs: 1_000,
    })
    await marketplace.search({ text: "fs" })
    await marketplace.search({ text: "fs" })
    expect(calls).toHaveLength(1)
    clock = 1_001
    await marketplace.search({ text: "fs" })
    expect(calls).toHaveLength(2)
  })

  test("bounds the cache and evicts the oldest query", async () => {
    const { fetcher, calls } = fixed(officialPayload)
    const marketplace = createMarketplace({
      fetcher,
      adapters: [officialAdapter()],
      maxCacheEntries: 1,
      cacheTtlMs: 60_000,
    })
    await marketplace.search({ text: "a" })
    await marketplace.search({ text: "b" })
    expect(calls).toHaveLength(2)
    await marketplace.search({ text: "a" })
    expect(calls).toHaveLength(3)
  })
})

describe("custom registries", () => {
  test("sends the configured token and maps declared fields", async () => {
    const { fetcher, headers } = fixed({
      items: [
        {
          key: "fs",
          title: "Fixture FS",
          summary: "Reads files",
          v: "2.0.0",
          repo: "https://github.com/example/fs",
          tr: "stdio",
          how: "npm",
        },
      ],
    })
    const adapter = customAdapter(customConfig({ auth: { header: "authorization", tokenEnv: "MARKETPLACE_TEST_TOKEN" } }), {
      token: "secret-token",
    })
    const { entries } = await adapter.search({ text: "fs" }, { fetcher })
    expect(headers[0]).toMatchObject({ authorization: "Bearer secret-token" })
    expect(entries[0]).toMatchObject({
      id: "custom:acme:fs",
      source: "custom",
      sourceName: "Acme Registry",
      name: "Fixture FS",
      version: "2.0.0",
      transports: ["stdio"],
      methods: ["npm"],
      compatibility: "needs-review",
    })
  })

  test("reports a configured registry without its token as authentication required", async () => {
    const key = "MARKETPLACE_TEST_UNSET_TOKEN"
    delete process.env[key]
    const adapter = customAdapter(customConfig({ auth: { header: "authorization", tokenEnv: key } }))
    const { fetcher } = fixed({ items: [] })
    const marketplace = createMarketplace({ fetcher, adapters: [adapter] })
    const result = await marketplace.search({ source: "custom" })
    expect(result.failures).toEqual([
      { source: "custom", code: "AUTHENTICATION_REQUIRED", message: `Acme Registry requires the ${key} token.` },
    ])
  })

  test("refuses registry URLs that are not HTTPS or target the local machine", () => {
    expect(() => customAdapter(customConfig({ baseUrl: "http://registry.example" }))).toThrow("must use HTTPS")
    expect(() => customAdapter(customConfig({ baseUrl: "https://127.0.0.1" }))).toThrow("must not target the local machine")
    expect(() => customAdapter(customConfig({ baseUrl: "https://user:pass@registry.example" }))).toThrow(
      "must not contain credentials",
    )
  })

  test("reports a registry whose response does not match the mapping", async () => {
    const { fetcher } = fixed({ unexpected: [] })
    const marketplace = createMarketplace({ fetcher, adapters: [customAdapter(customConfig())] })
    const result = await marketplace.search({})
    expect(result.failures[0]).toMatchObject({ code: "INVALID_METADATA" })
    expect(result.entries).toEqual([])
  })
})

describe("installation gate", () => {
  test("marketplace installation stays disabled until approval and audit ship", () => {
    const status = installationStatus()
    expect(status.available).toBe(false)
    expect(status.reason).toContain("approval flow")
  })

  test("no marketplace entry claims to be installable", async () => {
    const { fetcher } = fixed(officialPayload)
    const result = await createMarketplace({ fetcher, adapters: [officialAdapter()] }).search({})
    expect(result.entries.length).toBeGreaterThan(0)
    expect(Object.keys(result.entries[0]!)).not.toContain("installable")
  })

  test("previews required configuration and permissions without enabling installation", async () => {
    const { fetcher } = fixed(officialPayload)
    const { entries } = await createMarketplace({ fetcher, adapters: [officialAdapter()] }).search({})
    const preview = previewEntry(entries[0]!, "global")
    expect(preview.installable).toBe(false)
    expect(preview.scope).toBe("global")
    expect(preview.requiredEnvironment.map((variable) => variable.name)).toEqual(["ROOT"])
    expect(preview.permissions).toEqual(["extension.install", "extension.execute"])
    expect(preview.warnings).toContain("Installing would download and run code from this repository.")
    expect(preview.reason).toContain("approval flow")
  })
})

describe("source descriptions", () => {
  test("declares capabilities per source", () => {
    const marketplace = createMarketplace({ fetcher: fixed({}).fetcher })
    expect(marketplace.sources()).toEqual([
      { id: "official", name: "Official MCP Registry", capabilities: { search: true, list: true, detail: false, versions: true }, enabled: true },
      { id: "smithery", name: "Smithery", capabilities: { search: true, list: true, detail: false, versions: false }, enabled: true },
      { id: "glama", name: "Glama", capabilities: { search: false, list: false, detail: false, versions: false }, enabled: true },
    ])
  })
})

