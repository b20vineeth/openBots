import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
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
})
