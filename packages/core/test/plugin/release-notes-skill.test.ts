import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { SkillFile } from "@openbots/core/config/plugin/skill-file"
import { SkillSeed } from "@openbots/core/skill/seed"

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

async function fixture() {
  const base = await mkdtemp(path.join(tmpdir(), "openbots-release-notes-"))
  directories.push(base)
  return { root: path.join(base, "skills") }
}

describe("release-notes-generator seed", () => {
  test("installs a user-owned folder with the release evidence guidance", async () => {
    const { root } = await fixture()

    expect(await SkillSeed.ensure({ root, discovered: [] })).toBe(true)

    const file = path.join(root, "release-notes-generator", "SKILL.md")
    const content = await readFile(file, "utf8")
    const parsed = SkillFile.parse(root, file, content)

    expect(parsed).toMatchObject({
      _tag: "Parsed",
      skill: {
        id: "release-notes-generator",
        name: "Release Notes Generator",
      },
    })
    expect(content).toContain("release-readiness")
    expect(content).toContain("JIRA")
    expect(content).toContain("Bitbucket")
    expect(content).toContain("Root-cause analysis")
    expect(content).toContain("Release-readiness gate")
  })

  test("never overwrites an existing folder or repeats a discovered skill", async () => {
    const { root } = await fixture()
    const directory = path.join(root, "release-notes-generator")
    const file = path.join(directory, "SKILL.md")
    await mkdir(directory, { recursive: true })
    await writeFile(file, "---\nname: release-notes-generator\ndescription: Custom copy.\n---\n\nCustom.\n")

    expect(await SkillSeed.ensure({ root, discovered: [] })).toBe(false)
    expect(await readFile(file, "utf8")).toContain("Custom.")
    expect(await SkillSeed.ensure({ root, discovered: [{ id: "release-notes-generator" }] })).toBe(false)

    await rm(directory, { recursive: true, force: true })
    expect(await SkillSeed.ensure({ root, discovered: [{ id: "release-notes-generator" }] })).toBe(false)
  })
})
