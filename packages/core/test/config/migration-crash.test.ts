import { Database } from "bun:sqlite"
import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { copyFile, mkdir, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { ConfigMigration } from "../../src/config/migration.js"

/**
 * These tests terminate a real migration process at a known point and then restart it, which is the
 * only way to prove the on-disk recovery behavior rather than simulate it. Every fixture lives under
 * its own temporary directory; no other OpenBots process or user data is touched.
 */

const child = path.join(import.meta.dir, "..", "fixture", "migration-crash-child.ts")

type Fixture = Awaited<ReturnType<typeof fixture>>

async function fixture(options: { skills?: number; sessions?: number; databaseBytes?: number } = {}) {
  const root = await mkdtemp(path.join(tmpdir(), "openbots-crash-"))
  const home = path.join(root, "home")
  const paths: ConfigMigration.Paths = {
    home,
    config: path.join(home, ".config", "openbots"),
    legacyConfig: path.join(home, ".config", "opencode"),
    data: path.join(home, ".local", "share", "openbots"),
    legacyData: path.join(home, ".local", "share", "opencode"),
    state: path.join(home, ".local", "state", "openbots"),
    project: path.join(root, "project"),
  }

  const write = async (file: string, content: string) => {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, content)
  }

  await write(path.join(paths.legacyConfig, "opencode.json"), '{"model":"legacy"}')
  for (let index = 0; index < (options.skills ?? 0); index++) {
    await write(path.join(paths.legacyConfig, "skill", `skill-${index}`, "SKILL.md"), "x".repeat(16_384))
  }

  if (options.sessions !== undefined) {
    await mkdir(paths.legacyData, { recursive: true })
    const source = new Database(path.join(paths.legacyData, "opencode-next.db"))
    source.run(`
      CREATE TABLE project (
        id text PRIMARY KEY, worktree text NOT NULL, sandboxes text NOT NULL,
        time_created integer NOT NULL, time_updated integer NOT NULL
      );
      CREATE TABLE session (
        id text PRIMARY KEY, project_id text NOT NULL, slug text NOT NULL, directory text NOT NULL,
        title text, version text NOT NULL, cost real DEFAULT 0 NOT NULL, tokens_input integer DEFAULT 0 NOT NULL,
        tokens_output integer DEFAULT 0 NOT NULL, tokens_reasoning integer DEFAULT 0 NOT NULL,
        tokens_cache_read integer DEFAULT 0 NOT NULL, tokens_cache_write integer DEFAULT 0 NOT NULL,
        time_created integer NOT NULL, time_updated integer NOT NULL
      );
      CREATE TABLE session_message (
        id text PRIMARY KEY, session_id text NOT NULL, type text NOT NULL, seq integer NOT NULL,
        time_created integer NOT NULL, time_updated integer NOT NULL, data text NOT NULL
      );
      INSERT INTO project VALUES ('crash-project', '/tmp/crash', '[]', 1, 2);
    `)
    source.run("BEGIN")
    for (let index = 0; index < options.sessions; index++) {
      source.run("INSERT INTO session VALUES (?, 'crash-project', ?, '/tmp/crash', ?, '2', 0, 0, 0, 0, 0, 0, 1, 2)", [
        `ses_crash_${index}`,
        `crash-${index}`,
        `Conversation ${index}`,
      ])
      source.run("INSERT INTO session_message VALUES (?, ?, 'user', 0, 1, 2, ?)", [
        `msg_crash_${index}`,
        `ses_crash_${index}`,
        JSON.stringify({ role: "user", text: "recoverable", time: { created: 1 } }),
      ])
    }
    source.run("COMMIT")
    source.close()
    await copyFile(path.join(paths.legacyData, "opencode-next.db"), path.join(root, "handoff.db"))
  }

  if (options.databaseBytes !== undefined) {
    const size = options.databaseBytes
    await write(path.join(paths.legacyData, "opencode-next.db"), "")
    const database = new Database(path.join(paths.legacyData, "opencode-next.db"))
    database.run("CREATE TABLE filler (id integer primary key, payload blob)")
    database.run("INSERT INTO filler VALUES (1, zeroblob(?))", [size])
    database.close()
  }

  return {
    root,
    paths,
    child: path.join(root, "child.db"),
    async cleanup() {
      await rm(root, { recursive: true, force: true })
    },
  }
}

function spawn(mode: "copy" | "import", fixture: Fixture, crash: boolean, target: "config" | "data" = "config") {
  return Bun.spawn({
    cmd: [process.execPath, child, mode, fixture.root, crash ? "1" : "0", target],
    stdout: "pipe",
    stderr: "pipe",
    env: process.env,
  })
}

async function temps(directory: string) {
  const entries = await readdir(directory, { recursive: true }).catch(() => [] as string[])

  return entries.map(String).filter((entry) => entry.includes(".migrating-"))
}

async function legacySources(fixture: Fixture) {
  return (await readdir(fixture.paths.legacyConfig, { recursive: true })).map(String).sort()
}

async function sha(file: string) {
  return createHash("sha256").update(await readFile(file)).digest("hex")
}

describe("migration crash recovery", () => {
  test("a process killed during the configuration copy resumes without losing either tree", async () => {
    const current = await fixture({ skills: 120 })
    try {
      const sources = await legacySources(current)

      const crashed = spawn("copy", current, true)
      expect(await crashed.exited).not.toBe(0)
      expect(existsSync(path.join(current.root, "crashed-copy"))).toBe(true)

      // The kill landed between the temporary copy and the rename, so the canonical tree is incomplete.
      expect((await temps(current.paths.config)).length).toBeGreaterThan(0)
      expect(await legacySources(current)).toEqual(sources)

      const resumed = spawn("copy", current, false)
      expect(await resumed.exited).toBe(0)
      expect((await temps(current.paths.config)).concat(await temps(current.paths.data))).toEqual([])

      const status = await ConfigMigration.status(current.paths)
      expect(status.phase).toBe("completed")
      expect(status.required).toBe(false)
      expect(await readFile(path.join(current.paths.config, "openbots.json"), "utf8")).toBe('{"model":"legacy"}')
      expect(await legacySources(current)).toEqual(sources)
    } finally {
      await current.cleanup()
    }
  }, 90_000)

  test("a process killed while copying the database leaves a resumable tree with a verified copy", async () => {
    const current = await fixture({ databaseBytes: 24 * 1024 * 1024 })
    try {
      const crashed = spawn("copy", current, true, "data")
      expect(await crashed.exited).not.toBe(0)
      expect(existsSync(path.join(current.root, "crashed-copy"))).toBe(true)
      expect((await temps(current.paths.data)).length).toBeGreaterThan(0)

      const resumed = spawn("copy", current, false, "data")
      expect(await resumed.exited).toBe(0)

      const status = await ConfigMigration.status(current.paths)
      expect(status.phase).toBe("completed")
      expect(status.status?.integrity?.status).toBe("ok")
      expect(await sha(path.join(current.paths.data, "opencode-next.db"))).toBe(
        await sha(path.join(current.paths.legacyData, "opencode-next.db")),
      )
      expect(existsSync(path.join(current.paths.legacyData, "opencode-next.db"))).toBe(true)
    } finally {
      await current.cleanup()
    }
  }, 90_000)

  test("a process killed during the V1 import resumes without duplicating conversations", async () => {
    const current = await fixture({ sessions: 600 })
    try {
      const crashed = spawn("import", current, true)
      expect(await crashed.exited).not.toBe(0)
      expect(existsSync(path.join(current.root, "crashed-import"))).toBe(true)

      const resumed = spawn("import", current, false)
      expect(await resumed.exited).toBe(0)

      const canonical = new Database(path.join(current.root, "canonical.db"))
      try {
        expect(canonical.query("SELECT count(*) AS count FROM session_v2").get()).toEqual({ count: 600 })
        expect(canonical.query("SELECT count(*) AS count FROM session_message").get()).toEqual({ count: 600 })
        expect(canonical.query("PRAGMA integrity_check").get()).toEqual({ integrity_check: "ok" })
      } finally {
        canonical.close()
      }
      expect(existsSync(path.join(current.root, "handoff.db"))).toBe(true)
    } finally {
      await current.cleanup()
    }
  }, 120_000)

  test("two processes copying at once finish with one complete canonical tree", async () => {
    const current = await fixture({ skills: 20, sessions: 5 })
    try {
      const [first, second] = [spawn("copy", current, false), spawn("copy", current, false)]
      expect(await first.exited).toBe(0)
      expect(await second.exited).toBe(0)

      const status = await ConfigMigration.status(current.paths)
      expect(status.phase).toBe("completed")
      expect((await temps(current.paths.config)).concat(await temps(current.paths.data))).toEqual([])
      expect(await readFile(path.join(current.paths.config, "openbots.json"), "utf8")).toBe('{"model":"legacy"}')
      expect(await stat(path.join(current.paths.legacyData, "opencode-next.db"))).toHaveProperty("size")
    } finally {
      await current.cleanup()
    }
  }, 90_000)
})
