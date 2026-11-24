import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { SkillAuthoring } from "../src/skill/authoring.js"
import { SkillExport } from "../src/skill/export.js"

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

async function temporary() {
  const directory = await mkdtemp(path.join(tmpdir(), "openbots-skill-export-"))
  directories.push(directory)
  return directory
}

async function skill(root: string) {
  const directory = path.join(root, "release-notes")
  await mkdir(path.join(directory, "references"), { recursive: true })
  await writeFile(
    path.join(directory, "SKILL.md"),
    "---\nname: release-notes\ndescription: Write release notes.\n---\n\nRead references/format.md.\n",
  )
  await writeFile(path.join(directory, "references", "format.md"), "Use one bullet per change.\n")
  return path.join(directory, "SKILL.md")
}

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run()
  } catch (error) {
    return error as SkillAuthoring.Failure
  }
  throw new Error("Expected the export to fail.")
}

describe("SkillExport", () => {
  test("copies a complete skill folder into the chosen destination", async () => {
    const root = await temporary()
    const source = await skill(root)
    const destination = path.join(root, "exported")

    const result = await SkillExport.exportSkill({ path: source, destination })

    expect(result).toMatchObject({ name: "release-notes", files: 2 })
    expect(await readFile(path.join(result.location, "SKILL.md"), "utf8")).toContain("Write release notes.")
    expect(await readFile(path.join(result.location, "references", "format.md"), "utf8")).toContain("one bullet")
  })

  test("exports a standalone skill file as an importable SKILL.md", async () => {
    const root = await temporary()
    const source = path.join(root, "standalone.md")
    await writeFile(source, "---\nname: standalone\ndescription: Standalone.\n---\n\nBody.\n")
    const destination = path.join(root, "exported")

    const result = await SkillExport.exportSkill({ path: source, destination })

    expect(result).toMatchObject({ name: "standalone", files: 1 })
    expect(await readFile(path.join(result.location, "SKILL.md"), "utf8")).toContain("Standalone.")
  })

  test("refuses to overwrite an existing export", async () => {
    const root = await temporary()
    const source = await skill(root)
    const destination = path.join(root, "exported")

    await SkillExport.exportSkill({ path: source, destination })
    expect(await failure(() => SkillExport.exportSkill({ path: source, destination }))).toMatchObject({
      code: "CONFLICT",
    })
  })

  test("refuses a destination inside the skill folder", async () => {
    const root = await temporary()
    const source = await skill(root)

    expect(
      await failure(() => SkillExport.exportSkill({ path: source, destination: path.dirname(source) })),
    ).toMatchObject({ code: "INVALID" })
  })

  test("reports a missing source without creating an export", async () => {
    const root = await temporary()
    const destination = path.join(root, "exported")

    expect(
      await failure(() =>
        SkillExport.exportSkill({ path: path.join(root, "missing", "SKILL.md"), destination }),
      ),
    ).toMatchObject({ code: "NOT_FOUND" })
  })
})
