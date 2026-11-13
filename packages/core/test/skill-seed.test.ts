import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, stat } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { SkillSeed } from "../src/skill/seed.js"

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const temporary = async () => {
  const directory = await mkdtemp(path.join(tmpdir(), "openbots-skill-seed-"))
  directories.push(directory)
  return directory
}

const exists = async (target: string) =>
  stat(target).then(
    () => true,
    () => false,
  )

describe("SkillSeed", () => {
  test("installs every bundled visualization skill with its references", async () => {
    const root = await temporary()

    expect(await SkillSeed.ensure({ root, discovered: [] })).toBe(true)

    for (const [id, reference] of [
      ["release-notes-generator", undefined],
      ["diagram-generator", "references/diagram-types.md"],
      ["chart-generator", "references/chart-types.md"],
      ["architecture-diagram-generator", "references/architecture-patterns.md"],
    ] as const) {
      const directory = path.join(root, id)

      expect(await exists(path.join(directory, "SKILL.md"))).toBe(true)

      if (reference) expect(await exists(path.join(directory, reference))).toBe(true)
    }
  })

  test("keeps the user-facing name while the folder stays a slug", async () => {
    const root = await temporary()

    await SkillSeed.ensure({ root, discovered: [] })

    const content = await readFile(path.join(root, "diagram-generator", "SKILL.md"), "utf8")

    expect(content).toContain("name: Diagram Generator")
    expect(content).toContain("```mermaid")
  })

  test("is idempotent and never overwrites an existing skill", async () => {
    const root = await temporary()
    const existing = path.join(root, "chart-generator")
    await mkdir(existing, { recursive: true })

    expect(await SkillSeed.ensure({ root, discovered: [] })).toBe(true)
    expect(await SkillSeed.ensure({ root, discovered: [] })).toBe(false)
    expect(await exists(path.join(existing, "SKILL.md"))).toBe(false)
  })

  test("skips a skill the runtime already discovered", async () => {
    const root = await temporary()

    await SkillSeed.ensure({ root, discovered: [{ id: "chart-generator" }] })

    expect(await exists(path.join(root, "chart-generator"))).toBe(false)
    expect(await exists(path.join(root, "diagram-generator"))).toBe(true)
  })
})
