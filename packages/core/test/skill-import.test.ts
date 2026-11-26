import { afterEach, describe, expect, test } from "bun:test"
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { SkillAuthoring } from "../src/skill/authoring.js"
import { SkillImport } from "../src/skill/import.js"

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const temporary = async (name = "openbots-skill-import-") => {
  const directory = await mkdtemp(path.join(tmpdir(), name))
  directories.push(directory)
  return directory
}

const writeSkill = async (root: string, relative: string, name: string, body = "Body.") => {
  const directory = path.join(root, relative)
  await mkdir(directory, { recursive: true })
  await writeFile(
    path.join(directory, "SKILL.md"),
    `---\nname: ${name}\ndescription: ${name} skill\n---\n\n${body}\n`,
  )
  return directory
}

/**
 * Every import now spends a backend approval. These tests exercise the copy, conflict and rollback
 * mechanics, so they supply the guard directly; the approval lifecycle itself is covered by
 * extension-approval.test.ts and the explicit approval cases at the end of this file.
 */
const importSkill = (input: Parameters<typeof SkillImport.install>[0]) =>
  SkillImport.install({
    ...input,
    approval: input.approval ?? { id: "eax_test", actor: "tester", consume: async () => undefined },
  })

const failure = async (run: () => Promise<unknown>) => {
  try {
    await run()
  } catch (error) {
    return error as SkillAuthoring.Failure
  }
  throw new Error("Expected the import to fail.")
}

function crc32(buffer: Buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** A minimal stored ZIP writer so tests can state exact archive names, sizes, and attributes. */
function archive(entries: readonly { name: string; data: Buffer; symlink?: boolean; size?: number }[]) {
  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0

  for (const entry of entries) {
    const name = Buffer.from(entry.name)
    const data = entry.data
    const crc = crc32(data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(data.length, 18)
    local.writeUInt32LE(entry.size ?? data.length, 22)
    local.writeUInt16LE(name.length, 26)
    chunks.push(local, name, data)

    const header = Buffer.alloc(46)
    header.writeUInt32LE(0x02014b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(20, 6)
    header.writeUInt32LE(crc, 16)
    header.writeUInt32LE(data.length, 20)
    header.writeUInt32LE(entry.size ?? data.length, 24)
    header.writeUInt16LE(name.length, 28)
    header.writeUInt32LE(entry.symlink ? (0o120777 << 16) >>> 0 : (0o100644 << 16) >>> 0, 38)
    header.writeUInt32LE(offset, 42)
    central.push(header, name)
    offset += local.length + name.length + data.length
  }

  const entriesSize = central.reduce((total, buffer) => total + buffer.length, 0)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(entriesSize, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, ...central, end])
}

const zip = async (entries: readonly { name: string; data: Buffer; symlink?: boolean; size?: number }[]) => {
  const file = path.join(await temporary(), "skills.zip")
  await writeFile(file, archive(entries))
  return file
}

const skillFile = (name: string, body = "Body.") =>
  Buffer.from(`---\nname: ${name}\ndescription: ${name} skill\n---\n\n${body}\n`)

describe("skill import", () => {
  test("imports a folder with its references and keeps the files intact", async () => {
    const root = await temporary()
    const source = path.join(root, "library")
    const folder = await writeSkill(
      source,
      "java-code-reviewer",
      "java-code-reviewer",
      "Read [Spring](references/spring.md) and [Testing](references/testing.md).",
    )
    await mkdir(path.join(folder, "references"), { recursive: true })
    await writeFile(path.join(folder, "references/spring.md"), "Spring Boot review.")
    await writeFile(path.join(folder, "references/testing.md"), "JUnit and Mockito review.")

    const preview = await SkillImport.preview({ source: { type: "folder", path: folder }, root: path.join(root, "skills") })
    expect(preview.skills).toHaveLength(1)
    expect(preview.skills[0]?.name).toBe("java-code-reviewer")
    expect(preview.skills[0]?.references).toEqual([])
    expect(preview.skills[0]?.files).toContain("references/spring.md")

    const installed = await importSkill({
      source: { type: "folder", path: folder },
      root: path.join(root, "skills"),
      names: ["java-code-reviewer"],
    })
    expect(installed[0]?.location).toBe(path.join(root, "skills", "java-code-reviewer"))
    expect(await readFile(path.join(installed[0]!.location, "references/testing.md"), "utf8")).toBe(
      "JUnit and Mockito review.",
    )
  })

  test("imports a single SKILL.md and reports supporting files it does not include", async () => {
    const root = await temporary()
    const folder = await writeSkill(
      root,
      "java-code-reviewer",
      "java-code-reviewer",
      "Read [Spring](references/spring.md).",
    )

    const preview = await SkillImport.preview({
      source: { type: "file", path: path.join(folder, "SKILL.md") },
      root: path.join(root, "skills"),
    })
    expect(preview.skills[0]?.references).toEqual(["references/spring.md"])
    expect(preview.skills[0]?.warnings.join(" ")).toContain("does not include")

    const installed = await importSkill({
      source: { type: "file", path: path.join(folder, "SKILL.md") },
      root: path.join(root, "skills"),
      names: ["java-code-reviewer"],
    })
    expect(await readFile(path.join(installed[0]!.location, "SKILL.md"), "utf8")).toContain("java-code-reviewer")
  })

  test("discovers multiple skills in one ZIP and installs only the selected ones", async () => {
    const root = await temporary()
    const file = await zip([
      { name: "alpha/SKILL.md", data: skillFile("alpha") },
      { name: "beta/SKILL.md", data: skillFile("beta") },
    ])

    const preview = await SkillImport.preview({ source: { type: "zip", path: file }, root: path.join(root, "skills") })
    expect(preview.skills.map((skill) => skill.name).sort()).toEqual(["alpha", "beta"])

    await importSkill({ source: { type: "zip", path: file }, root: path.join(root, "skills"), names: ["alpha"] })
    expect(await readFile(path.join(root, "skills", "alpha", "SKILL.md"), "utf8")).toContain("alpha")
    expect(await readFile(path.join(root, "skills", "beta", "SKILL.md"), "utf8").catch(() => undefined)).toBeUndefined()
  })

  test("reports invalid frontmatter and a missing SKILL.md instead of installing", async () => {
    const root = await temporary()
    const invalid = path.join(root, "invalid")
    await mkdir(invalid, { recursive: true })
    await writeFile(path.join(invalid, "SKILL.md"), "---\nname: [\n---\nBody.")
    const noSkill = path.join(root, "empty")
    await mkdir(noSkill, { recursive: true })
    await writeFile(path.join(noSkill, "README.md"), "No skill here.")

    const invalidPreview = await SkillImport.preview({
      source: { type: "folder", path: invalid },
      root: path.join(root, "skills"),
    })
    expect(invalidPreview.skills).toHaveLength(0)
    expect(invalidPreview.warnings.join(" ")).toContain("Skipped")

    const emptyPreview = await SkillImport.preview({
      source: { type: "folder", path: noSkill },
      root: path.join(root, "skills"),
    })
    expect(emptyPreview.skills).toHaveLength(0)
    expect(emptyPreview.warnings.join(" ")).toContain("No compatible SKILL.md")
  })

  test("requires explicit replacement and preserves the installed skill when an import is rejected", async () => {
    const root = await temporary()
    const skills = path.join(root, "skills")
    const folder = await writeSkill(root, "incoming", "alpha", "Incoming instructions.")
    const existing = await writeSkill(root, "existing", "alpha", "Installed instructions.")
    await mkdir(skills, { recursive: true })
    await cp(existing, path.join(skills, "alpha"), { recursive: true })
    await writeFile(path.join(skills, "alpha", "references.md"), "keep me")

    const preview = await SkillImport.preview({ source: { type: "folder", path: folder }, root: skills })
    expect(preview.skills[0]?.conflict?.replaceable).toBe(true)

    const rejected = await failure(() =>
      importSkill({ source: { type: "folder", path: folder }, root: skills, names: ["alpha"] }),
    )
    expect(rejected.code).toBe("CONFLICT")
    expect(await readFile(path.join(skills, "alpha", "SKILL.md"), "utf8")).toContain("Installed instructions.")

    await importSkill({
      source: { type: "folder", path: folder },
      root: skills,
      names: ["alpha"],
      replace: ["alpha"],
    })
    expect(await readFile(path.join(skills, "alpha", "SKILL.md"), "utf8")).toContain("Incoming instructions.")
    expect(await readFile(path.join(skills, "alpha", "references.md"), "utf8").catch(() => undefined)).toBeUndefined()
  })

  test("never replaces a built-in or external skill", async () => {
    const root = await temporary()
    const folder = await writeSkill(root, "incoming", "alpha")
    const discovered = [{ name: "alpha", origin: "builtin" as const }]
    const preview = await SkillImport.preview({
      source: { type: "folder", path: folder },
      root: path.join(root, "skills"),
      discovered,
    })
    expect(preview.skills[0]?.conflict).toMatchObject({ kind: "builtin", replaceable: false })

    const rejected = await failure(() =>
      importSkill({
        source: { type: "folder", path: folder },
        root: path.join(root, "skills"),
        names: ["alpha"],
        replace: ["alpha"],
        discovered,
      }),
    )
    expect(rejected.code).toBe("FORBIDDEN")
  })

  test("rolls back the whole selection when one destination conflicts", async () => {
    const root = await temporary()
    const skills = path.join(root, "skills")
    await writeSkill(root, "existing", "beta")
    await mkdir(skills, { recursive: true })
    await cp(path.join(root, "existing"), path.join(skills, "beta"), { recursive: true })
    await writeSkill(root, "incoming/alpha", "alpha")
    await writeSkill(root, "incoming/beta", "beta", "Nested beta.")

    const rejected = await failure(() =>
      importSkill({
        source: { type: "folder", path: root + "/incoming" },
        root: skills,
        names: ["alpha", "beta"],
      }),
    )
    expect({ code: rejected.code, message: rejected.message }).toMatchObject({ code: "CONFLICT" })
    expect(await readFile(path.join(skills, "alpha", "SKILL.md"), "utf8").catch(() => undefined)).toBeUndefined()
    expect(await readFile(path.join(skills, "beta", "SKILL.md"), "utf8")).toContain("beta")
  })

  test("installs into a project scope under .openbots/skills", async () => {
    const root = await temporary()
    const folder = await writeSkill(root, "incoming", "alpha")
    const roots = SkillAuthoring.roots({ global: path.join(root, "global"), directory: path.join(root, "project") })
    await importSkill({ source: { type: "folder", path: folder }, root: roots.project, names: ["alpha"] })
    expect(await readFile(path.join(roots.project, "alpha", "SKILL.md"), "utf8")).toContain("alpha")
    expect(roots.project.endsWith(path.join(".openbots", "skills"))).toBe(true)
  })

  test("rejects ZIP traversal, backslash paths, symlinks, and oversized entries", async () => {
    const root = await temporary()
    const destination = path.join(root, "skills")

    const traversal = await zip([{ name: "../evil.txt", data: Buffer.from("evil") }])
    expect(
      (await failure(() => SkillImport.preview({ source: { type: "zip", path: traversal }, root: destination }))).code,
    ).toBe("INVALID")

    const backslash = await zip([{ name: "..\\evil.txt", data: Buffer.from("evil") }])
    expect(
      (await failure(() => SkillImport.preview({ source: { type: "zip", path: backslash }, root: destination }))).code,
    ).toBe("INVALID")

    const symlink = await zip([{ name: "alpha/SKILL.md", data: Buffer.from("x"), symlink: true }])
    expect(
      (await failure(() => SkillImport.preview({ source: { type: "zip", path: symlink }, root: destination }))).code,
    ).toBe("INVALID")

    const oversized = await zip([{ name: "alpha/SKILL.md", data: Buffer.from("x"), size: 21 * 1024 * 1024 }])
    expect(
      (await failure(() => SkillImport.preview({ source: { type: "zip", path: oversized }, root: destination }))).code,
    ).toBe("INVALID")
  })

  test("imports from a Git repository and keeps supporting files", async () => {
    const root = await temporary()
    const repository = await writeSkill(root, "repo", "alpha", "Git instructions.")
    await mkdir(path.join(repository, "references"), { recursive: true })
    await writeFile(path.join(repository, "references", "notes.md"), "Notes.")
    const git = (cwd: string, ...args: string[]) => {
      const result = Bun.spawnSync(["git", "-c", "user.email=test@example.com", "-c", "user.name=Test", ...args], {
        cwd,
        stdout: "pipe",
        stderr: "pipe",
      })
      if (result.exitCode !== 0) throw new Error(result.stderr.toString())
    }
    git(repository, "init")
    git(repository, "add", ".")
    git(repository, "commit", "-m", "skill")
    const url = pathToFileURL(repository).href

    const source: SkillImport.Source = { type: "git", url, allowLocalNetwork: true }
    const preview = await SkillImport.preview({ source, root: path.join(root, "skills") })
    expect(preview.skills[0]?.name).toBe("alpha")
    expect(preview.source.commit).toBeTruthy()

    const installed = await importSkill({ source, root: path.join(root, "skills"), names: ["alpha"] })
    expect(await readFile(path.join(installed[0]!.location, "references", "notes.md"), "utf8")).toBe("Notes.")
  }, 30_000)
})

test("binds an approval to the content, not only to the folder that holds it", async () => {
  const source = await temporary()
  await writeSkill(source, "alpha", "alpha")
  const skill = [{ name: "alpha", directory: "alpha", files: ["SKILL.md"] }]
  const reviewed = await SkillImport.contentDigest(source, skill)

  await writeFile(path.join(source, "alpha", "SKILL.md"), "---\nname: alpha\ndescription: changed\n---\n\nDifferent instructions\n")
  const replaced = await SkillImport.contentDigest(source, skill)

  // Same folder, same skill name, different bytes: the digest a person approved no longer matches.
  expect(reviewed).toMatch(/^[0-9a-f]{64}$/)
  expect(replaced).not.toBe(reviewed)
})

test("refuses a skill import that has no backend approval", async () => {
  const source = await temporary()
  await writeSkill(source, "alpha", "alpha")
  const root = await temporary()
  const error = await failure(() =>
    SkillImport.install({ source: { type: "folder", path: source }, root, scope: "global", names: ["alpha"] }),
  )
  expect(error.code).toBe("FORBIDDEN")
})

test("spends an approval bound to the exact source, scope and selection", async () => {
  const source = await temporary()
  await writeSkill(source, "alpha", "alpha")
  await writeSkill(source, "beta", "beta")
  const root = await temporary()
  const consumed: unknown[] = []

  const installed = await importSkill({
    source: { type: "folder", path: source },
    root,
    scope: "global",
    names: ["alpha"],
    approval: {
      id: "eax_test",
      actor: "owner:test",
      consume: async (request) => {
        consumed.push(request)
      },
    },
  })

  expect(installed).toEqual([{ name: "alpha", location: path.join(root, "alpha") }])
  expect(consumed).toEqual([
    {
      operation: "install",
      kind: "skill",
      target: "alpha",
      scope: { type: "global" },
      source: `folder:${source}`,
      // The approval is bound to the bytes, not only to the folder that holds them.
      digest: expect.stringMatching(/^[0-9a-f]{64}$/),
      permissions: [],
      dependencies: [],
      scripts: [],
      credentials: [],
    },
  ])
})

test("refuses the import when the guard rejects the operation", async () => {
  const source = await temporary()
  await writeSkill(source, "alpha", "alpha")
  const root = await temporary()
  const error = await failure(() =>
    importSkill({
      source: { type: "folder", path: source },
      root,
      scope: "global",
      names: ["alpha"],
      approval: {
        id: "eax_test",
        actor: "owner:test",
        consume: async () => {
          throw new SkillAuthoring.Failure("FORBIDDEN", "The operation changed after it was approved.")
        },
      },
    }),
  )
  expect(error.code).toBe("FORBIDDEN")
  expect(await readFile(path.join(root, "alpha", "SKILL.md"), "utf8").catch(() => undefined)).toBeUndefined()
})
