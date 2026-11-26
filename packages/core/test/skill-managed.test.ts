import { afterEach, describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { pathToFileURL } from "node:url"
import { deflateRawSync } from "node:zlib"
import { Effect } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { SkillScan } from "@openbots/core/config/plugin/skill-scan"
import { SkillFile } from "@openbots/core/config/plugin/skill-file"
import { FSUtil } from "@openbots/util/fs-util"
import type { Permission } from "@openbots/schema/permission"
import { applyUpdate, checkUpdate, install, inspectSource, list, setEnabled, SkillFailure, uninstall } from "../src/skill/managed.js"

const directories: string[] = []

afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const temporary = async (name = "openbots-skill-managed-") => {
  const directory = await mkdtemp(path.join(tmpdir(), name))
  directories.push(directory)
  return directory
}

const writeSkill = async (root: string, relative: string, name: string, body = "Body.") => {
  const directory = path.join(root, relative)
  await mkdir(directory, { recursive: true })
  await writeFile(path.join(directory, "SKILL.md"), `---\nname: ${name}\ndescription: ${name} skill\n---\n\n${body}\n`)
  return directory
}

const approval = {
  candidates: [] as string[],
  allowScripts: false,
}

/** A spent approval record: managed skills authorize through the approval service, not a name. */
const approving = async () => undefined

const noApproval = async () => {
  throw new Error("This skill requires explicit approval before it is installed.")
}

const scan = (root: string) => Effect.runPromise(SkillScan.scan(root).pipe(Effect.provide(AppNodeBuilder.build(FSUtil.node))))

const policy = (mode: Permission.ApprovalMode, categories: Permission.ApprovalCategories = {}): Permission.ApprovalSettings => ({
  mode,
  categories,
})

const git = async (cwd: string, ...args: string[]) => {
  const result = Bun.spawnSync(["git", "-c", "user.email=test@example.com", "-c", "user.name=Test", ...args], {
    cwd,
    stdout: "pipe",
    stderr: "pipe",
  })
  if (result.exitCode !== 0) throw new Error(result.stderr.toString())
  return result.stdout.toString()
}

function crc32(buffer: Buffer) {
  let crc = 0xffffffff
  for (const byte of buffer) {
    crc ^= byte
    for (let bit = 0; bit < 8; bit++) crc = crc & 1 ? (crc >>> 1) ^ 0xedb88320 : crc >>> 1
  }
  return (crc ^ 0xffffffff) >>> 0
}

/** A minimal ZIP writer: the tests need exact archive layouts, including unsafe ones. */
function archive(entries: readonly { name: string; data: Buffer; symlink?: boolean; store?: boolean }[]) {
  const chunks: Buffer[] = []
  const central: Buffer[] = []
  let offset = 0
  for (const entry of entries) {
    const name = Buffer.from(entry.name)
    const stored = entry.store || entry.symlink ? entry.data : deflateRawSync(entry.data)
    const method = entry.store || entry.symlink ? 0 : 8
    const crc = crc32(entry.data)
    const local = Buffer.alloc(30)
    local.writeUInt32LE(0x04034b50, 0)
    local.writeUInt16LE(20, 4)
    local.writeUInt16LE(method, 8)
    local.writeUInt32LE(crc, 14)
    local.writeUInt32LE(stored.length, 18)
    local.writeUInt32LE(entry.data.length, 22)
    local.writeUInt16LE(name.length, 26)
    chunks.push(local, name, stored)

    const header = Buffer.alloc(46)
    header.writeUInt32LE(0x02014b50, 0)
    header.writeUInt16LE(20, 4)
    header.writeUInt16LE(20, 6)
    header.writeUInt16LE(method, 10)
    header.writeUInt32LE(crc, 16)
    header.writeUInt32LE(stored.length, 20)
    header.writeUInt32LE(entry.data.length, 24)
    header.writeUInt16LE(name.length, 28)
    header.writeUInt32LE(entry.symlink ? (0o120777 << 16) >>> 0 : 0, 38)
    header.writeUInt32LE(offset, 42)
    central.push(header, name)
    offset += 30 + name.length + stored.length
  }

  const directory = Buffer.concat(central)
  const end = Buffer.alloc(22)
  end.writeUInt32LE(0x06054b50, 0)
  end.writeUInt16LE(entries.length, 8)
  end.writeUInt16LE(entries.length, 10)
  end.writeUInt32LE(directory.length, 12)
  end.writeUInt32LE(offset, 16)
  return Buffer.concat([...chunks, directory, end])
}

describe("skill source inspection", () => {
  test("finds every skill in a folder and reports invalid files separately", async () => {
    const source = await temporary()
    await writeSkill(source, "skills/review", "review")
    await writeSkill(source, "skills/testing", "testing")
    await mkdir(path.join(source, "skills", "broken"), { recursive: true })
    await writeFile(path.join(source, "skills", "broken", "SKILL.md"), "---\nname: ../escape\n---\n\nBody.\n")

    const inspection = await inspectSource({ type: "folder", path: source })
    expect(inspection.preview.candidates.map((candidate) => candidate.name)).toEqual(["review", "testing"])
    expect(inspection.preview.candidates.every((candidate) => candidate.compatibility === "compatible")).toBe(true)
    expect(inspection.preview.warnings.join(" ")).toContain("broken/SKILL.md")
  })

  test("rejects a folder without a readable skill", async () => {
    const source = await temporary()
    const inspection = await inspectSource({ type: "folder", path: source })
    expect(inspection.preview.candidates).toEqual([])
    expect(inspection.preview.warnings.join(" ")).toContain("No compatible SKILL.md")
  })

  test("reports an invalid source instead of reading it", async () => {
    await expect(inspectSource({ type: "folder", path: path.join(tmpdir(), "missing-openbots-skill-folder") })).rejects.toBeInstanceOf(
      SkillFailure,
    )
  })
})

describe("managed installation", () => {
  test("installs selected skills with their supporting files and records the source", async () => {
    const source = await temporary()
    await writeSkill(source, "skills/review", "review")
    await writeFile(path.join(source, "skills", "review", "reference.md"), "Reference.")
    await writeSkill(source, "skills/testing", "testing")
    const root = path.join(await temporary(), ".openbots", "skills")

    const installed = await install({ source: { type: "folder", path: source }, root, names: ["review", "testing"], approval, spend: approving })
    expect(installed.map((item) => item.name)).toEqual(["review", "testing"])
    expect(installed.every((item) => item.enabled && item.source === "folder")).toBe(true)
    expect(await readFile(path.join(root, "review", "reference.md"), "utf8")).toBe("Reference.")
    expect((await list(root)).map((item) => item.name)).toEqual(["review", "testing"])

    const parsed = SkillFile.parse(root, path.join(root, "review", "SKILL.md"), await readFile(path.join(root, "review", "SKILL.md"), "utf8"))
    expect(parsed._tag).toBe("Parsed")
    if (parsed._tag === "Parsed") expect(parsed.skill).toMatchObject({ id: "review", name: "review" })
  })

  test("refuses to overwrite an installed skill", async () => {
    const source = await temporary()
    await writeSkill(source, "review", "review")
    const root = path.join(await temporary(), "skills")
    await install({ source: { type: "folder", path: source }, root, names: ["review"], approval, spend: approving })

    const failure = await install({ source: { type: "folder", path: source }, root, names: ["review"], approval, spend: approving }).catch(
      (error: unknown) => error,
    )
    expect((failure as SkillFailure).code).toBe("SKILL_EXISTS")
  })

  test("rejects an unknown selection and duplicate skill names", async () => {
    const source = await temporary()
    await writeSkill(source, "a/dup", "dup")
    await writeSkill(source, "b/dup", "dup")
    const root = path.join(await temporary(), "skills")

    await expect(install({ source: { type: "folder", path: source }, root, names: ["missing"], approval, spend: approving })).rejects.toMatchObject({
      code: "INVALID_SKILL",
    })
    await expect(install({ source: { type: "folder", path: source }, root, names: ["dup"], approval, spend: approving })).rejects.toMatchObject({
      code: "DUPLICATE_SKILL",
    })
  })

  test("requires the approval the extension installer enforces", async () => {
    const source = await temporary()
    await writeSkill(source, "review", "review")
    const root = path.join(await temporary(), "skills")

    const failure = await install({
      source: { type: "folder", path: source },
      root,
      names: ["review"],
      approval,
      spend: noApproval,
    }).catch((error: unknown) => error)
    expect((failure as SkillFailure).code).toBe("INSTALLATION_DISABLED")
    expect(await list(root)).toEqual([])
  })

  test("honours a project policy that denies installation", async () => {
    const source = await temporary()
    await writeSkill(source, "review", "review")
    const root = path.join(await temporary(), "skills")

    const failure = await install({
      source: { type: "folder", path: source },
      root,
      names: ["review"],
      approval,
      spend: approving,
      policy: policy("custom", { "extension.install": "deny" }),
    }).catch((error: unknown) => error)
    expect((failure as SkillFailure).code).toBe("PERMISSION_DENIED")
  })
})

describe("enable, disable, and discovery", () => {
  test("disabling removes a skill from discovery without deleting it", async () => {
    const source = await temporary()
    await writeSkill(source, "review", "review")
    const root = path.join(await temporary(), "skills")
    await install({ source: { type: "folder", path: source }, root, names: ["review"], approval, spend: approving })
    expect(await scan(root)).toHaveLength(1)

    const disabled = await setEnabled({ root, name: "review", enabled: false })
    expect(disabled.enabled).toBe(false)
    expect(await readFile(path.join(root, ".disabled", "review", "SKILL.md"), "utf8")).toContain("name: review")
    expect(await scan(root)).toEqual([])

    await setEnabled({ root, name: "review", enabled: true })
    expect(await scan(root)).toHaveLength(1)
  })

  test("refuses to move a skill this service does not manage", async () => {
    const root = await temporary()
    await mkdir(path.join(root, "manual"), { recursive: true })
    const failure = await setEnabled({ root, name: "manual", enabled: false }).catch((error: unknown) => error)
    expect((failure as SkillFailure).code).toBe("UNMANAGED_SKILL")
  })

  test("uninstalls only managed skills and preserves unrelated directories", async () => {
    const source = await temporary()
    await writeSkill(source, "review", "review")
    const root = path.join(await temporary(), "skills")
    await install({ source: { type: "folder", path: source }, root, names: ["review"], approval, spend: approving })
    await mkdir(path.join(root, "manual"), { recursive: true })

    await uninstall({ root, name: "review" })
    expect(await list(root)).toEqual([])
    expect(await readFile(path.join(root, "manual", "SKILL.md"), "utf8").catch(() => undefined)).toBeUndefined()

    await expect(uninstall({ root, name: "manual" })).rejects.toMatchObject({ code: "UNMANAGED_SKILL" })
  })
})

describe("ZIP sources", () => {
  test("installs a skill from a ZIP archive", async () => {
    const directory = await temporary()
    const file = path.join(directory, "skills.zip")
    await writeFile(
      file,
      archive([
        {
          name: "skills/zipskill/SKILL.md",
          data: Buffer.from("---\nname: zipskill\ndescription: from zip\n---\n\nBody.\n"),
        },
        { name: "skills/zipskill/helper.txt", data: Buffer.from("helper") },
      ]),
    )
    const root = path.join(await temporary(), "skills")
    const installed = await install({ source: { type: "zip", path: file }, root, names: ["zipskill"], approval, spend: approving })
    expect(installed[0]?.source).toBe("zip")
    expect(await readFile(path.join(root, "zipskill", "helper.txt"), "utf8")).toBe("helper")
  })

  test("rejects archive traversal and symlink entries", async () => {
    const directory = await temporary()
    const traversal = path.join(directory, "traversal.zip")
    await writeFile(
      traversal,
      archive([
        { name: "skills/ok/SKILL.md", data: Buffer.from("---\nname: ok\n---\n") },
        { name: "../escaped.md", data: Buffer.from("escaped"), store: true },
      ]),
    )
    await expect(inspectSource({ type: "zip", path: traversal })).rejects.toMatchObject({ code: "ZIP_TRAVERSAL" })

    const symlink = path.join(directory, "symlink.zip")
    await writeFile(
      symlink,
      archive([{ name: "skills/link/SKILL.md", data: Buffer.from("../../outside"), symlink: true }]),
    )
    await expect(inspectSource({ type: "zip", path: symlink })).rejects.toMatchObject({ code: "SYMLINK_REJECTED" })
  })
})

describe("updates", () => {
  test("reports that folder-installed skills are managed snapshots", async () => {
    const source = await temporary()
    await writeSkill(source, "review", "review")
    const root = path.join(await temporary(), "skills")
    await install({ source: { type: "folder", path: source }, root, names: ["review"], approval, spend: approving })

    const update = await checkUpdate({ root, name: "review" })
    expect(update.available).toBe(false)
    expect(update.reason).toContain("snapshots")
  })

  test("installs, detects, and applies an update from a Git repository", async () => {
    const repository = await temporary("openbots-skill-git-")
    await git(repository, "init", "-q")
    await writeSkill(repository, "skills/review", "review", "First version.")
    await git(repository, "add", ".")
    await git(repository, "commit", "-qm", "first")

    const url = pathToFileURL(repository).href
    const root = path.join(await temporary(), "skills")
    await install({ source: { type: "git", url, allowLocalNetwork: true }, root, names: ["review"], approval, spend: approving })
    expect(await readFile(path.join(root, "review", "SKILL.md"), "utf8")).toContain("First version.")

    const current = await checkUpdate({ root, name: "review", allowLocalNetwork: true })
    expect(current.available).toBe(false)

    await writeSkill(repository, "skills/review", "review", "Second version.")
    await git(repository, "add", ".")
    await git(repository, "commit", "-qm", "second")

    const available = await checkUpdate({ root, name: "review", allowLocalNetwork: true })
    expect(available.available).toBe(true)
    expect(available.latest).toHaveLength(40)

    const updated = await applyUpdate({
      source: { type: "git", url, allowLocalNetwork: true },
      root,
      names: ["review"],
      name: "review",
      approval,
      spend: approving,
    })
    expect(updated.commit).toBe(available.latest)
    expect(await readFile(path.join(root, "review", "SKILL.md"), "utf8")).toContain("Second version.")
    expect((await list(root))[0]?.source.commit).toBe(available.latest)
  }, 30_000)
})
