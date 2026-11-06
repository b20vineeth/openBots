import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { copyFile, mkdtemp, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { FilesystemIsolation } from "../src/filesystem/isolation.js"
import { WindowsSandboxDriver } from "../src/filesystem/windows-driver.js"
import { ProcessBudget } from "../src/process/budget.js"

const launcher = join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const available = process.platform === "win32" && existsSync(launcher) && existsSync(launcher + ".manifest.json")

describe.skipIf(!available)("windows sandbox driver", () => {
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
