import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"
import { ScriptStore } from "@openbots/core/script/store"

const temp = () => fs.mkdtemp(path.join(os.tmpdir(), "openbots-script-store-"))

const write = (input: { data: string; projectID?: string; executionID?: string; source?: string; retainUntil?: string }) =>
  ScriptStore.write({
    data: input.data,
    projectID: input.projectID ?? "project",
    executionID: input.executionID ?? "sc_test0000000000001",
    language: "python",
    purpose: "store test",
    args: [],
    source: input.source ?? "print('store')",
    ...(input.retainUntil === undefined ? {} : { retainUntil: input.retainUntil }),
  })

describe("script store", () => {
  test("writes an atomic, project-scoped file with an integrity hash", async () => {
    const data = await temp()
    try {
      const staged = await write({ data })

      expect(staged.file).toContain(path.join("script", "project"))
      expect(await fs.readFile(staged.file, "utf8")).toBe("print('store')")
      expect(staged.hash).toBe(ScriptStore.hash("print('store')"))
      const meta = JSON.parse(await fs.readFile(path.join(staged.directory, ScriptStore.META), "utf8"))
      expect(meta.hash).toBe(staged.hash)
      expect(meta.retainUntil).toBeUndefined()
      // The execution directory is created once; a second write cannot replace the staged bytes.
      await expect(write({ data })).rejects.toThrow()
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  })

  test("refuses a source larger than the limit", async () => {
    const data = await temp()
    try {
      await expect(write({ data, source: "x".repeat(ScriptStore.MAX_SOURCE_BYTES + 1) })).rejects.toThrow(
        /limit/,
      )
      await expect(write({ data, projectID: "../escape" })).rejects.toThrow(/identifier/)
      await expect(write({ data, executionID: "../escape" })).rejects.toThrow(/identifier/)
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  })

  test("refuses a project store that a junction redirects outside the data directory", async () => {
    if (process.platform !== "win32" && process.platform !== "linux" && process.platform !== "darwin") return
    const data = await temp()
    const outside = await temp()
    try {
      const root = path.join(data, ScriptStore.DIRECTORY, "project")
      await fs.mkdir(path.dirname(root), { recursive: true })
      if (process.platform === "win32") {
        const result = Bun.spawnSync(["cmd", "/c", "mklink", "/J", root, outside])
        // A host that refuses junctions cannot exercise this path; do not fail the suite for it.
        if (result.exitCode !== 0) return
      } else {
        await fs.symlink(outside, root, "dir")
      }

      await expect(write({ data })).rejects.toThrow(/outside/i)
      expect(await fs.readdir(outside)).toEqual([])
    } finally {
      await fs.rm(data, { recursive: true, force: true }).catch(() => {})
      await fs.rm(outside, { recursive: true, force: true }).catch(() => {})
    }
  })

  test("removes only execution directories that belong to the project store", async () => {
    const data = await temp()
    const outside = await temp()
    try {
      const staged = await write({ data })
      const victim = path.join(outside, "keep.txt")
      await fs.writeFile(victim, "unrelated")

      await ScriptStore.remove(data, "project", outside)
      await ScriptStore.remove(data, "project", path.dirname(staged.directory))
      expect(await fs.readFile(victim, "utf8")).toBe("unrelated")

      await ScriptStore.remove(data, "project", staged.directory)
      expect(await fs.stat(staged.directory).catch(() => undefined)).toBeUndefined()
    } finally {
      await fs.rm(data, { recursive: true, force: true })
      await fs.rm(outside, { recursive: true, force: true })
    }
  })

  test("sweeps expired retained executions and keeps unexpired ones", async () => {
    const data = await temp()
    try {
      const expired = await write({
        data,
        executionID: "sc_expired000000001",
        retainUntil: new Date(Date.now() - 1_000).toISOString(),
      })
      const live = await write({
        data,
        executionID: "sc_live000000000001",
        retainUntil: new Date(Date.now() + 60_000).toISOString(),
      })
      await ScriptStore.sweep(data, "project")

      expect(await fs.stat(expired.directory).catch(() => undefined)).toBeUndefined()
      expect(await fs.readFile(live.file, "utf8")).toBe("print('store')")
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  })
})
