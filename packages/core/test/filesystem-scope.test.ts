import { afterEach, describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Effect } from "effect"
import { FilesystemScope } from "@openbots/core/filesystem/scope"
import { FilesystemIsolation } from "@openbots/core/filesystem/isolation"

const created: string[] = []
const machine = process.platform === "win32"

const tmp = async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), "openbots-scope-"))
  created.push(directory)
  return directory
}

afterEach(async () => {
  for (const directory of created.splice(0)) await fs.rm(directory, { recursive: true, force: true }).catch(() => {})
})

const canonical = async (file: string) => fs.realpath(file).catch(() => path.resolve(file))

const evaluate = async (file: string, capability: FilesystemScope.Capability, scope: FilesystemScope.Scope) =>
  FilesystemScope.evaluate({ target: { canonical: await canonical(file) }, capability, scope })

const scope = (roots: readonly string[], options: { external?: readonly string[]; temp?: string; readOnly?: boolean } = {}) =>
  FilesystemScope.projectScope({ directories: roots, ...options })

describe("filesystem scope", () => {
  test("allows a read and a write inside the workspace", async () => {
    const workspace = await tmp()
    const file = path.join(workspace, "src", "index.ts")
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, "")
    expect(await evaluate(file, "filesystem.read", scope([workspace]))).toEqual({ effect: "allow" })
    expect(await evaluate(file, "filesystem.write", scope([workspace]))).toEqual({ effect: "allow" })
  })

  test("denies a read and a write outside the workspace", async () => {
    const workspace = await tmp()
    const elsewhere = await tmp()
    const file = path.join(elsewhere, "secrets.txt")
    await fs.writeFile(file, "x")
    expect(await evaluate(file, "filesystem.read", scope([workspace]))).toMatchObject({
      effect: "deny",
      reason: "outside_scope",
    })
    expect(await evaluate(file, "filesystem.write", scope([workspace]))).toMatchObject({
      effect: "deny",
      reason: "outside_scope",
    })
  })

  test("denies another project's workspace", async () => {
    const project = await tmp()
    const other = await tmp()
    const file = path.join(other, "README.md")
    await fs.writeFile(file, "")
    expect(await evaluate(file, "filesystem.read", scope([project]))).toMatchObject({ reason: "outside_scope" })
  })

  test("denies parent-directory traversal out of the workspace", async () => {
    const workspace = await tmp()
    const outside = path.join(workspace, "..", `${path.basename(workspace)}-secret`, "file")
    expect(await evaluate(outside, "filesystem.write", scope([workspace]))).toMatchObject({ reason: "outside_scope" })
  })

  test("denies a symlink that points outside the workspace", async () => {
    const workspace = await tmp()
    const outside = await tmp()
    await fs.writeFile(path.join(outside, "secret.txt"), "secret")
    const link = path.join(workspace, "link.txt")
    await fs.symlink(path.join(outside, "secret.txt"), link)
    // The canonical target is the file the link reaches, not the link's name inside the workspace.
    expect(await canonical(link)).toBe(await canonical(path.join(outside, "secret.txt")))
    expect(await evaluate(link, "filesystem.read", scope([workspace]))).toMatchObject({ reason: "outside_scope" })
  })

  test("denies a directory symlink or junction that points outside the workspace", async () => {
    const workspace = await tmp()
    const outside = await tmp()
    await fs.writeFile(path.join(outside, "secret.txt"), "secret")
    const link = path.join(workspace, "escape")
    await fs.symlink(outside, link, machine ? "junction" : "dir")
    expect(await evaluate(path.join(link, "secret.txt"), "filesystem.write", scope([workspace]))).toMatchObject({
      reason: "outside_scope",
    })
  })

  test("treats a nonexistent write target as the path it would create", async () => {
    const workspace = await tmp()
    const file = path.join(workspace, "new", "file.txt")
    expect(await evaluate(file, "filesystem.write", scope([workspace]))).toEqual({ effect: "allow" })
  })

  test("normalizes Windows path case for containment", async () => {
    const workspace = await tmp()
    const file = path.join(workspace, "File.txt")
    const variant = machine ? file.toUpperCase() : file
    expect(await evaluate(variant, "filesystem.read", scope([workspace]))).toEqual({ effect: "allow" })
  })

  test("denies a UNC or drive path outside the workspace", async () => {
    const workspace = await tmp()
    const unc = machine ? "\\\\server\\share\\file.txt" : "/mnt/share/file.txt"
    expect(await evaluate(unc, "filesystem.read", scope([workspace]))).toMatchObject({ reason: "outside_scope" })
    const drive = machine ? "D:\\data\\file.txt" : "/data/file.txt"
    expect(await evaluate(drive, "filesystem.write", scope([workspace]))).toMatchObject({ reason: "outside_scope" })
  })

  test("refuses writes and deletes in a read-only project but keeps reads", async () => {
    const workspace = await tmp()
    const file = path.join(workspace, "README.md")
    await fs.writeFile(file, "")
    const readOnly = scope([workspace], { readOnly: true })
    expect(await evaluate(file, "filesystem.read", readOnly)).toEqual({ effect: "allow" })
    expect(await evaluate(file, "filesystem.write", readOnly)).toMatchObject({ reason: "read_only" })
    expect(await evaluate(file, "filesystem.delete", readOnly)).toMatchObject({ reason: "read_only" })
  })

  test("requires scope for a delete outside the workspace", async () => {
    const workspace = await tmp()
    const outside = await tmp()
    const file = path.join(outside, "gone.txt")
    await fs.writeFile(file, "")
    expect(await evaluate(file, "filesystem.delete", scope([workspace]))).toMatchObject({ reason: "outside_scope" })
  })

  test("allows an approved external directory without widening the project", async () => {
    const workspace = await tmp()
    const external = await tmp()
    const inside = path.join(workspace, "a.txt")
    const approved = path.join(external, "b.txt")
    await fs.writeFile(inside, "")
    await fs.writeFile(approved, "")
    const approvedScope = scope([workspace], { external: [external] })
    expect(await evaluate(approved, "filesystem.write", approvedScope)).toEqual({ effect: "allow" })
    expect(await evaluate(inside, "filesystem.write", approvedScope)).toEqual({ effect: "allow" })

    const unapproved = scope([workspace])
    expect(await evaluate(approved, "filesystem.write", unapproved)).toMatchObject({ reason: "outside_scope" })
  })

  test("allows only the execution's own temporary directory", async () => {
    const workspace = await tmp()
    const execution = await tmp()
    const other = await tmp()
    const own = path.join(execution, "scratch.txt")
    const foreign = path.join(other, "scratch.txt")
    const withTemp = scope([workspace], { temp: execution })
    expect(await evaluate(own, "filesystem.write", withTemp)).toEqual({ effect: "allow" })
    expect(await evaluate(foreign, "filesystem.write", withTemp)).toMatchObject({ reason: "outside_scope" })
    expect(await evaluate(own, "filesystem.write", scope([workspace]))).toMatchObject({ reason: "outside_scope" })
  })

  test("refuses a protected credential directory even inside an approved root", async () => {
    const home = await tmp()
    const workspace = await tmp()
    const ssh = path.join(home, ".ssh")
    await fs.mkdir(ssh, { recursive: true })
    const key = path.join(ssh, "id_ed25519")
    await fs.writeFile(key, "")
    const decision = FilesystemScope.evaluate({
      target: { canonical: key },
      capability: "filesystem.read",
      scope: scope([workspace, home]),
      home,
      data: path.join(home, ".data"),
    })
    expect(decision).toMatchObject({ effect: "deny", reason: "protected_directory" })
    expect(FilesystemScope.protectedDirectory(path.join(home, ".aws", "credentials"), home, path.join(home, ".data"))).toBe(
      path.join(home, ".aws"),
    )
  })

  test("refuses an operation with no scope at all", () => {
    expect(
      FilesystemScope.evaluate({ target: { canonical: path.resolve("/tmp/x") }, capability: "filesystem.read", scope: scope([]) }),
    ).toMatchObject({ effect: "deny", reason: "missing_scope" })
  })

  test("refuses a capability this build does not recognize", () => {
    expect(
      FilesystemScope.evaluate({
        target: { canonical: path.resolve("/tmp/x") },
        capability: "filesystem.admin" as unknown as FilesystemScope.Capability,
        scope: scope(["/tmp"]),
      }),
    ).toMatchObject({ effect: "deny", reason: "unsupported_capability" })
  })
})

describe("process confinement status", () => {
  // A provisioned launcher legitimately verifies on Windows, so this asserts the invariant that holds on every
  // host: enforcement is claimed only with a real driver, and a refusal always names the reason.
  test("reports the isolation driver honestly on this platform", () => {
    const status = FilesystemIsolation.probe()
    expect(status.platform).toBe(process.platform)
    if (!status.enforced) {
      expect(status.driver).toBe("none")
      expect(status.reason.length).toBeGreaterThan(0)
      return
    }
    expect(status.driver).not.toBe("none")
    expect(status.launcherPath.length).toBeGreaterThan(0)
    expect(status.protocolVersion).toBeGreaterThan(0)
  })

  // Fails closed exactly when confinement is unavailable: the outcome must agree with what the probe reports,
  // and a success must carry the verified enforcement it claims.
  test("allows verified confinement and fails closed without it", async () => {
    const status = FilesystemIsolation.probe()
    const result = await Effect.runPromise(Effect.exit(FilesystemIsolation.require))
    expect(result._tag).toBe(status.enforced ? "Success" : "Failure")
    if (result._tag === "Success") expect(result.value.enforced).toBe(true)
  })
})
