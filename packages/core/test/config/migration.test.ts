import { describe, expect, test } from "bun:test"
import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { chmod, mkdir, mkdtemp, readFile, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { ConfigMigration } from "../../src/config/migration.js"

/**
 * The migration is the upgrade path for an existing installation, so these tests hold it to the two
 * promises that make it safe to run: nothing in the legacy tree changes, and nothing canonical is
 * overwritten. Both are asserted against the real filesystem because that is what the user's data is.
 */

const roots = async () => {
  const home = await mkdtemp(path.join(tmpdir(), "openbots-migrate-home-"))
  const data = await mkdtemp(path.join(tmpdir(), "openbots-migrate-data-"))
  const project = await mkdtemp(path.join(tmpdir(), "openbots-migrate-project-"))
  const paths = {
    home,
    config: path.join(home, ".config", "openbots"),
    legacyConfig: path.join(home, ".config", "opencode"),
    data,
    legacyData: path.join(home, ".local", "share", "opencode"),
    project,
  }
  const write = async (file: string, content: string) => {
    await mkdir(path.dirname(file), { recursive: true })
    await writeFile(file, content)
  }
  return { paths, write, cleanup: () => Promise.all([home, data, project].map((entry) => rm(entry, { recursive: true, force: true }))) }
}

describe("namespace migration", () => {
  test("copies configuration, skills, plans, the V1 database and project settings, and never touches the source", async () => {
    const fixture = await roots()
    try {
      await fixture.write(path.join(fixture.paths.legacyConfig, "opencode.json"), '{"model":"legacy"}')
      await fixture.write(path.join(fixture.paths.legacyConfig, "skill", "review", "SKILL.md"), "# review")
      await fixture.write(path.join(fixture.paths.home, ".opencode", "plan", "ship.md"), "# ship")
      await fixture.write(path.join(fixture.paths.legacyData, "opencode-next.db"), "sqlite")
      await fixture.write(path.join(fixture.paths.project, ".opencode", "settings.json"), '{"agent":"plan"}')

      const report = await ConfigMigration.migrate(fixture.paths)

      expect(await readFile(path.join(fixture.paths.config, "openbots.json"), "utf8")).toBe('{"model":"legacy"}')
      expect(await readFile(path.join(fixture.paths.config, "skill", "review", "SKILL.md"), "utf8")).toBe("# review")
      expect(await readFile(path.join(fixture.paths.home, ".openbots", "plan", "ship.md"), "utf8")).toBe("# ship")
      expect(await readFile(path.join(fixture.paths.data, "opencode-next.db"), "utf8")).toBe("sqlite")
      expect(await readFile(path.join(fixture.paths.project, ".openbots", "settings.json"), "utf8")).toBe(
        '{"agent":"plan"}',
      )
      // The legacy tree is the backup, so every source is still in place after the copy.
      expect(existsSync(path.join(fixture.paths.legacyConfig, "opencode.json"))).toBe(true)
      expect(existsSync(path.join(fixture.paths.home, ".opencode", "plan", "ship.md"))).toBe(true)
      expect(report.copied).toHaveLength(5)
      expect(report.conflicts).toEqual([])
    } finally {
      await fixture.cleanup()
    }
  })

  test("reports a conflict instead of overwriting a canonical document that already exists", async () => {
    const fixture = await roots()
    try {
      await fixture.write(path.join(fixture.paths.legacyConfig, "opencode.json"), '{"model":"legacy"}')
      await fixture.write(path.join(fixture.paths.config, "openbots.json"), '{"model":"current"}')

      const report = await ConfigMigration.migrate(fixture.paths)

      expect(await readFile(path.join(fixture.paths.config, "openbots.json"), "utf8")).toBe('{"model":"current"}')
      expect(report.conflicts).toEqual([expect.objectContaining({ reason: "a canonical document already exists" })])
      expect(report.copied).toEqual([])
    } finally {
      await fixture.cleanup()
    }
  })

  test("is idempotent and records its result", async () => {
    const fixture = await roots()
    try {
      await fixture.write(path.join(fixture.paths.legacyConfig, "opencode.json"), "{}")
      const first = await ConfigMigration.migrate(fixture.paths)
      expect(first.copied).toHaveLength(1)
      expect(await ConfigMigration.recorded(fixture.paths)).toMatchObject({
        copied: [expect.stringContaining("openbots.json")],
      })

      const second = await ConfigMigration.migrate(fixture.paths)
      expect(second.copied).toEqual([])
      expect(second.complete).toBe(true)
      expect(second.conflicts).toEqual([expect.objectContaining({ reason: "a canonical document already exists" })])
    } finally {
      await fixture.cleanup()
    }
  })

  test("sweeps a temporary copy left by an interrupted run", async () => {
    const fixture = await roots()
    try {
      await mkdir(fixture.paths.config, { recursive: true })
      await fixture.write(path.join(fixture.paths.config, "openbots.json.migrating-123-456"), "{}")

      await ConfigMigration.sweep(fixture.paths)

      expect(existsSync(path.join(fixture.paths.config, "openbots.json.migrating-123-456"))).toBe(false)
    } finally {
      await fixture.cleanup()
    }
  })
  test("treats a fresh installation with no legacy data as complete", async () => {
    const fixture = await roots()
    try {
      const report = await ConfigMigration.migrate(fixture.paths)
      expect(report.copies).toEqual([])
      expect(report.copied).toEqual([])
      expect(report.complete).toBe(true)
      // A status file is still written so the migration is not offered again.
      expect(await ConfigMigration.recorded(fixture.paths)).toMatchObject({ copied: [] })
    } finally {
      await fixture.cleanup()
    }
  })

  test("copies a read-only legacy tree and leaves its permissions and contents untouched", async () => {
    const fixture = await roots()
    try {
      await fixture.write(path.join(fixture.paths.legacyConfig, "opencode.json"), '{"model":"legacy"}')
      const legacy = path.join(fixture.paths.legacyConfig, "opencode.json")
      await chmod(legacy, 0o444)

      const report = await ConfigMigration.migrate(fixture.paths)

      expect(report.copied).toHaveLength(1)
      expect(await readFile(path.join(fixture.paths.config, "openbots.json"), "utf8")).toBe('{"model":"legacy"}')
      expect(await readFile(legacy, "utf8")).toBe('{"model":"legacy"}')
      expect((await stat(legacy)).mode & 0o777).toBe(0o444)
    } finally {
      await chmod(path.join(fixture.paths.legacyConfig, "opencode.json"), 0o666).catch(() => undefined)
      await fixture.cleanup()
    }
  })

  test("copies a large V1 database byte for byte", async () => {
    const fixture = await roots()
    try {
      const content = Buffer.alloc(6 * 1024 * 1024, 7)
      await mkdir(fixture.paths.legacyData, { recursive: true })
      await writeFile(path.join(fixture.paths.legacyData, "opencode-next.db"), content)

      await ConfigMigration.migrate(fixture.paths)

      const copied = await readFile(path.join(fixture.paths.data, "opencode-next.db"))
      expect(copied.length).toBe(content.length)
      expect(createHash("sha256").update(copied).digest("hex")).toBe(createHash("sha256").update(content).digest("hex"))
    } finally {
      await fixture.cleanup()
    }
  })

  test("resumes after an interrupted run, sweeping its temporary copy and finishing the missing work", async () => {
    const fixture = await roots()
    try {
      await fixture.write(path.join(fixture.paths.legacyConfig, "opencode.json"), '{"model":"legacy"}')
      await fixture.write(path.join(fixture.paths.legacyConfig, "skill", "review", "SKILL.md"), "# review")
      // Simulate a kill during the first copy: a temporary sibling with partial content, no target.
      await fixture.write(path.join(fixture.paths.config, "openbots.json.migrating-999-1"), '{"model":')

      await ConfigMigration.sweep(fixture.paths)
      expect(existsSync(path.join(fixture.paths.config, "openbots.json.migrating-999-1"))).toBe(false)

      const report = await ConfigMigration.migrate(fixture.paths)
      expect(report.copied).toHaveLength(2)
      expect(await readFile(path.join(fixture.paths.config, "openbots.json"), "utf8")).toBe('{"model":"legacy"}')
      expect(await readFile(path.join(fixture.paths.config, "skill", "review", "SKILL.md"), "utf8")).toBe("# review")
    } finally {
      await fixture.cleanup()
    }
  })

  test("keeps canonical project entries and reports the legacy duplicates as conflicts", async () => {
    const fixture = await roots()
    try {
      await fixture.write(path.join(fixture.paths.project, ".opencode", "settings.json"), '{"agent":"legacy"}')
      await fixture.write(path.join(fixture.paths.project, ".opencode", "extra.json"), '{"agent":"legacy-extra"}')
      await fixture.write(path.join(fixture.paths.project, ".openbots", "settings.json"), '{"agent":"current"}')

      const report = await ConfigMigration.migrate(fixture.paths)

      expect(await readFile(path.join(fixture.paths.project, ".openbots", "settings.json"), "utf8")).toBe(
        '{"agent":"current"}',
      )
      expect(await readFile(path.join(fixture.paths.project, ".openbots", "extra.json"), "utf8")).toBe(
        '{"agent":"legacy-extra"}',
      )
      expect(report.conflicts).toHaveLength(1)
      expect(existsSync(path.join(fixture.paths.project, ".opencode", "extra.json"))).toBe(true)
    } finally {
      await fixture.cleanup()
    }
  })
})
