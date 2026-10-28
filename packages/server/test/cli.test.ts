import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

const statuses = new Set([
  "not_installed",
  "not_authenticated",
  "connecting",
  "connected",
  "expired",
  "error",
  "unsupported_version",
  "unverified",
])

it.live("serves CLI detection and unverified catalogs without credentials", () =>
  Effect.gen(function* () {
    const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-cli-endpoint-")))
    const server = yield* startServer(tmp.path)

    const list = yield* Effect.promise(() => fetch(new URL("/api/cli", server.base), { headers: server.headers }))
    expect(list.status).toBe(200)
    const body: unknown = yield* Effect.promise(() => list.json())
    const data = isRecord(body) && Array.isArray(body["data"]) ? body["data"] : undefined
    expect(data).toBeDefined()
    expect(data?.map((item) => (isRecord(item) ? item["id"] : undefined))).toEqual([
      "codex",
      "claude",
      "gemini",
      "copilot",
    ])
    for (const item of data ?? []) {
      if (!isRecord(item)) throw new Error("Expected CLI info objects")
      expect(statuses.has(String(item["status"]))).toBeTrue()
      expect(typeof item["installed"]).toBe("boolean")
      expect(isRecord(item["auth"])).toBeTrue()
      expect(isRecord(item["login"])).toBeTrue()
    }
    // Detection reports status, never credential material.
    const keys = collectKeys(body)
    expect(keys.has("key")).toBeFalse()
    expect(keys.has("accessToken")).toBeFalse()
    expect(keys.has("refresh")).toBeFalse()

    const catalog = yield* Effect.promise(() =>
      fetch(new URL("/api/cli/claude/models", server.base), { headers: server.headers }),
    )
    expect(catalog.status).toBe(200)
    const catalogBody: unknown = yield* Effect.promise(() => catalog.json())
    const discovered =
      isRecord(catalogBody) && isRecord(catalogBody["data"]) ? catalogBody["data"]["models"] : undefined
    expect(Array.isArray(discovered)).toBeTrue()
    const models = Array.isArray(discovered) ? discovered : []
    expect(models.length).toBeGreaterThan(0)
    for (const model of models) {
      if (!isRecord(model)) throw new Error("Expected model objects")
      expect(model["availability"]).toBe("unverified")
      expect(model["source"]).toBe("catalog")
      expect(model["connection"]).toBe("cli")
    }

    // Gemini documents no non-interactive login, so the server must reject starting one.
    const login = yield* Effect.promise(() =>
      fetch(new URL("/api/cli/gemini/login", server.base), { method: "POST", headers: server.headers }),
    )
    expect(login.status).toBe(400)

    const unknown = yield* Effect.promise(() =>
      fetch(new URL("/api/cli/not-a-cli/models", server.base), { headers: server.headers }),
    )
    expect(unknown.status).toBe(400)
  }),
)

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function collectKeys(value: unknown, keys = new Set<string>()): Set<string> {
  if (Array.isArray(value)) {
    for (const item of value) collectKeys(item, keys)
    return keys
  }
  if (!isRecord(value)) return keys
  for (const [key, child] of Object.entries(value)) {
    keys.add(key)
    collectKeys(child, keys)
  }
  return keys
}
