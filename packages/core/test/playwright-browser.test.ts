import { afterEach, describe, expect, test } from "bun:test"
import { Effect } from "effect"
import { mkdtemp, rm } from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { playwrightDriver } from "../src/playwright/driver.js"
import { create } from "../src/playwright/manager.js"

const APP = path.resolve(import.meta.dir, "../../app")
const temporary: string[] = []

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const scope = { projectID: "project-browser", sessionID: "session-browser" }

const act = (manager: ReturnType<typeof create>, sessionID: string, input: Parameters<ReturnType<typeof create>["act"]>[2]) =>
  Effect.runPromise(manager.act(sessionID, scope, input))

describe("real browser driver", () => {
  test(
    "drives typing, upload, tabs, download and evidence in Chromium",
    async () => {
      const project = await mkdtemp(path.join(APP, ".tmp-ob09-browser-"))
      const artifacts = await mkdtemp(path.join(os.tmpdir(), "ob09-actions-"))
      temporary.push(project, artifacts)
      const upload = path.join(project, "upload.txt")
      await Bun.write(upload, "upload payload")
      const server = Bun.serve({
        port: 0,
        fetch(request) {
          const url = new URL(request.url)
          if (url.pathname === "/download")
            return new Response("download payload", {
              headers: { "content-disposition": 'attachment; filename="download.txt"' },
            })
          return new Response(
            [
              "<label>Name <input name=\"name\"></label>",
              "<label>File <input type=\"file\" name=\"file\"></label>",
              '<a href="/download" download>Download</a>',
              "<h1>Browser Test</h1>",
            ].join(""),
            { headers: { "content-type": "text/html" } },
          )
        },
      })
      const manager = create({ driver: playwrightDriver })
      try {
        const session = await Effect.runPromise(
          manager.create({
            ...scope,
            root: APP,
            artifactsDir: artifacts,
            url: `http://127.0.0.1:${server.port}/`,
          }),
        )

        const typed = await act(manager, session.id, {
          action: "type",
          locator: { by: "label", value: "Name" },
          value: "Ada",
        })
        expect(typed.status).toBe("ok")
        expect(typed.executionID).toBeTruthy()
        expect(typed.durationMs).toBeGreaterThanOrEqual(0)

        await act(manager, session.id, {
          action: "upload",
          locator: { by: "label", value: "File" },
          paths: [upload],
        })
        const inspected = await act(manager, session.id, { action: "inspect" })
        expect(inspected.output).toContain("Browser Test")

        const opened = await act(manager, session.id, {
          action: "new_tab",
          url: `http://127.0.0.1:${server.port}/`,
        })
        expect(opened.tabs).toHaveLength(2)
        expect((await act(manager, session.id, { action: "tabs" })).tabs).toHaveLength(2)
        const selected = await act(manager, session.id, { action: "select_tab", tab: 0 })
        expect(selected.tabs?.find((tab) => tab.active)?.index).toBe(0)
        const closed = await act(manager, session.id, { action: "close_tab", tab: 1 })
        expect(closed.tabs).toHaveLength(1)

        const downloaded = await act(manager, session.id, {
          action: "download",
          locator: { by: "role", value: "link", name: "Download" },
          path: "download.txt",
        })
        expect(downloaded.evidence[0]?.kind).toBe("attachment")
        expect(await Bun.file(path.join(artifacts, "download.txt")).text()).toBe("download payload")

        const screenshot = await act(manager, session.id, { action: "screenshot" })
        expect(screenshot.evidence[0]?.kind).toBe("screenshot")
        expect(await Bun.file(screenshot.evidence[0]!.path).exists()).toBe(true)

        const records = (await Bun.file(path.join(artifacts, "actions.ndjson")).text())
          .trim()
          .split("\n")
          .map((line) => JSON.parse(line) as { tool: string; projectID: string; sessionID: string; status: string })
        expect(records.length).toBe(9)
        expect(records.every((record) => record.projectID === scope.projectID)).toBe(true)
        expect(records.every((record) => record.sessionID === session.id)).toBe(true)
        expect(records.map((record) => record.tool)).toContain("playwright.download")
        expect(records.every((record) => record.status === "ok")).toBe(true)
        expect(await Bun.file(path.join(artifacts, "actions.ndjson")).text()).not.toContain("Ada")
      } finally {
        await Effect.runPromise(manager.closeAll())
        server.stop(true)
      }
    },
    120_000,
  )
})
