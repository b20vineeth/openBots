import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Agent } from "@openbots/schema/agent"
import { Effect, Schema } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

const decodeManaged = Schema.decodeUnknownSync(Agent.Managed)
const decodeManagedList = Schema.decodeUnknownSync(Schema.Array(Agent.Managed))
const decodeRegistry = Schema.decodeUnknownSync(
  Schema.Struct({ location: Schema.Unknown, data: Schema.Array(Agent.Info) }),
)

it.live(
  "registers a configuration-document agent when the server boots",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-agent-boot-")))
      const global = path.join(tmp.path, "global")
      const project = path.join(tmp.path, "project")
      yield* Effect.promise(() =>
        Promise.all([fs.mkdir(global, { recursive: true }), fs.mkdir(project, { recursive: true })]),
      )
      yield* Effect.promise(() =>
        fs.writeFile(
          path.join(global, "opencode.jsonc"),
          JSON.stringify({ agents: { "boot-agent": { mode: "primary", description: "From config" } } }),
        ),
      )
      const server = yield* startServer(global)
      const registered = yield* Effect.gen(function* () {
        for (let attempt = 0; attempt < 50; attempt++) {
          const url = new URL(`/api/agent?location[directory]=${encodeURIComponent(project)}`, server.base)
          const response = yield* Effect.promise(() => fetch(url, { headers: server.headers }))
          const registry = decodeRegistry(yield* Effect.promise(() => response.json()))
          if (registry.data.some((item) => String(item.id) === "boot-agent")) return true
          yield* Effect.sleep("100 millis")
        }
        return false
      })
      expect(registered).toBe(true)
    }),
  30_000,
)

it.live(
  "reports an empty execution history for a stored agent and rejects an unknown one",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-agent-history-")))
      const global = path.join(tmp.path, "global")
      const project = path.join(tmp.path, "project")
      yield* Effect.promise(() =>
        Promise.all([fs.mkdir(global, { recursive: true }), fs.mkdir(project, { recursive: true })]),
      )
      const server = yield* startServer(global)
      const where = `location[directory]=${encodeURIComponent(project)}`
      const call = (method: string, pathname: string, body?: unknown) =>
        Effect.promise(async () => {
          const response = await fetch(new URL(`${pathname}?${where}`, server.base), {
            method,
            headers: {
              ...server.headers,
              ...(body === undefined ? {} : { "content-type": "application/json" }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
          })
          const text = await response.text()
          return { status: response.status, body: text ? (JSON.parse(text) as unknown) : undefined }
        })

      expect(
        (yield* call("POST", "/api/agent", { id: "history-agent", scope: "global", mode: "primary" })).status,
      ).toBe(200)
      const history = yield* call("GET", "/api/agent/history-agent/history")
      expect(history.status).toBe(200)
      expect(history.body).toEqual({ data: [] })

      const unknown = yield* call("GET", "/api/agent/missing-agent/history")
      expect(unknown.status).toBe(404)
      expect(unknown.body).toMatchObject({ _tag: "AgentNotFoundError", agentID: "missing-agent" })
    }),
  30_000,
)

it.live(
  "creates, updates, protects, and deletes agents through the API and configuration document",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("opencode-agent-api-")))
      const global = path.join(tmp.path, "global")
      const project = path.join(tmp.path, "project")
      yield* Effect.promise(() =>
        Promise.all([fs.mkdir(global, { recursive: true }), fs.mkdir(project, { recursive: true })]),
      )
      const server = yield* startServer(global)
      const where = `location[directory]=${encodeURIComponent(project)}`

      const call = (method: string, pathname: string, body?: unknown) =>
        Effect.promise(async () => {
          const [route, search] = pathname.split("?")
          const url = new URL(route, server.base)
          url.search = new URLSearchParams(where).toString()
          for (const [key, value] of new URLSearchParams(search ?? "")) url.searchParams.set(key, value)
          const response = await fetch(url, {
            method,
            headers: {
              ...server.headers,
              ...(body === undefined ? {} : { "content-type": "application/json" }),
            },
            body: body === undefined ? undefined : JSON.stringify(body),
          })
          const text = await response.text()
          return { status: response.status, body: text ? (JSON.parse(text) as unknown) : undefined }
        })

      const created = yield* call("POST", "/api/agent", {
        id: "release-reviewer",
        scope: "global",
        mode: "primary",
        description: "Reviews release notes.",
        steps: 8,
      })
      expect(created.status).toBe(200)
      const agent = decodeManaged(created.body)
      expect(String(agent.id)).toBe("release-reviewer")
      expect(agent.editable).toBe(true)
      expect(agent.origin).toMatchObject({ kind: "config", scope: "global" })
      expect(agent.revision).toBeDefined()

      const listed = decodeManagedList((yield* call("GET", "/api/agent/managed")).body)
      expect(listed.some((row) => String(row.id) === "release-reviewer")).toBe(true)
      const builtinRow = listed.find((row) => String(row.id) === "build")
      expect(builtinRow).toMatchObject({ editable: true, deletable: false, protected: true, overridden: false })

      const updated = yield* call("PATCH", "/api/agent/release-reviewer", {
        mode: "subagent",
        description: "Updated description.",
        routing: { mode: "preferred", preferred: { providerID: "fixture", id: "fixture-1" } },
        revision: agent.revision,
      })
      expect(updated.status).toBe(200)
      const next = decodeManaged(updated.body)
      expect(next.mode).toBe("subagent")
      expect(next.description).toBe("Updated description.")
      expect(next.routing).toMatchObject({ mode: "preferred", preferred: { providerID: "fixture", id: "fixture-1" } })

      // The routing policy reached the registry the next session resolves models through.
      const registered = decodeRegistry((yield* call("GET", "/api/agent")).body).data.find(
        (item) => String(item.id) === "release-reviewer",
      )
      expect(registered?.routing).toMatchObject({
        mode: "preferred",
        preferred: { providerID: "fixture", id: "fixture-1" },
      })

      // The revision came from the row before the edit, so it is now stale.
      const stale = yield* call("PATCH", "/api/agent/release-reviewer", {
        mode: "primary",
        revision: agent.revision,
      })
      expect(stale.status).toBe(409)

      const copied = yield* call("POST", "/api/agent/release-reviewer/duplicate", {
        id: "release-copy",
        scope: "global",
      })
      expect(copied.status).toBe(200)
      expect(String(decodeManaged(copied.body).id)).toBe("release-copy")

      // Built-in definitions accept stored overrides, but their defaults and delete action stay protected.
      const currentBuiltin = decodeManaged((yield* call("GET", "/api/agent/build/managed")).body)
      const overridden = yield* call("PATCH", "/api/agent/build", {
        mode: "subagent",
        description: "Overridden build",
        revision: currentBuiltin.revision,
      })
      expect(overridden.status).toBe(200)
      const custom = decodeManaged(overridden.body)
      expect(custom).toMatchObject({ overridden: true, deletable: false, editable: true })
      expect(custom.description).toBe("Overridden build")

      const restored = yield* call("POST", "/api/agent/build/reset", { revision: custom.revision })
      expect(restored.status).toBe(200)
      const defaults = decodeManaged(restored.body)
      expect(defaults.overridden).toBe(false)
      expect(defaults.mode).toBe("primary")
      expect(defaults.description).toContain("default agent")

      // The runtime-critical build agent cannot be disabled.
      const protectedDisable = yield* call("POST", "/api/agent/build/disable", { revision: defaults.revision })
      expect(protectedDisable.status).toBe(403)

      // Duplicating wrote the same global document, so read the current row before the next edit.
      const beforeDisable = decodeManaged((yield* call("GET", "/api/agent/release-reviewer/managed")).body)
      const disabled = yield* call("POST", "/api/agent/release-reviewer/disable", {
        revision: beforeDisable.revision,
      })
      expect(disabled.status).toBe(200)
      const off = decodeManaged(disabled.body)
      expect(off.enabled).toBe(false)
      expect(off.revision).toBeDefined()

      const registry = decodeRegistry((yield* call("GET", "/api/agent")).body)
      expect(registry.data.some((item) => String(item.id) === "release-reviewer")).toBe(false)

      const enabled = yield* call("POST", "/api/agent/release-reviewer/enable", { revision: off.revision })
      expect(enabled.status).toBe(200)
      expect(decodeManaged(enabled.body).enabled).toBe(true)

      const current = decodeManaged((yield* call("GET", "/api/agent/release-reviewer/managed")).body)
      const removed = yield* call(
        "DELETE",
        `/api/agent/release-reviewer?${where}&revision=${encodeURIComponent(current.revision!)}`,
      )
      expect(removed.status).toBe(204)
      const after = decodeManagedList((yield* call("GET", "/api/agent/managed")).body)
      expect(after.some((row) => String(row.id) === "release-reviewer")).toBe(false)
      // Duplicating kept an independent definition.
      expect(after.some((row) => String(row.id) === "release-copy")).toBe(true)

      // A deleted definition can no longer disclose the sessions that ran under it.
      const deletedHistory = yield* call("GET", "/api/agent/release-reviewer/history")
      expect(deletedHistory.status).toBe(404)
      expect(deletedHistory.body).toMatchObject({ _tag: "AgentNotFoundError", agentID: "release-reviewer" })

      const invalid = yield* call("POST", "/api/agent", { id: "Not Valid", scope: "global", mode: "primary" })
      expect(invalid.status).toBe(400)

      const files = yield* Effect.promise(() => fs.readdir(global))
      const text = yield* Effect.promise(async () =>
        Promise.all(
          files
            .filter((file) => file.startsWith("opencode.json"))
            .map((file) => fs.readFile(path.join(global, file), "utf8")),
        ),
      )
      expect(text.join("\n")).toContain("release-copy")
    }),
  30_000,
)
