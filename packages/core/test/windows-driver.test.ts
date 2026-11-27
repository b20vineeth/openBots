import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { FilesystemIsolation } from "../src/filesystem/isolation.js"
import { WindowsSandboxDriver } from "../src/filesystem/windows-driver.js"
import { ProcessBudget } from "../src/process/budget.js"

const launcher = join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const available = process.platform === "win32" && existsSync(launcher) && existsSync(launcher + ".manifest.json")

// Verification is the driver's own gate. A host whose code-integrity policy refuses the unsigned
// artifact cannot exercise confinement, so the suite reports that instead of pretending a confined
// run happened.
const verification = available ? await WindowsSandboxDriver.verify({ launcherPath: launcher }) : undefined
const confined = verification?.enforced === true

describe.skipIf(!confined)("windows sandbox driver", () => {
  test("verifies the packaged launcher through a real allow/deny self-test", async () => {
    WindowsSandboxDriver.reset()
    const verification = await WindowsSandboxDriver.verify({ launcherPath: launcher })
    expect(verification.enforced).toBe(true)
    if (!verification.enforced) return
    expect(verification.capabilities.memoryLimit).toBe(true)
    expect(verification.protocolVersion).toBe(2)

    const status = FilesystemIsolation.probe()
    expect(status.enforced).toBe(true)
    if (!status.enforced) return
    expect(status.driver).toBe("windows-appcontainer")
    expect(status.unsupported).toContain("cpuRate")
  }, 90_000)

  test("accepts required isolation only when the verified capabilities cover it", async () => {
    await WindowsSandboxDriver.verify({ launcherPath: launcher })
    const allowed = ProcessBudget.validate({
      category: "shell",
      isolation: "required",
      requires: { memoryLimit: true, activeProcessLimit: true, timeout: true, cancellation: true },
    })
    expect(allowed.effect).toBe("allow")

    const denied = ProcessBudget.validate({
      category: "shell",
      isolation: "required",
      requires: { cpuRate: true },
    })
    expect(denied.effect).toBe("deny")
    if (denied.effect === "deny") expect(denied.reason).toBe("isolation_capability_missing")
  }, 90_000)

  test("fails closed when the launcher is missing", async () => {
    WindowsSandboxDriver.reset()
    const verification = await WindowsSandboxDriver.verify({ launcherPath: join(tmpdir(), "absent-launcher.exe") })
    expect(verification.enforced).toBe(false)
    expect(FilesystemIsolation.probe().enforced).toBe(false)
    const decision = ProcessBudget.validate({ category: "shell", isolation: "required" })
    expect(decision.effect).toBe("deny")
    if (decision.effect === "deny") expect(decision.reason).toBe("isolation_unsupported")
  })

  test("fails closed when the executable does not match the manifest hash", async () => {
    WindowsSandboxDriver.reset()
    const directory = await mkdtemp(join(tmpdir(), "openbots-driver-"))
    try {
      const copy = join(directory, "openbots-sandbox.exe")
      await copyFile(launcher, copy)
      await writeFile(
        copy + ".manifest.json",
        JSON.stringify({ version: "0.1.0", protocolVersion: 2, sha256: "0".repeat(64) }),
      )
      const verification = await WindowsSandboxDriver.verify({ launcherPath: copy })
      expect(verification.enforced).toBe(false)
      if (!verification.enforced) expect(verification.reason).toBe("hash_mismatch")
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }, 90_000)
})

describe.skipIf(!available || confined)("windows sandbox driver blocked by Windows security", () => {
  test("names the refusal and keeps every required isolation denied", () => {
    if (verification === undefined || verification.enforced) return
    expect(verification.reason.startsWith("launcher_blocked")).toBe(true)
    expect(FilesystemIsolation.probe().enforced).toBe(false)

    const decision = ProcessBudget.validate({ category: "shell", isolation: "required" })
    expect(decision.effect).toBe("deny")
    if (decision.effect === "deny") expect(decision.reason).toBe("isolation_unsupported")
  })
})

describe("windows sandbox launcher discovery and failure classification", () => {
  test("looks for the launcher beside the running executable first", () => {
    // `extraFiles` places it there in a packaged app, so this order is a packaging contract.
    expect(WindowsSandboxDriver.launcherCandidates()[0]).toBe(join(dirname(process.execPath), "openbots-sandbox.exe"))
  })

  test("names a refusal with its code instead of leaking a raw libuv error", () => {
    // The code is part of the reason: a permission failure and an unexplained refusal need different
    // advice, and the caller cannot tell them apart from one collapsed string.
    for (const code of ["EACCES", "EPERM", "EUNKNOWN"])
      expect(WindowsSandboxDriver.spawnFailureReason(Object.assign(new Error("spawn failed"), { code }))).toBe(
        `launcher_blocked:${code}`,
      )

    expect(
      WindowsSandboxDriver.spawnFailureReason(Object.assign(new Error("spawn failed"), { code: "ENOENT" })),
    ).toBe("launcher_missing")
    expect(WindowsSandboxDriver.spawnFailureReason(new Error("launcher_timeout"))).toBe("launcher_timeout")
    expect(WindowsSandboxDriver.spawnFailureReason(new Error("unexpected"))).toBe("self_test_error")
    expect(WindowsSandboxDriver.spawnFailureReason("not an error")).toBe("self_test_error")
  })
})
