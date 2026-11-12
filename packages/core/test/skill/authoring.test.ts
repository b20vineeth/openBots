import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { SkillAuthoring } from "../../src/skill/authoring.js"
import { ConfigMarkdown } from "../../src/config/markdown.js"

const directories: string[] = []

async function fixture() {
  const base = await mkdtemp(path.join(tmpdir(), "openbots-skill-authoring-"))
  directories.push(base)
  return {
    base,
    roots: SkillAuthoring.roots({ global: path.join(base, "global"), directory: path.join(base, "project") }),
  }
}

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe("SkillAuthoring", () => {
  test("creates a SKILL.md with frontmatter and returns its path", async () => {
    const { roots } = await fixture()

    const target = await SkillAuthoring.create({
      root: roots.global,
      name: "release-notes",
      description: "Write release notes from merged changes.",
      instructions: "# Release notes\n\nList user-visible changes.",
    })

    expect(target).toBe(path.join(roots.global, "release-notes", "SKILL.md"))
    const parsed = ConfigMarkdown.parse(await readFile(target, "utf8"))
    expect(parsed.data).toMatchObject({
      name: "release-notes",
      description: "Write release notes from merged changes.",
    })
    expect(parsed.content).toContain("# Release notes")
  })

  test("rejects duplicate names in the same scope", async () => {
    const { roots } = await fixture()
    const input = { root: roots.global, name: "review", description: "Review code.", instructions: "Review it." }
    await SkillAuthoring.create(input)

    await expect(SkillAuthoring.create(input)).rejects.toMatchObject({ code: "CONFLICT" })
  })

  test("rejects unsafe names and directory traversal", async () => {
    const { roots } = await fixture()

    for (const name of ["../escape", "Has Spaces", "a/b", ""]) {
      await expect(
        SkillAuthoring.create({
          root: roots.global,
          name,
          description: "Description.",
          instructions: "Instructions.",
        }),
      ).rejects.toMatchObject({ code: "INVALID" })
    }
  })

  test("updates the body while preserving unknown frontmatter fields", async () => {
    const { roots } = await fixture()
    const target = await SkillAuthoring.create({
      root: roots.global,
      name: "deploy",
      description: "Old description.",
      instructions: "Old body.",
    })
    await writeFile(
      target,
      [
        "---",
        "name: deploy",
        'description: "Old description."',
        "metadata:",
        "  opencode/autoinvoke: false",
        "allowed-tools: Bash",
        "---",
        "Old body.",
        "",
      ].join("\n"),
    )

    const opened = await SkillAuthoring.read({ roots, file: target })
    expect(opened.content).toContain("Old body.")

    await SkillAuthoring.update({
      roots,
      file: target,
      description: "New description.",
      instructions: "New body.",
      revision: opened.revision,
    })

    const parsed = ConfigMarkdown.parse(await readFile(target, "utf8"))
    expect(parsed.data).toMatchObject({
      name: "deploy",
      description: "New description.",
      "allowed-tools": "Bash",
      metadata: { "opencode/autoinvoke": false },
    })
    expect(parsed.content.trim()).toBe("New body.")
  })

  test("renames a skill folder, its supporting files, and the frontmatter name", async () => {
    const { roots } = await fixture()
    const target = await SkillAuthoring.create({
      root: roots.global,
      name: "release-notes",
      description: "Write release notes.",
      instructions: "Old body.",
    })
    await writeFile(path.join(path.dirname(target), "reference.md"), "Reference.\n")
    const opened = await SkillAuthoring.read({ roots, file: target })

    await SkillAuthoring.update({
      roots,
      file: target,
      name: "release-checklist",
      description: "Write release notes.",
      instructions: "New body.",
      revision: opened.revision,
    })

    const renamed = path.join(roots.global, "release-checklist", "SKILL.md")
    const parsed = ConfigMarkdown.parse(await readFile(renamed, "utf8"))
    expect(parsed.data).toMatchObject({ name: "release-checklist", description: "Write release notes." })
    expect(parsed.content.trim()).toBe("New body.")
    expect(await readFile(path.join(path.dirname(renamed), "reference.md"), "utf8")).toBe("Reference.\n")
    await expect(readFile(target, "utf8")).rejects.toThrow()
  })

  test("refuses to rename over another skill or to an unsafe name", async () => {
    const { roots } = await fixture()
    const source = await SkillAuthoring.create({
      root: roots.global,
      name: "source",
      description: "Source.",
      instructions: "Body.",
    })
    await SkillAuthoring.create({
      root: roots.global,
      name: "target",
      description: "Target.",
      instructions: "Body.",
    })
    const opened = await SkillAuthoring.read({ roots, file: source })

    await expect(
      SkillAuthoring.update({
        roots,
        file: source,
        name: "target",
        description: "Source.",
        instructions: "Body.",
        revision: opened.revision,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" })
    await expect(
      SkillAuthoring.update({
        roots,
        file: source,
        name: "../escape",
        description: "Source.",
        instructions: "Body.",
        revision: opened.revision,
      }),
    ).rejects.toMatchObject({ code: "INVALID" })
    expect(await readFile(source, "utf8")).toContain("name: source")
    expect(await readFile(path.join(roots.global, "target", "SKILL.md"), "utf8")).toContain("name: target")
  })

  test("refuses to overwrite a file that changed after it was opened", async () => {
    const { roots } = await fixture()
    const target = await SkillAuthoring.create({
      root: roots.project,
      name: "review",
      description: "Review code.",
      instructions: "First.",
    })
    const opened = await SkillAuthoring.read({ roots, file: target })
    await writeFile(target, (await readFile(target, "utf8")).replace("First.", "Changed elsewhere."))

    await expect(
      SkillAuthoring.update({
        roots,
        file: target,
        description: "Review code.",
        instructions: "Second.",
        revision: opened.revision,
      }),
    ).rejects.toMatchObject({ code: "CONFLICT" })

    expect(await readFile(target, "utf8")).toContain("Changed elsewhere.")
  })

  test("refuses paths outside the OpenBots skill roots", async () => {
    const { base, roots } = await fixture()
    const outside = path.join(base, "elsewhere", "SKILL.md")
    await mkdir(path.dirname(outside), { recursive: true })
    await writeFile(outside, "---\nname: elsewhere\n---\nBody.")

    await expect(SkillAuthoring.read({ roots, file: outside })).rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(
      SkillAuthoring.update({
        roots,
        file: outside,
        description: "Description.",
        instructions: "Instructions.",
        revision: "x",
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(SkillAuthoring.remove({ roots, file: outside })).rejects.toMatchObject({ code: "FORBIDDEN" })
  })

  test("deletes a user skill and its folder", async () => {
    const { roots } = await fixture()
    const target = await SkillAuthoring.create({
      root: roots.project,
      name: "temporary",
      description: "Temporary.",
      instructions: "Body.",
    })

    await SkillAuthoring.remove({ roots, file: target })

    await expect(readFile(target, "utf8")).rejects.toThrow()
  })

  test("does not edit or delete installer-managed skills", async () => {
    const { roots } = await fixture()
    const target = await SkillAuthoring.create({
      root: roots.project,
      name: "installed",
      description: "Installed.",
      instructions: "Body.",
    })
    await writeFile(
      path.join(roots.project, ".openbots-skills.json"),
      JSON.stringify({ version: 1, skills: [{ name: "installed", enabled: true, directory: "installed" }] }),
    )

    await expect(
      SkillAuthoring.update({
        roots,
        file: target,
        description: "Changed.",
        instructions: "Changed.",
        revision: (await SkillAuthoring.read({ roots, file: target })).revision,
      }),
    ).rejects.toMatchObject({ code: "FORBIDDEN" })
    await expect(SkillAuthoring.remove({ roots, file: target })).rejects.toMatchObject({ code: "FORBIDDEN" })
  })

  test("edits and deletes skills in the legacy singular skill directory", async () => {
    const { roots } = await fixture()
    const target = path.join(roots.legacyGlobal, "legacy", "SKILL.md")
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, ConfigMarkdown.stringify("Old body.", { name: "legacy", description: "Legacy." }))

    const opened = await SkillAuthoring.read({ roots, file: target })
    await SkillAuthoring.update({
      roots,
      file: target,
      description: "Updated legacy.",
      instructions: "New body.",
      revision: opened.revision,
    })

    const parsed = ConfigMarkdown.parse(await readFile(target, "utf8"))
    expect(parsed.data).toMatchObject({ name: "legacy", description: "Updated legacy." })
    expect(parsed.content.trim()).toBe("New body.")

    await SkillAuthoring.remove({ roots, file: target })
    await expect(readFile(target, "utf8")).rejects.toThrow()
  })
})
