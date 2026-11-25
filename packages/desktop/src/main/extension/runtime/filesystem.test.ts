import { afterAll, describe, expect, test } from "bun:test"
import { randomUUID } from "node:crypto"
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { ExecutionContext } from "../execution-context.js"
import { ExtensionFilesystem } from "./filesystem.js"

/**
 * Boundary rules for the filesystem SDK, checked against a real directory tree.
 *
 * These run without the AppContainer launcher: they cover the host-side second line of defense,
 * which must refuse an escape even when the runtime is the one asking. The launcher-backed suite in
 * `runtime.test.ts` proves the first line.
 */

const win = process.platform === "win32"

const projectA = mkdtempSync(path.join(tmpdir(), "openbots-fs-a-"))

const projectB = mkdtempSync(path.join(tmpdir(), "openbots-fs-b-"))

const linked: string[] = []

afterAll(() => {
  for (const value of linked) rmSync(value, { recursive: true, force: true })
  rmSync(projectA, { recursive: true, force: true })
  rmSync(projectB, { recursive: true, force: true })
})

function context(project: string | undefined, permission?: string, verify?: (value: string) => boolean) {
  const declared = permission === undefined ? [] : [permission]

  const base = {
    extension: { id: "fixture.extension", version: "1.0.0", installation: "1.0.0" },
    invocationID: randomUUID(),
    declared,
    granted: declared,
    signal: new AbortController().signal,
    verify: verify ?? ((value: string) => value === permission),
  }

  return ExecutionContext.create(
    project === undefined ? base : { ...base, project: { id: path.basename(project), root: project } },
  )
}

describe("extension filesystem boundary", () => {
  test("reads, lists and writes only below the trusted project root", async () => {
    writeFileSync(path.join(projectA, "notes.txt"), "PROJECT_A_NOTES")
    mkdirSync(path.join(projectA, "docs"), { recursive: true })
    writeFileSync(path.join(projectA, "docs", "one.md"), "# One")

    const read = context(projectA, "filesystem.read")
    expect(await ExtensionFilesystem.read(read, "notes.txt")).toBe("PROJECT_A_NOTES")
    expect(await ExtensionFilesystem.read(read, "docs/one.md")).toBe("# One")

    const listing = await ExtensionFilesystem.list(read, ".")
    expect(listing).toContainEqual({ name: "docs", directory: true, link: false })
    expect(listing).toContainEqual({ name: "notes.txt", directory: false, link: false })

    const write = context(projectA, "filesystem.write")
    await ExtensionFilesystem.write(write, { path: "docs/two.md", content: "# Two" })
    expect(readFileSync(path.join(projectA, "docs", "two.md"), "utf8")).toBe("# Two")
  })

  test("refuses traversal, absolute, drive, UNC, device and alternate-stream names", async () => {
    const read = context(projectA, "filesystem.read")

    for (const value of [
      "../outside.txt",
      "docs/../../outside.txt",
      "/etc/passwd",
      "C:\\Windows\\win.ini",
      "\\\\server\\share\\file.txt",
      "//server/share/file.txt",
      "notes.txt:secret",
      "NUL",
      "con.txt",
      "COM1",
      "docs\\..\\..\\escape.txt",
      "",
      "docs/\u0000.txt",
    ]) {
      await expect(ExtensionFilesystem.read(read, value)).rejects.toThrow(/invalidPath/i)
    }

    const write = context(projectA, "filesystem.write")
    await expect(ExtensionFilesystem.write(write, { path: "../escape.txt", content: "x" })).rejects.toThrow(
      /invalidPath/i,
    )
    await expect(ExtensionFilesystem.write(write, { path: "COM1", content: "x" })).rejects.toThrow(/invalidPath/i)
  })

  test("refuses a symlinked file and a junctioned directory escaping the project", async () => {
    writeFileSync(path.join(projectB, "secret.txt"), "PROJECT_B_SECRET")
    const read = context(projectA, "filesystem.read")

    const link = path.join(projectA, "to-b.txt")
    const junction = path.join(projectA, "to-b")
    let linkMade = false
    let junctionMade = false

    try {
      symlinkSync(path.join(projectB, "secret.txt"), link, "file")
      linked.push(link)
      linkMade = true
    } catch {
      // Creating a file symlink can require a privilege this host does not grant.
    }

    try {
      symlinkSync(projectB, junction, win ? "junction" : "dir")
      linked.push(junction)
      junctionMade = true
    } catch {
      // A host without symlink support still gets the traversal rules above.
    }

    if (linkMade) await expect(ExtensionFilesystem.read(read, "to-b.txt")).rejects.toThrow(/invalidPath/i)

    if (junctionMade) await expect(ExtensionFilesystem.read(read, "to-b/secret.txt")).rejects.toThrow(/invalidPath/i)

    expect(linkMade || junctionMade).toBe(true)
  })

  test("refuses an access with no project, no declaration or no live grant", async () => {
    await expect(ExtensionFilesystem.read(context(undefined, "filesystem.read"), "notes.txt")).rejects.toThrow()
    await expect(ExtensionFilesystem.read(context(projectA), "notes.txt")).rejects.toThrow()
    await expect(ExtensionFilesystem.read(context(projectA, "filesystem.write"), "notes.txt")).rejects.toThrow()
  })

  test("refuses the next access after the grant is revoked mid-invocation", async () => {
    let live = true
    const read = context(projectA, "filesystem.read", () => live)

    expect(await ExtensionFilesystem.read(read, "notes.txt")).toBe("PROJECT_A_NOTES")

    live = false
    await expect(ExtensionFilesystem.read(read, "notes.txt")).rejects.toThrow()

    live = true
    expect(await ExtensionFilesystem.read(read, "notes.txt")).toBe("PROJECT_A_NOTES")
  })

  test("refuses an invocation past its deadline", async () => {
    const expired = ExecutionContext.create({
      extension: { id: "fixture.extension", version: "1.0.0", installation: "1.0.0" },
      project: { id: "project-a", root: projectA },
      invocationID: randomUUID(),
      declared: ["filesystem.read"],
      granted: ["filesystem.read"],
      signal: new AbortController().signal,
      verify: () => true,
      at: Date.now() - ExecutionContext.lifetime - 1_000,
    })

    await expect(ExtensionFilesystem.read(expired, "notes.txt")).rejects.toThrow(/expired/i)
  })

  test("deletion needs its own capability and stays inside the root", async () => {
    writeFileSync(path.join(projectA, "remove-me.txt"), "x")

    await expect(ExtensionFilesystem.remove(context(projectA, "filesystem.read"), "remove-me.txt")).rejects.toThrow()
    await expect(ExtensionFilesystem.remove(context(projectA, "filesystem.delete"), "../notes.txt")).rejects.toThrow(
      /invalidPath/i,
    )

    expect(await ExtensionFilesystem.remove(context(projectA, "filesystem.delete"), "remove-me.txt")).toBe(true)
    expect(ExtensionFilesystem.read(context(projectA, "filesystem.read"), "remove-me.txt")).rejects.toThrow()
  })

  test("a missing file and a missing project are reported, not guessed", async () => {
    await expect(ExtensionFilesystem.read(context(projectA, "filesystem.read"), "absent.txt")).rejects.toThrow()

    const missing = context(path.join(projectA, "absent-root"), "filesystem.read")
    await expect(ExtensionFilesystem.read(missing, "notes.txt")).rejects.toThrow(/projectNotFound/i)
  })
})
