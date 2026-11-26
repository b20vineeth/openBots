import fs from "node:fs/promises"
import path from "node:path"
import { expect } from "bun:test"
import { Effect } from "effect"
import { tmpdir } from "../../core/test/fixture/tmpdir"
import { it } from "../../core/test/lib/effect"
import { startServer } from "./fixture/server"

type PluginRow = {
  id?: string
  source: { type: string; path?: string; target?: string }
  state: { status: string; error?: string }
  management?: { enable: boolean; disable: boolean; configure: boolean; uninstall: boolean; update: boolean }
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

it.live(
  "previews, installs, configures, disables, enables, and uninstalls a local plugin through the API",
  () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireDisposable(Effect.promise(() => tmpdir("openbots-plugin-management-")))
      const global = path.join(tmp.path, "global")
      const project = path.join(tmp.path, "project")
      const plugin = path.join(tmp.path, "fixture-plugin")
      yield* Effect.promise(() =>
        Promise.all([
          fs.mkdir(global, { recursive: true }),
          fs.mkdir(project, { recursive: true }),
          fs.mkdir(plugin, { recursive: true }),
        ]),
      )
      yield* Effect.promise(() =>
        Promise.all([
          fs.writeFile(
            path.join(plugin, "package.json"),
            JSON.stringify({
              name: "fixture-plugin",
              version: "1.0.0",
              type: "module",
              main: "./index.js",
              exports: { ".": "./index.js", "./server": "./index.js" },
            }),
          ),
          fs.writeFile(
            path.join(plugin, "index.js"),
            'export default { id: "fixture-plugin", setup() {} }\n',
          ),
        ]),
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

      /** Answers an approval the way the protected surface does, with a signed proof. */
      const decide = (id: string, fingerprint: string, decision: "approve" | "deny" = "approve") =>
        call("POST", `/api/extension/approval/${id}/decide`, {
          decision,
          proof: server.proof({ approvalID: id, decision, fingerprint }),
        })

      const preview = yield* call("POST", "/api/plugin/preview", {
        source: { type: "local", path: plugin },
      })
      expect(preview.status).toBe(200)
      expect(preview.body).toMatchObject({
        data: {
          name: "fixture-plugin",
          version: "1.0.0",
          target: plugin,
          permissions: ["server"],
          source: { type: "local", path: path.join(plugin, "index.js") },
        },
      })

      const invalid = yield* call("POST", "/api/plugin/preview", {
        source: { type: "local", path: "relative/plugin" },
      })
      expect(invalid.status).toBe(400)

      // A client-supplied approval flag is no longer accepted; the server issues and records the approval.
      const unapproved = yield* call("POST", "/api/plugin/install", {
        source: { type: "local", path: plugin },
        options: { greeting: "hello" },
        approve: true,
      })
      expect(unapproved.status).toBe(400)

      const requested = yield* call("POST", "/api/plugin/approval", {
        action: "install",
        source: { type: "local", path: plugin },
        options: { greeting: "hello" },
      })
      expect(requested.status).toBe(200)
      const approvalData = (requested.body as { data: { id: string; fingerprint: string } }).data
      const approval = approvalData.id

      const decided = yield* decide(approval, approvalData.fingerprint)
      expect(decided.status).toBe(200)

      const installed = yield* call("POST", "/api/plugin/install", {
        source: { type: "local", path: plugin },
        options: { greeting: "hello" },
        approval,
      })
      expect(installed.status).toBe(204)

      // The approval is single use: replaying the same record cannot install anything again.
      const replayed = yield* call("POST", "/api/plugin/install", {
        source: { type: "local", path: plugin },
        options: { greeting: "hello" },
        approval,
      })
      expect(replayed.status).toBe(403)

      let active: PluginRow | undefined
      for (let attempt = 0; attempt < 100; attempt++) {
        const response = yield* call("GET", "/api/plugin")
        active = (response.body as { data: PluginRow[] }).data.find((item) => item.id === "fixture-plugin")
        if (active?.state.status === "active") break
        yield* Effect.promise(() => sleep(100))
      }
      expect(active).toMatchObject({
        source: { type: "local", path: path.join(plugin, "index.js") },
        state: { status: "active" },
        management: { enable: true, disable: true, configure: true, uninstall: true, update: false },
      })

      const configPath = path.join(global, "openbots.jsonc")
      const readConfig = () => Effect.promise(() => fs.readFile(configPath, "utf8"))
      expect(JSON.parse(yield* readConfig())).toMatchObject({
        plugins: [{ package: plugin, options: { greeting: "hello" } }],
      })

      const configured = yield* call("POST", "/api/plugin/configure", {
        target: plugin,
        options: { greeting: "updated" },
      })
      expect(configured.status).toBe(204)
      expect(JSON.parse(yield* readConfig())).toMatchObject({
        plugins: [{ package: plugin, options: { greeting: "updated" } }],
      })

      const secret = yield* call("POST", "/api/plugin/configure", {
        target: plugin,
        options: { apiKey: "plaintext-secret" },
      })
      expect(secret.status).toBe(400)
      expect(JSON.stringify(secret.body)).toContain("OB-ENV")
      expect((yield* readConfig()).toString()).not.toContain("plaintext-secret")

      const disabled = yield* call("POST", "/api/plugin/enabled", { target: plugin, enabled: false })
      expect(disabled.status).toBe(204)
      expect((JSON.parse(yield* readConfig()) as { plugins: unknown[] }).plugins).toContain(`-${plugin}`)

      let disabledRow: PluginRow | undefined
      for (let attempt = 0; attempt < 100; attempt++) {
        const response = yield* call("GET", "/api/plugin")
        disabledRow = (response.body as { data: PluginRow[] }).data.find(
          (item) => item.source.type === "local" && item.source.path === plugin,
        )
        if (disabledRow?.state.status === "disabled") break
        yield* Effect.promise(() => sleep(100))
      }
      expect(disabledRow).toMatchObject({ state: { status: "disabled" } })

      // Enabling starts the plugin's code again, so it needs its own approval.
      const unapprovedEnable = yield* call("POST", "/api/plugin/enabled", { target: plugin, enabled: true })
      expect(unapprovedEnable.status).toBe(403)
      const enableRequest = yield* call("POST", "/api/plugin/approval", { action: "enable", target: plugin })
      expect(enableRequest.status).toBe(200)
      const enableData = (enableRequest.body as { data: { id: string; fingerprint: string } }).data
      const enableApproval = enableData.id
      yield* decide(enableApproval, enableData.fingerprint)
      const enabled = yield* call("POST", "/api/plugin/enabled", {
        target: plugin,
        enabled: true,
        approval: enableApproval,
      })
      expect(enabled.status).toBe(204)
      for (let attempt = 0; attempt < 100; attempt++) {
        const response = yield* call("GET", "/api/plugin")
        const row = (response.body as { data: PluginRow[] }).data.find((item) => item.id === "fixture-plugin")
        if (row?.state.status === "active") break
        yield* Effect.promise(() => sleep(100))
      }
      const reenabled = yield* call("GET", "/api/plugin")
      expect(
        (reenabled.body as { data: PluginRow[] }).data.find((item) => item.id === "fixture-plugin")?.state,
      ).toEqual({ status: "active" })

      // Uninstalling is destructive: it needs its own approval bound to this target.
      const unapprovedRemoval = yield* call("POST", "/api/plugin/remove", { target: plugin, approval: "" })
      expect(unapprovedRemoval.status).toBe(403)
      const removeRequest = yield* call("POST", "/api/plugin/approval", { action: "uninstall", target: plugin })
      expect(removeRequest.status).toBe(200)
      const removeData = (removeRequest.body as { data: { id: string; fingerprint: string } }).data
      const removeApproval = removeData.id
      yield* decide(removeApproval, removeData.fingerprint)
      // A built-in or SDK plugin is protected; the fixture's own target remains removable.
      const removed = yield* call("POST", "/api/plugin/remove", { target: plugin, approval: removeApproval })
      expect(removed.status).toBe(204)
      expect(JSON.parse(yield* readConfig()).plugins ?? []).toEqual([])
    }),
  60_000,
)
