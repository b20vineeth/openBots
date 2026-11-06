import { describe, expect, test } from "bun:test"
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises"
import { readFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { MacosVmDriver } from "../src/filesystem/macos-vm.js"

/**
 * These cases cover the portable half of the macOS driver: artifact and guest-image pinning,
 * policy translation, and fail-closed behaviour. They are NOT macOS confinement evidence - no case
 * here executes a command inside a guest, and none can run without macOS hardware.
 */

async function workspace() {
  return mkdtemp(join(tmpdir(), "openbots-macos-vm-"))
}

async function helperWithManifest(directory: string, manifest: Record<string, unknown>) {
  const helper = join(directory, "openbots-vm-helper")
  await writeFile(helper, "not a real helper\n")
  await writeFile(helper + ".manifest.json", JSON.stringify(manifest))
  return helper
}

function digest(path: string) {
  return new Bun.CryptoHasher("sha256").update(readFileSync(path)).digest("hex")
}

function execution(directory: string, overrides: Partial<Parameters<typeof MacosVmDriver.prepare>[0]> = {}) {
  return MacosVmDriver.prepare({
    executionId: "exec-1",
    projectID: "project-1",
    helperPath: join(directory, "helper"),
    root: { path: directory, mode: "read-write" },
    executable: join(directory, "script.sh"),
    arguments: ["--flag"],
    workingDirectory: directory,
    timeoutMs: 5_000,
    tempDirectory: directory,
    ...overrides,
  })
}

describe("macos vm driver", () => {
  test("reports nothing before verification", () => {
    MacosVmDriver.reset()
    expect(MacosVmDriver.current()).toBeUndefined()
    expect(MacosVmDriver.reason()).toContain("reset")
  })

  test("fails closed when the helper is missing", async () => {
    MacosVmDriver.reset()
    const verification = await MacosVmDriver.verify({ helperPath: join(tmpdir(), "absent-vm-helper") })
    expect(verification.enforced).toBe(false)
    if (!verification.enforced) expect(verification.reason).toBe("helper_missing")
  })

  test("refuses a helper whose bytes do not match its manifest", async () => {
    const directory = await workspace()
    try {
      const helper = await helperWithManifest(directory, {
        version: "0.1.0",
        protocolVersion: 1,
        sha256: "0".repeat(64),
        guestImageSha256: "1".repeat(64),
      })
      const verification = await MacosVmDriver.verify({ helperPath: helper })
      expect(verification.enforced).toBe(false)
      if (!verification.enforced) expect(verification.reason).toBe("hash_mismatch")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("refuses a helper whose guest image is not pinned", async () => {
    const directory = await workspace()
    try {
      const helper = await helperWithManifest(directory, { version: "0.1.0", protocolVersion: 1 })
      await writeFile(helper + ".manifest.json", JSON.stringify({ protocolVersion: 1, sha256: digest(helper) }))
      const verification = await MacosVmDriver.verify({ helperPath: helper })
      expect(verification.enforced).toBe(false)
      if (!verification.enforced) expect(verification.reason).toBe("guest_image_unpinned")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("refuses a helper that speaks another protocol", async () => {
    const directory = await workspace()
    try {
      const helper = await helperWithManifest(directory, {
        version: "0.1.0",
        protocolVersion: 2,
        sha256: "0".repeat(64),
        guestImageSha256: "1".repeat(64),
      })
      const verification = await MacosVmDriver.verify({ helperPath: helper })
      expect(verification.enforced).toBe(false)
      if (!verification.enforced) expect(verification.reason).toBe("protocol_unsupported")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("mounts the project root and translates an in-project executable", async () => {
    const directory = await workspace()
    try {
      await mkdir(join(directory, "scripts"))
      const prepared = execution(directory, { executable: join(directory, "scripts", "run.sh") })
      expect(prepared.ok).toBe(true)
      if (!prepared.ok) return
      const request = prepared.request as {
        mount: { hostPath: string; mode: string }
        command: { executable: string; workingDirectory: string }
        network: string
        environment: Record<string, string>
      }
      expect(request.mount).toEqual({ hostPath: directory, mode: "read-write" })
      expect(request.command.executable).toBe("/project/scripts/run.sh")
      expect(request.command.workingDirectory).toBe("/project")
      // The guest has no route by default; deny is not a policy hint.
      expect(request.network).toBe("deny")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("mounts a read-only policy read-only", async () => {
    const directory = await workspace()
    try {
      const prepared = execution(directory, { root: { path: directory, mode: "read-only" } })
      expect(prepared.ok).toBe(true)
      if (!prepared.ok) return
      expect((prepared.request as { mount: { mode: string } }).mount.mode).toBe("read-only")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("resolves an approved runtime from the guest image", async () => {
    const directory = await workspace()
    try {
      const prepared = execution(directory, { executable: "bun", arguments: ["test"] })
      expect(prepared.ok).toBe(true)
      if (!prepared.ok) return
      expect((prepared.request as { command: { executable: string } }).command.executable).toBe("/usr/local/bin/bun")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("refuses a macOS-native toolchain instead of failing obscurely in the guest", async () => {
    const directory = await workspace()
    try {
      for (const native of ["xcodebuild", "swift", "codesign"]) {
        const prepared = execution(directory, { executable: native })
        expect(prepared.ok).toBe(false)
        if (!prepared.ok) expect(prepared.reason).toBe("native_toolchain_denied")
      }
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("refuses an executable outside the project that the image does not provide", async () => {
    const directory = await workspace()
    try {
      const prepared = execution(directory, { executable: "/opt/homebrew/bin/rg" })
      expect(prepared.ok).toBe(false)
      if (!prepared.ok) expect(prepared.reason).toBe("runtime_not_allowed")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("refuses a working directory or sibling root outside the mounted project", async () => {
    const directory = await workspace()
    try {
      const outside = execution(directory, { workingDirectory: tmpdir() })
      expect(outside.ok).toBe(false)
      if (!outside.ok) expect(outside.reason).toBe("outside_project")

      const sibling = execution(directory, { executable: join(tmpdir(), "openbots-sibling.sh") })
      expect(sibling.ok).toBe(false)
      if (!sibling.ok) expect(sibling.reason).toBe("runtime_not_allowed")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("drops credential-shaped environment rather than passing it into the guest", async () => {
    const directory = await workspace()
    try {
      const prepared = execution(directory, {
        environment: { PATH: "/usr/local/bin", GITHUB_TOKEN: "secret", HOME: "/home/agent", AWS_SECRET_ACCESS_KEY: "x" },
      })
      expect(prepared.ok).toBe(true)
      if (!prepared.ok) return
      const environment = (prepared.request as { environment: Record<string, string> }).environment
      expect(environment["HOME"]).toBe("/home/agent")
      expect(environment["GITHUB_TOKEN"]).toBeUndefined()
      expect(environment["AWS_SECRET_ACCESS_KEY"]).toBeUndefined()
      // PATH is supplied by the guest image, never by the host.
      expect(environment["PATH"]).toBeUndefined()
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("cleans up the capture and cancel files it owns", async () => {
    const directory = await workspace()
    try {
      const prepared = execution(directory)
      expect(prepared.ok).toBe(true)
      if (!prepared.ok) return
      await writeFile(prepared.outputFile, "output")
      await writeFile(prepared.cancelFile, "cancel")
      await MacosVmDriver.cleanup(prepared)
      expect(await Bun.file(prepared.outputFile).exists()).toBe(false)
      expect(await Bun.file(prepared.cancelFile).exists()).toBe(false)
      // Idempotent: a second cleanup is not an error.
      await MacosVmDriver.cleanup(prepared)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})
