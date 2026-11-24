import { afterAll, describe, expect, test } from "bun:test"
import { randomUUID } from "node:crypto"
import { existsSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { ExecutionContext } from "../execution-context.js"
import { ExtensionFilesystem } from "./filesystem.js"
import { create } from "./runtime.js"

const win = process.platform === "win32"
const root = path.resolve(import.meta.dir, "../../../../../..")
const launcher = path.join(root, "packages/core/native/windows-sandbox/bin/openbots-sandbox.exe")
const electron = path.join(root, "packages/desktop/node_modules/electron/dist/electron.exe")
const executable = existsSync(electron) ? electron : process.execPath

const bundle = String.raw`
module.exports.default = function (ctx) {
  ctx.register("echo", async function (input, current) {
    return { id: current.id, version: current.version, input, secret: process.env.OPENBOTS_TEST_SECRET || null }
  })
  ctx.register("read", async function (input, current) {
    return await current.filesystem.read(input.path)
  })
  ctx.register("write", async function (input, current) {
    return await current.filesystem.write(input.path, input.content)
  })
  ctx.register("host_read", async function (input) {
    return process.getBuiltinModule("fs").readFileSync(input.path, "utf8")
  })
}
`

const projectA = win ? mkdtempSync(path.join(tmpdir(), "openbots-ext-a-")) : ""
const projectB = win ? mkdtempSync(path.join(tmpdir(), "openbots-ext-b-")) : ""

afterAll(() => {
  if (!win) return
  rmSync(projectA, { recursive: true, force: true })
  rmSync(projectB, { recursive: true, force: true })
})

function context(project: string | undefined, permission?: string) {
  const controller = new AbortController()
  const declared = permission === undefined ? [] : [permission]

  return ExecutionContext.create({
    extension: { id: "test.extension", version: "1.0.0", installation: "1.0.0" },
    ...(project === undefined ? {} : { project: { id: path.basename(project), root: project } }),
    invocationID: randomUUID(),
    declared,
    granted: declared,
    signal: controller.signal,
    verify: (value) => value === permission,
  })
}

const operations = {
  async call(current: ExecutionContext.Context, method: string, params: unknown) {
    const input = params as { readonly path?: unknown }

    if (method === "filesystem.read") return ExtensionFilesystem.read(current, input.path)
    if (method === "filesystem.write") return ExtensionFilesystem.write(current, params)
    if (method === "filesystem.delete") return ExtensionFilesystem.remove(current, input.path)
    if (method === "filesystem.list") return ExtensionFilesystem.list(current, input.path)
    if (method === "project.info") return ExtensionFilesystem.project(current)
    if (method === "log.write") return true

    throw new Error(`Unsupported operation: ${method}`)
  },
}

describe.skipIf(!win)("extension filesystem path rules", () => {
  test("refuses absolute, drive-qualified, UNC and traversal paths before touching disk", async () => {
    const a = context(projectA, "filesystem.read")

    for (const value of ["C:\\Windows\\win.ini", "\\\\server\\share\\file.txt", "../outside.txt", "/etc/passwd"]) {
      await expect(ExtensionFilesystem.read(a, value)).rejects.toThrow(/invalidPath/i)
    }
  })
})

describe.skipIf(!win || !existsSync(launcher))("isolated extension runtime", () => {
  test("fails closed when no verified launcher exists", async () => {
    await expect(
      create({ launcher: path.join(tmpdir(), `missing-openbots-sandbox-${randomUUID()}.exe`), operations }),
    ).rejects.toThrow(/not installed|manifest/i)
  })

  test("runs a bundle in AppContainer and enforces the project and host boundaries", async () => {
    writeFileSync(path.join(projectA, "a.txt"), "PROJECT_A")
    writeFileSync(path.join(projectB, "b.txt"), "PROJECT_B")
    const secret = path.join(tmpdir(), `openbots-host-secret-${randomUUID()}.txt`)
    writeFileSync(secret, "HOST_SECRET")

    const runtime = await create({ launcher, executable, operations })
    expect(runtime.status.available).toBe(true)

    const activation = context(undefined)
    await runtime.start({ id: "test.extension", version: "1.0.0", bundle }, activation)

    const a = context(projectA, "filesystem.read")
    const echo = await runtime.invoke({ id: "test.extension", version: "1.0.0" }, "echo", { value: 7 }, a)
    expect(echo).toEqual({ id: "test.extension", version: "1.0.0", input: { value: 7 }, secret: null })

    expect(await runtime.invoke({ id: "test.extension", version: "1.0.0" }, "read", { path: "a.txt" }, a)).toBe(
      "PROJECT_A",
    )

    // The same extension, running under Project B's context, cannot read Project A.
    const b = context(projectB, "filesystem.read")
    await expect(
      runtime.invoke({ id: "test.extension", version: "1.0.0" }, "read", { path: "../" + path.basename(projectA) + "/a.txt" }, b),
    ).rejects.toThrow()

    // A missing grant is refused before any path is resolved.
    const ungranted = context(projectA)
    await expect(
      runtime.invoke({ id: "test.extension", version: "1.0.0" }, "read", { path: "a.txt" }, ungranted),
    ).rejects.toThrow(/not approved/i)

    // An authorized write succeeds; the untrusted process itself still cannot read the host secret.
    const writer = context(projectA, "filesystem.write")
    await runtime.invoke({ id: "test.extension", version: "1.0.0" }, "write", { path: "new.txt", content: "WRITTEN" }, writer)
    expect(readFileSync(path.join(projectA, "new.txt"), "utf8")).toBe("WRITTEN")

    await expect(
      runtime.invoke({ id: "test.extension", version: "1.0.0" }, "host_read", { path: secret }, a),
    ).rejects.toThrow(/EPERM|access is denied/i)

    // A junction inside the project that points at another project is refused even for a read grant.
    const junction = path.join(projectA, "to-b")
    try {
      symlinkSync(projectB, junction, "junction")
      await expect(
        runtime.invoke({ id: "test.extension", version: "1.0.0" }, "read", { path: "to-b/b.txt" }, a),
      ).rejects.toThrow(/invalidPath|refused/i)
    } finally {
      rmSync(junction, { recursive: true, force: true })
      rmSync(secret, { force: true })
    }

    await runtime.stop()
    expect(runtime.running()).toBe(false)
  }, 120_000)
})
