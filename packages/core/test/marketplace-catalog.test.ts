import { describe, expect, test } from "bun:test"
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { createCatalog, official } from "../src/catalog/index.js"
import { satisfies } from "../src/catalog/compatibility.js"

const commit = "a".repeat(40)
const digest = `sha256:${"b".repeat(64)}`

const entry = (overrides: Record<string, unknown> = {}) => ({
  id: "dev.openbots.weather",
  name: "Weather",
  description: "Forecasts as a skill",
  type: "skill" as const,
  category: "productivity",
  publisher: { id: "openbots", name: "OpenBots", verified: false },
  version: "1.2.3",
  repository: {
    url: "https://github.com/b20vineeth/openbots-marketplace",
    tag: "v1.2.3",
    commit,
    manifestPath: "extensions/weather/openbots.json",
    digest,
  },
  compatibility: { openbots: "^2.0.0", platforms: ["win32", "darwin", "linux"] },
  icon: "icons/weather.png",
  tags: ["weather"],
  documentation: "https://example.com/weather",
  status: { enabled: true, revoked: false },
  ...overrides,
})

const document = (overrides: Record<string, unknown> = {}) => ({
  schemaVersion: 1,
  catalogVersion: "2026.11.25",
  generatedAt: "2026-11-25T00:00:00Z",
  extensions: [entry()],
  ...overrides,
})

const empty = { schemaVersion: 1, catalogVersion: "2026.11.25", generatedAt: "2026-11-25T00:00:00Z", extensions: [] }

type Call = { readonly url: string; readonly etag?: string }

/** A deterministic fetcher: no network, no clock, no repository clone. */
const respond = (body: unknown, init: { status?: number; etag?: string } = {}) => {
  const calls: Call[] = []
  const fetch = async (input: Call) => {
    calls.push(input)
    return {
      status: init.status ?? 200,
      text: typeof body === "string" ? body : JSON.stringify(body),
      ...(init.etag ? { etag: init.etag } : {}),
    }
  }
  return { fetch, calls }
}

const directory = () => mkdtemp(path.join(tmpdir(), "openbots-catalog-"))

const refresh = (catalog: ReturnType<typeof createCatalog>, input?: { version?: string; platform?: string }) =>
  Effect.runPromise(catalog.refresh(input))

describe("catalog source", () => {
  test("uses the official marketplace catalog by default", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({ directory: dir, fetch: respond(empty).fetch })
      const view = await Effect.runPromise(catalog.read())
      expect(view.source).toEqual({ ...official, official: true })
      expect(view.state.present).toBe(false)
      expect(view.state.validation).toBe("absent")
      expect(view.trust).toBe("schema-only")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("refuses a source that is not HTTPS", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({
        directory: dir,
        source: { id: "local", name: "Local", url: "http://example.com/catalog.json" },
        fetch: respond(document()).fetch,
      })
      const view = await refresh(catalog)
      expect(view.state.error?.code).toBe("INVALID_SOURCE")
      expect(view.state.present).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe("catalog validation", () => {
  const invalid: Array<[string, unknown]> = [
    [
      "an unsupported schema version",
      document({ schemaVersion: 2 }),
    ],
    ["invalid JSON", "{ not json"],
    [
      "an undeclared property",
      { ...document(), extra: true },
    ],
    ["a short commit", document({ extensions: [entry({ repository: { ...entry().repository, commit: "abc123" } })] })],
    [
      "a branch name instead of a tag",
      document({ extensions: [entry({ repository: { ...entry().repository, tag: "main" } })] }),
    ],
    [
      "an insecure repository URL",
      document({ extensions: [entry({ repository: { ...entry().repository, url: "http://github.com/a/b" } })] }),
    ],
    [
      "a manifest path that escapes the repository",
      document({ extensions: [entry({ repository: { ...entry().repository, manifestPath: "../secret.json" } })] }),
    ],
    [
      "an absolute manifest path",
      document({ extensions: [entry({ repository: { ...entry().repository, manifestPath: "/etc/passwd" } })] }),
    ],
    [
      "a digest that is not sha256",
      document({ extensions: [entry({ repository: { ...entry().repository, digest: "md5:abc" } })] }),
    ],
    ["a missing required field", document({ extensions: [{ ...entry(), description: undefined }] })],
  ]

  for (const [name, body] of invalid) {
    test(`rejects ${name}`, async () => {
      const dir = await directory()
      try {
        const catalog = createCatalog({ directory: dir, fetch: respond(body).fetch })
        const view = await refresh(catalog)
        expect(view.state.present).toBe(false)
        expect(view.state.error?.code).toBe("INVALID_CATALOG")
      } finally {
        await rm(dir, { recursive: true, force: true })
      }
    })
  }

  test("rejects a catalog that lists one identity twice", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({ directory: dir, fetch: respond(document({ extensions: [entry(), entry()] })).fetch })
      const view = await refresh(catalog)
      expect(view.state.error?.code).toBe("DUPLICATE_IDENTITY")
      expect(view.state.present).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("accepts an empty catalog", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({ directory: dir, fetch: respond(empty).fetch })
      const view = await refresh(catalog)
      expect(view.state.present).toBe(true)
      expect(view.state.validation).toBe("valid")
      expect(view.catalogVersion).toBe("2026.11.25")
      expect(view.entries).toEqual([])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe("catalog compatibility", () => {
  test("reports a compatible entry for a matching version and platform", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({ directory: dir, fetch: respond(document()).fetch })
      const view = await refresh(catalog, { version: "2.1.0", platform: "linux" })
      expect(view.entries[0]?.compatibility).toBe("compatible")
      expect(view.entries[0]?.reasons).toEqual([])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("reports an incompatible OpenBots version", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({ directory: dir, fetch: respond(document()).fetch })
      const view = await refresh(catalog, { version: "1.9.0", platform: "linux" })
      expect(view.entries[0]?.compatibility).toBe("incompatible-version")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("reports an unsupported platform before it looks at the version", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({
        directory: dir,
        fetch: respond(document({ extensions: [entry({ compatibility: { openbots: "^2.0.0", platforms: ["win32"] } })] })).fetch,
      })
      const view = await refresh(catalog, { version: "2.1.0", platform: "darwin" })
      expect(view.entries[0]?.compatibility).toBe("unsupported-platform")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("keeps a revoked entry listed, marked as revoked, with its reason", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({
        directory: dir,
        fetch: respond(document({ extensions: [entry({ status: { enabled: true, revoked: true, revokedReason: "Malware" } })] })).fetch,
      })
      const view = await refresh(catalog, { version: "2.1.0", platform: "linux" })
      expect(view.entries).toHaveLength(1)
      expect(view.entries[0]?.compatibility).toBe("revoked")
      expect(view.entries[0]?.reasons).toEqual(["Malware"])
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("never claims compatibility when the version is unknown", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({ directory: dir, fetch: respond(document()).fetch })
      const view = await refresh(catalog, { platform: "linux" })
      expect(view.entries[0]?.compatibility).toBe("unknown")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("evaluates the semver subset the catalog publishes", () => {
    expect(satisfies("2.1.0", "^2.0.0")).toBe(true)
    expect(satisfies("3.0.0", "^2.0.0")).toBe(false)
    expect(satisfies("0.3.0", "^0.2.3")).toBe(false)
    expect(satisfies("1.2.9", "~1.2.3")).toBe(true)
    expect(satisfies("1.3.0", "~1.2.3")).toBe(false)
    expect(satisfies("2.5.0", ">=2.0.0 <3.0.0")).toBe(true)
    expect(satisfies("3.5.0", ">=2.0.0 <3.0.0")).toBe(false)
    expect(satisfies("2.5.0", "1.x || 2.x")).toBe(true)
    expect(satisfies("2.5.0", "*")).toBe(true)
    // An unreadable range is reported as unknown rather than compatible.
    expect(satisfies("2.5.0", "banana")).toBeUndefined()
  })
})

describe("catalog transport", () => {
  test("reports an unreachable source and keeps no snapshot", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({
        directory: dir,
        fetch: async () => {
          throw new Error("network down")
        },
      })
      const view = await refresh(catalog)
      expect(view.state.error?.code).toBe("UNAVAILABLE")
      expect(view.state.present).toBe(false)
      expect(view.state.validation).toBe("absent")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("reports a timeout as its own code", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({
        directory: dir,
        fetch: async () => {
          throw Object.assign(new Error("timed out"), { name: "TimeoutError" })
        },
      })
      const view = await refresh(catalog)
      expect(view.state.error?.code).toBe("TIMEOUT")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("refuses a response larger than the limit", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({
        directory: dir,
        maxBytes: 64,
        fetch: respond(document({ extensions: [entry({ tags: ["weather", "forecast", "outdoor"] })] })).fetch,
      })
      const view = await refresh(catalog)
      expect(view.state.error?.code).toBe("RESPONSE_TOO_LARGE")
      expect(view.state.present).toBe(false)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("reports an HTTP failure status", async () => {
    const dir = await directory()
    try {
      const catalog = createCatalog({ directory: dir, fetch: respond("unavailable", { status: 503 }).fetch })
      const view = await refresh(catalog)
      expect(view.state.error?.code).toBe("UNAVAILABLE")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("sends the stored ETag and accepts 304 without rewriting the catalog", async () => {
    const dir = await directory()
    try {
      const calls: Call[] = []
      let status = 200
      const catalog = createCatalog({
        directory: dir,
        now: () => 1_000,
        fetch: async (input) => {
          calls.push(input)
          return status === 304 ? { status: 304, etag: "v1" } : { status: 200, text: JSON.stringify(document()), etag: "v1" }
        },
      })
      const first = await refresh(catalog)
      expect(first.catalogVersion).toBe("2026.11.25")
      status = 304
      const second = await refresh(catalog)
      expect(calls[1]?.etag).toBe("v1")
      expect(second.state.error).toBeUndefined()
      expect(second.entries).toHaveLength(1)
      expect(second.state.lastSuccessfulRefresh).toBe(1_000)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("deduplicates concurrent refreshes into one request", async () => {
    const dir = await directory()
    try {
      let calls = 0
      let release: (() => void) | undefined
      const gate = new Promise<void>((resolve) => {
        release = resolve
      })
      const catalog = createCatalog({
        directory: dir,
        fetch: async () => {
          calls++
          await gate
          return { status: 200, text: JSON.stringify(document()) }
        },
      })
      const first = refresh(catalog)
      await Promise.resolve()
      const second = refresh(catalog)
      release?.()
      const [left, right] = await Promise.all([first, second])
      expect(calls).toBe(1)
      expect(left.catalogVersion).toBe(right.catalogVersion)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})

describe("catalog snapshot", () => {
  test("serves the stored catalog after a restart without fetching", async () => {
    const dir = await directory()
    try {
      await refresh(createCatalog({ directory: dir, fetch: respond(document()).fetch }))
      const restarted = createCatalog({
        directory: dir,
        fetch: async () => {
          throw new Error("offline")
        },
      })
      const view = await Effect.runPromise(restarted.read({ version: "2.1.0", platform: "linux" }))
      expect(view.state.present).toBe(true)
      expect(view.state.validation).toBe("valid")
      expect(view.state.offline).toBe(false)
      expect(view.entries[0]?.entry.id).toBe("dev.openbots.weather")
      expect(view.state.contentDigest).toStartWith("sha256:")
      const stored = JSON.parse(await readFile(path.join(dir, "catalog.json"), "utf8"))
      expect(stored.document.catalogVersion).toBe("2026.11.25")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("ignores a corrupted snapshot and recovers on the next refresh", async () => {
    const dir = await directory()
    try {
      await writeFile(path.join(dir, "catalog.json"), "{ truncated")
      const catalog = createCatalog({ directory: dir, fetch: respond(document()).fetch })
      const before = await Effect.runPromise(catalog.read())
      expect(before.state.present).toBe(false)
      expect(before.state.validation).toBe("invalid")
      const after = await refresh(catalog)
      expect(after.state.present).toBe(true)
      expect(after.state.validation).toBe("valid")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("ignores a snapshot that belongs to another source", async () => {
    const dir = await directory()
    try {
      await refresh(createCatalog({ directory: dir, fetch: respond(document()).fetch }))
      const other = createCatalog({
        directory: dir,
        source: { id: "other", name: "Other", url: "https://example.com/catalog.json" },
        fetch: respond(empty).fetch,
      })
      const view = await Effect.runPromise(other.read())
      expect(view.state.present).toBe(false)
      expect(view.state.validation).toBe("invalid")
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("keeps the previous valid snapshot when a refresh fails", async () => {
    const dir = await directory()
    try {
      await refresh(createCatalog({ directory: dir, now: () => 1_000, fetch: respond(document()).fetch }))
      const failing = createCatalog({
        directory: dir,
        now: () => 99_999,
        fetch: async () => {
          throw new Error("network down")
        },
      })
      const failed = await refresh(failing)
      expect(failed.state.error?.code).toBe("UNAVAILABLE")
      expect(failed.state.offline).toBe(true)
      expect(failed.entries).toHaveLength(1)
      expect(failed.state.lastSuccessfulRefresh).toBe(1_000)
      expect(failed.state.lastAttempt).toBe(99_999)

      const stored = await Effect.runPromise(failing.read())
      expect(stored.state.present).toBe(true)
      expect(stored.entries).toHaveLength(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("never replaces a valid snapshot with an invalid document", async () => {
    const dir = await directory()
    try {
      await refresh(createCatalog({ directory: dir, fetch: respond(document()).fetch }))
      const broken = createCatalog({ directory: dir, fetch: respond(document({ schemaVersion: 2 })).fetch })
      const failed = await refresh(broken)
      expect(failed.state.error?.code).toBe("INVALID_CATALOG")
      const stored = JSON.parse(await readFile(path.join(dir, "catalog.json"), "utf8"))
      expect(stored.document.schemaVersion).toBe(1)
      expect(stored.document.extensions).toHaveLength(1)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })

  test("reports a snapshot older than the refresh interval as stale", async () => {
    const dir = await directory()
    try {
      await refresh(createCatalog({ directory: dir, now: () => 0, fetch: respond(document()).fetch }))
      const later = createCatalog({
        directory: dir,
        now: () => 48 * 60 * 60 * 1_000,
        fetch: respond(document()).fetch,
      })
      const view = await Effect.runPromise(later.read())
      expect(view.state.stale).toBe(true)
    } finally {
      await rm(dir, { recursive: true, force: true })
    }
  })
})
