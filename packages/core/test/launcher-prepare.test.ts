import { mkdir, mkdtemp, rm, stat, utimes, writeFile } from "node:fs/promises"
import { hostname, tmpdir } from "node:os"
import path from "node:path"
import { describe, expect, test } from "bun:test"
import { acquire, refresh, release } from "../src/sandbox/launcher-lock"
import { classifyLauncherFailure, prepareLauncher } from "../src/sandbox/launcher-prepare"

const verified = { enforced: true as const }
const refused = (reason: string) => ({ enforced: false as const, reason })

/** A verifier that reports the given results in order, so reuse and rebuild are both observable. */
const verifier = (...results: { enforced: boolean; reason?: string }[]) => {
  const calls: number[] = []
  return {
    calls,
    verify: async () => {
      calls.push(calls.length)
      return results[Math.min(calls.length - 1, results.length - 1)]!
    },
  }
}

const build =
  (ok = true, output = "") =>
  async () => ({ ok, output })

const freeLock = { acquire: async () => "acquired" as const, release: async () => {} }
const busyLock = { acquire: async () => "busy" as const, release: async () => {} }

describe("launcher preparation", () => {
  test("reuses an artifact the driver already verifies", async () => {
    const driver = verifier(verified)
    const preparation = await prepareLauncher({
      platform: "win32",
      verify: driver.verify,
      build: async () => {
        throw new Error("a verified artifact must not be rebuilt")
      },
      lock: freeLock,
    })
    expect(preparation).toEqual({ status: "verified", rebuilt: false })
  })

  test("rebuilds a missing launcher and verifies the result", async () => {
    const driver = verifier(refused("launcher_missing"), verified)
    const preparation = await prepareLauncher({
      platform: "win32",
      verify: driver.verify,
      build: build(),
      lock: freeLock,
    })
    expect(preparation).toEqual({ status: "verified", rebuilt: true })
  })

  test("rebuilds a stale, corrupt or mismatched artifact exactly once", async () => {
    for (const reason of ["launcher_stale", "hash_mismatch", "manifest_missing", "manifest_invalid"]) {
      const driver = verifier(refused(reason), verified)
      const preparation = await prepareLauncher({
        platform: "win32",
        verify: driver.verify,
        build: build(),
        lock: freeLock,
      })
      expect(preparation).toEqual({ status: "verified", rebuilt: true })
    }
  })

  test("refuses when the rebuild cannot make the artifact verify", async () => {
    const driver = verifier(refused("launcher_stale"), refused("hash_mismatch"))
    const preparation = await prepareLauncher({
      platform: "win32",
      verify: driver.verify,
      build: build(),
      lock: freeLock,
    })
    expect(preparation.status).toBe("blocked")
    if (preparation.status !== "blocked") return
    expect(preparation.failure.category).toBe("integrity")
    expect(preparation.failure.reason).toBe("hash_mismatch")
    expect(preparation.failure.rebuildable).toBe(true)
  })

  test("reports a build failure without pretending the artifact exists", async () => {
    const driver = verifier(refused("launcher_missing"))
    const preparation = await prepareLauncher({
      platform: "win32",
      verify: driver.verify,
      build: build(false, "csc: no compiler"),
      lock: freeLock,
    })
    expect(preparation.status).toBe("blocked")
    if (preparation.status !== "blocked") return
    expect(preparation.failure.reason).toBe("build_failed")
    expect(preparation.failure.message).toContain("csc: no compiler")
  })

  test("never consumes a partially built artifact when another build holds the lock", async () => {
    const driver = verifier(refused("launcher_stale"), refused("launcher_stale"))
    const preparation = await prepareLauncher({
      platform: "win32",
      verify: driver.verify,
      build: async () => {
        throw new Error("a busy lock must not build")
      },
      lock: busyLock,
      wait: { attempts: 2, delayMs: 0 },
    })
    expect(preparation.status).toBe("blocked")
    if (preparation.status !== "blocked") return
    expect(preparation.failure.rebuildable).toBe(false)
    expect(preparation.failure.message).toContain("holds the lock")
  })

  test("uses the concurrent builder's artifact once it verifies", async () => {
    const driver = verifier(refused("launcher_stale"), verified)
    const preparation = await prepareLauncher({
      platform: "win32",
      verify: driver.verify,
      build: async () => {
        throw new Error("a busy lock must not build")
      },
      lock: busyLock,
      wait: { attempts: 2, delayMs: 0 },
    })
    expect(preparation).toEqual({ status: "verified", rebuilt: false })
  })

  test("does nothing on a platform without a launcher", async () => {
    const preparation = await prepareLauncher({
      platform: "darwin",
      verify: async () => {
        throw new Error("verification must not run off Windows")
      },
      build: build(),
      lock: freeLock,
    })
    expect(preparation.status).toBe("unsupported")
  })
})

describe("launcher failure classification", () => {
  test("names each artifact failure and whether a rebuild can fix it", () => {
    expect(classifyLauncherFailure("launcher_missing").category).toBe("missing")
    expect(classifyLauncherFailure("manifest_missing").category).toBe("manifest")
    expect(classifyLauncherFailure("manifest_invalid").category).toBe("manifest")
    expect(classifyLauncherFailure("hash_mismatch").category).toBe("integrity")
    expect(classifyLauncherFailure("launcher_stale").category).toBe("stale")
    expect(classifyLauncherFailure("protocol_unsupported").category).toBe("protocol")
    expect(classifyLauncherFailure("launcher_timeout").category).toBe("timeout")
    expect(classifyLauncherFailure("self_test_deny_failed").category).toBe("readiness")
    expect(classifyLauncherFailure("stream_ready_unconfirmed").category).toBe("readiness")
    expect(classifyLauncherFailure("not_windows").rebuildable).toBe(false)
  })

  test("separates a permission failure from an unexplained refusal", () => {
    const permission = classifyLauncherFailure("launcher_blocked:EACCES")
    expect(permission.category).toBe("permission")
    expect(permission.message).toContain("EACCES")

    // An unexplained CreateProcess refusal is not evidence of an application-control policy: the message
    // must ask for the operating system's own record instead of asserting one.
    const refused = classifyLauncherFailure("launcher_blocked:EUNKNOWN")
    expect(refused.category).toBe("execution_refused")
    expect(refused.message).toContain("CodeIntegrity")
    expect(refused.message).toContain("before concluding")
  })
})

describe("launcher build lock", () => {
  const withLock = async (body: (lock: string) => Promise<void>) => {
    const directory = await mkdtemp(path.join(tmpdir(), "openbots-launcher-lock-"))
    try {
      await body(path.join(directory, ".build.lock"))
    } finally {
      await rm(directory, { recursive: true, force: true })
    }
  }

  /** Writes a lock owned by the given process and ages it past the compile budget. */
  const foreign = async (lock: string, pid: number) => {
    await mkdir(lock, { recursive: true })
    await writeFile(path.join(lock, "owner.json"), JSON.stringify({ pid, host: hostname(), nonce: "other" }))
    const old = new Date(Date.now() - 30 * 60_000)
    await utimes(lock, old, old)
  }

  test("lets one builder in, then hands over after release", () =>
    withLock(async (lock) => {
      expect(await acquire(lock)).toBe("acquired")
      expect(await acquire(lock)).toBe("busy")
      await release(lock)
      expect(await acquire(lock)).toBe("acquired")
    }))

  test("never takes a lock from a live owner, however long the build runs", () =>
    withLock(async (lock) => {
      expect(await acquire(lock)).toBe("acquired")
      const old = new Date(Date.now() - 30 * 60_000)
      await utimes(lock, old, old)
      // The owner is this process; elapsed time alone is not evidence that it was abandoned.
      expect(await acquire(lock)).toBe("busy")
    }))

  test("keeps its claim fresh so an age-based observer sees a live build", () =>
    withLock(async (lock) => {
      expect(await acquire(lock)).toBe("acquired")
      const old = new Date(Date.now() - 30 * 60_000)
      await utimes(lock, old, old)
      await refresh(lock)
      expect(Date.now() - (await stat(lock)).mtimeMs).toBeLessThan(5_000)
    }))

  test("takes over immediately when the recorded owner has died", () =>
    withLock(async (lock) => {
      await foreign(lock, 0x7ffffffe)
      expect(await acquire(lock)).toBe("acquired")
    }))

  test("waits out the compile budget for a lock that names no owner", () =>
    withLock(async (lock) => {
      await mkdir(lock, { recursive: true })
      expect(await acquire(lock)).toBe("busy")
      const old = new Date(Date.now() - 30 * 60_000)
      await utimes(lock, old, old)
      expect(await acquire(lock)).toBe("acquired")
    }))

  test("does not remove a lock another process took over", () =>
    withLock(async (lock) => {
      expect(await acquire(lock)).toBe("acquired")
      await writeFile(path.join(lock, "owner.json"), JSON.stringify({ pid: process.pid, host: hostname(), nonce: "other" }))
      await release(lock)
      expect((await stat(lock)).isDirectory()).toBe(true)
    }))
})
