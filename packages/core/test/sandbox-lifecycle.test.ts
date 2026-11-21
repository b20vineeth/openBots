import { describe, expect, test } from "bun:test"
import { copyFile, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SandboxManifest } from "../src/filesystem/sandbox-manifest.js"
import { SandboxHealth } from "../src/sandbox/health.js"
import { ProcessIdentity } from "../src/sandbox/process-identity.js"
import { SandboxRegistry, type Workload } from "../src/sandbox/registry.js"

/**
 * Startup verification and recovery. These cases run the real launcher where it exists and use
 * injected truth for the registry's OS calls, so recovery decisions are tested without killing
 * anything the test did not start. The PID-identity case starts one child and cleans it up.
 */

const launcher = join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const windows = process.platform === "win32"

function workload(overrides: Partial<Workload> = {}): Workload {
  return {
    executionId: "exec-1",
    projectID: "project-1",
    sandboxID: "sandbox-1",
    driver: "windows-appcontainer",
    pid: 4242,
    processStartedAt: "2026-01-01T00:00:00.0000000Z",
    startedAt: 1,
    state: "running",
    updatedAt: 1,
    ...overrides,
  }
}

describe.skipIf(!windows)("sandbox startup health", () => {
  test("reports verified only when the real launcher enforces every mandatory capability", async () => {
    SandboxHealth.reset()
    const health = await SandboxHealth.verify()
    if (!(await Bun.file(launcher).exists())) return
    expect(health.state).toBe("verified")
    expect(health.driver).toBe("windows-appcontainer")
    expect(health.failed).toEqual([])
    expect(health.capabilities?.networkDeny).toBe(true)
    expect(SandboxHealth.ready()).toBe(true)
  })

  test("reports unavailable and blocks execution when the launcher is missing", async () => {
    SandboxHealth.reset()
    const health = await SandboxHealth.verify({ launcherPath: join(tmpdir(), "absent-launcher.exe") })
    expect(health.state).toBe("unavailable")
    expect(health.failed).toContain("filesystem")
    expect(SandboxHealth.ready()).toBe(false)
  })

  test("an artifact built from different source is refused as stale", async () => {
    SandboxHealth.reset()
    if (!(await Bun.file(launcher).exists())) return
    const directory = await mkdtemp(join(tmpdir(), "openbots-stale-"))
    try {
      const copy = join(directory, "openbots-sandbox.exe")
      await copyFile(launcher, copy)
      // Intact bytes, but the manifest names another source revision: this is what a worktree that
      // never rebuilt its launcher presents, and it must not verify.
      await writeFile(
        copy + ".manifest.json",
        JSON.stringify({
          version: "0.0.0",
          protocolVersion: 2,
          sha256: SandboxManifest.sha256(await readFile(copy)),
          sourceDigest: "0".repeat(64),
        }),
      )
      const health = await SandboxHealth.verify({ launcherPath: copy })
      expect(health.state).toBe("unavailable")
      expect(SandboxHealth.ready()).toBe(false)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("a tampered launcher invalidates a previous success instead of reusing it", async () => {
    SandboxHealth.reset()
    const good = await SandboxHealth.verify()
    if (!(await Bun.file(launcher).exists()) || !good.capabilities) return
    expect(SandboxHealth.ready()).toBe(true)

    const directory = await mkdtemp(join(tmpdir(), "openbots-health-"))
    try {
      const copy = join(directory, "openbots-sandbox.exe")
      await copyFile(launcher, copy)
      await writeFile(copy + ".manifest.json", JSON.stringify({ version: "0.0.0", protocolVersion: 2, sha256: "0".repeat(64) }))
      const health = await SandboxHealth.verify({ launcherPath: copy })
      expect(health.state).toBe("unavailable")
      expect(SandboxHealth.ready()).toBe(false)
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })
})

describe("sandbox workload registry", () => {
  test("records, transitions and prunes persisted workloads", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbots-registry-"))
    const file = join(directory, "workloads.json")
    try {
      SandboxRegistry.record(file, workload())
      expect(SandboxRegistry.load(file).map((entry) => entry.state)).toEqual(["running"])
      const moved = SandboxRegistry.transition(file, "exec-1", "cleanup-pending")
      expect(moved?.state).toBe("cleanup-pending")
      SandboxRegistry.transition(file, "exec-1", "terminated", "completed")
      expect(SandboxRegistry.load(file).map((entry) => entry.state)).toEqual(["terminated"])
      expect(SandboxRegistry.prune(file)).toBe(1)
      expect(SandboxRegistry.load(file)).toEqual([])
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("treats an unreadable registry as empty rather than authorizing anything", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbots-registry-"))
    const file = join(directory, "workloads.json")
    try {
      await writeFile(file, "{ not json")
      expect(SandboxRegistry.load(file)).toEqual([])
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("terminates a live workload only when the OS identity still matches", async () => {
    const directory = await mkdtemp(join(tmpdir(), "openbots-registry-"))
    const file = join(directory, "workloads.json")
    try {
      SandboxRegistry.record(file, workload({ executionId: "matched" }))
      SandboxRegistry.record(file, workload({ executionId: "reused", pid: 4243 }))
      SandboxRegistry.record(file, workload({ executionId: "gone", pid: 4244 }))
      SandboxRegistry.record(file, workload({ executionId: "no-pid", pid: undefined }))
      const terminated: number[] = []
      const recovery = SandboxRegistry.reconcile({
        file,
        alive: (pid) => pid !== 4244,
        matches: (pid, startedAt) => pid === 4242 && startedAt === "2026-01-01T00:00:00.0000000Z",
        terminate: (pid) => terminated.push(pid),
      })
      expect(terminated).toEqual([4242])
      expect(recovery.terminated).toEqual(["matched"])
      expect(recovery.reused).toEqual(["reused"])
      expect(recovery.abandoned).toEqual(["gone", "no-pid"])
      const states = SandboxRegistry.load(file).map((entry) => [entry.executionId, entry.state])
      expect(states).toEqual([
        ["matched", "terminated"],
        ["reused", "failed"],
        ["gone", "failed"],
        ["no-pid", "failed"],
      ])
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  })

  test("reads a real process identity and rejects a different one for the same PID", async () => {
    const child = Bun.spawn(["bun", "-e", "setTimeout(() => {}, 60000)"], { stdout: "ignore", stderr: "ignore" })
    try {
      const pid = child.pid
      const recorded = ProcessIdentity.startTime(pid)
      expect(recorded).toBeDefined()
      expect(ProcessIdentity.alive(pid)).toBe(true)
      expect(ProcessIdentity.matches(pid, recorded)).toBe(true)
      expect(ProcessIdentity.matches(pid, "2000-01-01T00:00:00.000Z")).toBe(false)
    } finally {
      child.kill()
    }
  }, 30_000)
})
