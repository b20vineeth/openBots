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

  test("keeps a staging directory whose recorded owner is still running", async () => {
    const data = await temp()
    try {
      const staged = await write({ data })
      // An old directory owned by a live process is another instance's run, not a leftover: the name
      // and the age are both irrelevant once ownership says somebody is still using it.
      const old = new Date(Date.now() - 7 * 24 * 60 * 60 * 1000)
      await fs.utimes(staged.directory, old, old)

      await ScriptStore.sweep(data, "project", { alive: () => true })

      expect(await fs.readFile(staged.file, "utf8")).toBe("print('store')")
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  })

  test("reclaims the staging directory of an execution whose PID was reused", async () => {
    const data = await temp()
    try {
      const staged = await write({ data })
      const meta = JSON.parse(await fs.readFile(path.join(staged.directory, ScriptStore.META), "utf8")) as {
        owner: { hostPid: number; startedAt: number }
      }
      // The PID is alive again, but the process started after this script was staged, so it cannot
      // be the instance that owns the execution. Treating it as the owner would strand the
      // abandoned directory for the whole retention window after a crash.
      await ScriptStore.sweep(data, "project", {
        alive: () => true,
        startedAt: () => meta.owner.startedAt + 60_000,
      })

      expect(await fs.stat(staged.directory).catch(() => undefined)).toBeUndefined()
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  })

  test("keeps the staging directory of a live process that started before it staged", async () => {
    const data = await temp()
    try {
      const staged = await write({ data })
      const meta = JSON.parse(await fs.readFile(path.join(staged.directory, ScriptStore.META), "utf8")) as {
        owner: { hostPid: number; startedAt: number }
      }
      // The process existed before it staged the script, so the PID still names the owner even
      // though time has passed since then.
      await ScriptStore.sweep(data, "project", {
        alive: () => true,
        startedAt: () => meta.owner.startedAt - 60_000,
      })

      expect(await fs.readFile(staged.file, "utf8")).toBe("print('store')")
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  })

  test("keeps an owned execution when the OS start time cannot be read", async () => {
    const data = await temp()
    try {
      const staged = await write({ data })
      await ScriptStore.sweep(data, "project", { alive: () => true, startedAt: () => undefined })

      expect(await fs.readFile(staged.file, "utf8")).toBe("print('store')")
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  })

  test("reclaims a fresh staging directory as soon as its recorded owner is gone", async () => {
    const data = await temp()
    try {
      const staged = await write({ data })
      // Fresh on purpose: a dead owner, not the age of the directory, is what makes it abandoned.
      await ScriptStore.sweep(data, "project", { alive: () => false })

      expect(await fs.stat(staged.directory).catch(() => undefined)).toBeUndefined()
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  })

  test("reclaims a directory that recorded no owner only after the abandoned window", async () => {
    const data = await temp()
    try {
      const staged = await write({ data })
      const meta = JSON.parse(await fs.readFile(path.join(staged.directory, ScriptStore.META), "utf8")) as Record<
        string,
        unknown
      >
      // A directory written before ownership was recorded carries no evidence to verify.
      delete meta.owner
      await fs.writeFile(path.join(staged.directory, ScriptStore.META), JSON.stringify(meta))

      await ScriptStore.sweep(data, "project", { now: Date.now() + ScriptStore.ABANDONED_MS - 1_000 })
      expect(await fs.readFile(staged.file, "utf8")).toBe("print('store')")

      await ScriptStore.sweep(data, "project", { now: Date.now() + ScriptStore.ABANDONED_MS + 1_000 })
      expect(await fs.stat(staged.directory).catch(() => undefined)).toBeUndefined()
    } finally {
      await fs.rm(data, { recursive: true, force: true })
    }
  })

  test("never sweeps an entry that is not an execution directory of this store", async () => {
    const data = await temp()
    try {
      const staged = await write({ data })
      const root = path.dirname(staged.directory)
      const foreign = path.join(root, "not an execution id")
      await fs.mkdir(foreign)
      await fs.writeFile(path.join(foreign, "keep.txt"), "unrelated")

      await ScriptStore.sweep(data, "project", { alive: () => false })

      expect(await fs.stat(staged.directory).catch(() => undefined)).toBeUndefined()
      expect(await fs.readFile(path.join(foreign, "keep.txt"), "utf8")).toBe("unrelated")
    } finally {
      await fs.rm(data, { recursive: true, force: true })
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
