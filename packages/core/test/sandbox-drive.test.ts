import { describe, expect, test } from "bun:test"
import { existsSync, readFileSync, utimesSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import { join } from "node:path"
import { SandboxDrive } from "../src/shell/drive.js"

/**
 * The substituted-drive lifecycle, exercised against an in-memory drive table.
 *
 * The rules under test are the ones that made the host leak drives: a letter is never taken from
 * another owner, a mapping is released only by the execution that made it, a mapping left by a dead
 * process is reclaimed, and a live directory is never touched.
 */

const host = () => {
  const table = new Map<string, string>()
  return {
    table,
    list: () => [...table].map(([drive, target]) => ({ drive, target })),
    map: (drive: string, directory: string) => {
      if (table.has(drive)) return false
      table.set(drive, directory)
      return true
    },
    unmap: (drive: string) => {
      table.delete(drive)
    },
    verify: (drive: string, directory: string) =>
      table.get(drive)?.toLowerCase().replace(/[\\/]+$/, "") === directory.toLowerCase().replace(/[\\/]+$/, ""),
  }
}

const withLedger = async <A>(body: (ledger: string) => Promise<A>) => {
  const directory = await mkdtemp(join(tmpdir(), "openbots-drive-test-"))
  try {
    return await body(join(directory, "drives.json"))
  } finally {
    await rm(directory, { recursive: true, force: true })
  }
}

const project = () => mkdtemp(join(tmpdir(), "openbots-tool-"))
const workspace = () => mkdtemp(join(tmpdir(), "openbots-project-"))

/** A process that has certainly exited, so recovery is exercised against a genuinely dead owner. */
const exited = async () => {
  const child = Bun.spawn([process.execPath, "-e", "0"], { stdout: "ignore", stderr: "ignore" })
  await child.exited
  return child.pid
}

/** A process that is still running, so ownership checks meet a pid that really exists. */
const alive = () => {
  const child = Bun.spawn([process.execPath, "-e", "setInterval(() => {}, 1000)"], {
    stdout: "ignore",
    stderr: "ignore",
    stdin: "ignore",
  })
  return { pid: child.pid, stop: () => child.kill("SIGKILL") }
}

describe("sandbox drive allocation", () => {
  test("maps a free letter, records it, and releases it", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      const acquired = SandboxDrive.acquire({ directory: root, host: drives, ledger })
      expect(acquired.state).toBe("ready")
      if (acquired.state !== "ready") return

      expect(acquired.lease.drive).toBe("Z:")
      expect(drives.list()).toEqual([{ drive: "Z:", target: root }])
      expect(JSON.parse(await readFile(ledger, "utf8"))).toHaveLength(1)

      acquired.lease.release()
      expect(drives.list()).toEqual([])
      expect(JSON.parse(await readFile(ledger, "utf8"))).toEqual([])
      await rm(root, { recursive: true, force: true })
    }))

  test("never takes a letter another owner holds", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      drives.table.set("Z:", "D:\\user\\projects")
      drives.table.set("Y:", "D:\\user\\archive")

      const acquired = SandboxDrive.acquire({ directory: root, host: drives, ledger })
      expect(acquired.state).toBe("ready")
      if (acquired.state !== "ready") return

      expect(acquired.lease.drive).toBe("X:")
      expect(drives.table.get("Z:")).toBe("D:\\user\\projects")
      expect(drives.table.get("Y:")).toBe("D:\\user\\archive")
      acquired.lease.release()
      await rm(root, { recursive: true, force: true })
    }))

  test("gives two concurrent executions separate letters and independent lifetimes", () =>
    withLedger(async (ledger) => {
      const first = await project()
      const second = await project()
      const drives = host()
      const a = SandboxDrive.acquire({ directory: first, host: drives, ledger })
      const b = SandboxDrive.acquire({ directory: second, host: drives, ledger })
      expect(a.state === "ready" && b.state === "ready").toBe(true)
      if (a.state !== "ready" || b.state !== "ready") return

      expect(a.lease.drive).not.toBe(b.lease.drive)
      a.lease.release()
      expect(drives.list().map((mapping) => mapping.drive)).toEqual([b.lease.drive])
      b.lease.release()
      expect(drives.list()).toEqual([])
      await rm(first, { recursive: true, force: true })
      await rm(second, { recursive: true, force: true })
    }))

  test("release is idempotent and ignores a mapping it no longer owns", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      const acquired = SandboxDrive.acquire({ directory: root, host: drives, ledger })
      if (acquired.state !== "ready") return

      // Something outside this process retargeted the letter; releasing must not remove it.
      drives.table.set(acquired.lease.drive, "D:\\user\\projects")
      acquired.lease.release()
      acquired.lease.release()
      expect(drives.table.get(acquired.lease.drive)).toBe("D:\\user\\projects")
      await rm(root, { recursive: true, force: true })
    }))

  test("reports exhaustion with the letters in use instead of reusing one", () =>
    withLedger(async (ledger) => {
      const drives = host()
      for (const drive of SandboxDrive.LETTERS) drives.table.set(drive, "D:\\user\\projects")
      const root = await project()

      const acquired = SandboxDrive.acquire({ directory: root, host: drives, ledger })
      expect(acquired.state).toBe("exhausted")
      if (acquired.state !== "exhausted") return
      expect(acquired.occupied).toEqual([...SandboxDrive.LETTERS])
      expect(SandboxDrive.exhaustedMessage(acquired.occupied)).toContain("subst")
      expect(drives.table.size).toBe(SandboxDrive.LETTERS.length)
      await rm(root, { recursive: true, force: true })
    }))
})

describe("sandbox drive recovery", () => {
  test("reclaims a drive left behind by a dead OpenBots process", () =>
    withLedger(async (ledger) => {
      const drives = host()
      drives.table.set("Z:", join(tmpdir(), "openbots-tool-abc123"))

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual(["Z:"])
      expect(drives.list()).toEqual([])
    }))

  test("keeps a user drive, a live execution directory and a live lease", () =>
    withLedger(async (ledger) => {
      const drives = host()
      const live = await project()
      const leased = await project()
      drives.table.set("Z:", "D:\\user\\projects")
      drives.table.set("Y:", live)
      const acquired = SandboxDrive.acquire({ directory: leased, host: drives, ledger })
      if (acquired.state !== "ready") return
      const own = acquired.lease.drive

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual([])
      expect(drives.table.get("Z:")).toBe("D:\\user\\projects")
      expect(drives.table.get("Y:")).toBe(live)
      expect(drives.table.get(own)).toBe(leased)

      acquired.lease.release()
      await rm(live, { recursive: true, force: true })
      await rm(leased, { recursive: true, force: true })
    }))

  test("reclaims a recorded mapping whose owner died while its directory survived", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      drives.table.set("Z:", root)
      // A crashed process leaves its record behind; the execution tree is still on disk, so the
      // directory-shape rule cannot identify it and only the recorded owner can.
      await writeFile(ledger, JSON.stringify([{ drive: "Z:", directory: root, pid: await exited(), startedAt: 0 }]))

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual(["Z:"])
      expect(drives.list()).toEqual([])
      expect(JSON.parse(await readFile(ledger, "utf8"))).toEqual([])
      await rm(root, { recursive: true, force: true })
    }))

  test("keeps a recorded mapping whose owner is still running", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      drives.table.set("Z:", root)
      await writeFile(ledger, JSON.stringify([{ drive: "Z:", directory: root, pid: process.pid, startedAt: 0 }]))

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual([])
      expect(drives.table.get("Z:")).toBe(root)
      expect(JSON.parse(await readFile(ledger, "utf8"))).toHaveLength(1)
      await rm(root, { recursive: true, force: true })
    }))

  test("never removes a retargeted letter recorded by a dead owner", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      drives.table.set("Z:", "D:\\user\\projects")
      await writeFile(ledger, JSON.stringify([{ drive: "Z:", directory: root, pid: await exited(), startedAt: 0 }]))

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual([])
      expect(drives.table.get("Z:")).toBe("D:\\user\\projects")
      await rm(root, { recursive: true, force: true })
    }))

  test("keeps a ledger record it cannot interpret instead of discarding it", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      drives.table.set("Z:", root)
      // An ownerless record cannot authorize removing a drive, but it is the only trace of who may
      // own it. Recovery must not destroy it while declining to act on it.
      const unknown = [{ drive: "Z:", directory: root }, { drive: "Y:", note: "written by a newer build" }]
      await writeFile(ledger, JSON.stringify(unknown))

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual([])
      expect(drives.table.get("Z:")).toBe(root)
      expect(JSON.parse(await readFile(ledger, "utf8"))).toEqual(unknown)
      await rm(root, { recursive: true, force: true })
    }))

  test("reclaims a mapping whose pid was reused by a process started afterwards", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      const live = alive()
      drives.table.set("Z:", root)
      const startedAt = Date.now() - 60_000
      // The recorded process died; its pid now belongs to a process that started after the mapping.
      await writeFile(
        ledger,
        JSON.stringify([{ drive: "Z:", directory: root, pid: live.pid, startedAt, processStart: startedAt - 5_000 }]),
      )

      const reconciled = SandboxDrive.reconcile({
        host: drives,
        ledger,
        startOf: () => Date.now() - 1_000,
      })
      live.stop()
      expect(reconciled.released).toEqual(["Z:"])
      expect(await readFile(ledger, "utf8")).toBe("[]")
      await rm(root, { recursive: true, force: true })
    }))

  test("keeps a mapping whose live owner cannot be identified", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      const live = alive()
      drives.table.set("Z:", root)
      await writeFile(ledger, JSON.stringify([{ drive: "Z:", directory: root, pid: live.pid, startedAt: Date.now() }]))

      // The pid exists but no start time can be read: ownership is unproven, so the drive stays.
      const reconciled = SandboxDrive.reconcile({ host: drives, ledger, startOf: () => undefined })
      live.stop()
      expect(reconciled.released).toEqual([])
      expect(drives.table.get("Z:")).toBe(root)
      await rm(root, { recursive: true, force: true })
    }))

  test("keeps a mapping whose recorded start disagrees with a live process", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      const live = alive()
      drives.table.set("Z:", root)
      const startedAt = Date.now()
      await writeFile(
        ledger,
        JSON.stringify([{ drive: "Z:", directory: root, pid: live.pid, startedAt, processStart: startedAt - 30_000 }]),
      )

      // The process started before the mapping, so it may be the owner under a wall-clock change.
      const reconciled = SandboxDrive.reconcile({ host: drives, ledger, startOf: () => startedAt - 20_000 })
      live.stop()
      expect(reconciled.released).toEqual([])
      expect(drives.table.get("Z:")).toBe(root)
      await rm(root, { recursive: true, force: true })
    }))

  test("releases a recorded mapping whose directory is gone", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      const acquired = SandboxDrive.acquire({ directory: root, host: drives, ledger })
      if (acquired.state !== "ready") return

      // The process died, so the ledger entry survived but nothing released it.
      await rm(root, { recursive: true, force: true })
      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual([acquired.lease.drive])
      expect(drives.list()).toEqual([])
      expect(JSON.parse(await readFile(ledger, "utf8"))).toEqual([])
    }))
})

describe("sandbox drive legacy residue and ownership", () => {
  test("reclaims legacy OpenBots test mappings whose target was deleted", () =>
    withLedger(async (ledger) => {
      const drives = host()
      drives.table.set("Z:", join(tmpdir(), "openbots-core-test-abc123"))
      drives.table.set("Y:", join(tmpdir(), "ob40-ancestor-dead"))

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger, sweepAfterMs: 0 })
      expect(reconciled.released).toEqual(expect.arrayContaining(["Z:", "Y:"]))
      expect(drives.list()).toEqual([])
    }))

  test("reports an unrecorded mapping with a live target instead of removing it", () =>
    withLedger(async (ledger) => {
      const drives = host()
      drives.table.set("Z:", "D:\\user\\projects")

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger, sweepAfterMs: 0 })
      expect(reconciled.released).toEqual([])
      expect(reconciled.unattributed).toEqual(["Z:"])
      expect(drives.table.get("Z:")).toBe("D:\\user\\projects")
    }))

  test("records the execution, workspace and session that own a mapping", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      const acquired = SandboxDrive.acquire({
        directory: root,
        host: drives,
        ledger,
        executionId: "exec-1",
        workspaceId: "workspace-1",
        sessionId: "session-1",
      })
      if (acquired.state !== "ready") return
      try {
        const recorded = JSON.parse(await readFile(ledger, "utf8"))
        expect(recorded[0]).toMatchObject({
          drive: acquired.lease.drive,
          executionId: "exec-1",
          workspaceId: "workspace-1",
          sessionId: "session-1",
          pid: process.pid,
        })
      } finally {
        acquired.lease.release()
      }
      await rm(root, { recursive: true, force: true })
    }))

  test("releases a recorded mapping whose target is gone even when the filesystem check fails", () =>
    withLedger(async (ledger) => {
      const root = await workspace()
      const drives = host()
      drives.table.set("Z:", root)
      await writeFile(ledger, JSON.stringify([{ drive: "Z:", directory: root, pid: await exited(), startedAt: 0 }]))
      await rm(root, { recursive: true, force: true })

      // The real host cannot resolve a deleted target, so `verify` fails. The text the drive table
      // reports still proves the mapping names the recorded directory.
      const reconciled = SandboxDrive.reconcile({
        host: { ...drives, verify: () => false },
        ledger,
        sweepAfterMs: 0,
      })
      expect(reconciled.released).toEqual(["Z:"])
      expect(drives.list()).toEqual([])
    }))

  test("release removes its mapping when the execution directory was deleted first", () =>
    withLedger(async (ledger) => {
      const root = await workspace()
      const drives = host()
      const acquired = SandboxDrive.acquire({ directory: root, host: drives, ledger })
      if (acquired.state !== "ready") return
      await rm(root, { recursive: true, force: true })

      acquired.lease.release()
      expect(drives.list()).toEqual([])
      expect(JSON.parse(await readFile(ledger, "utf8"))).toEqual([])
    }))

  test("sweeps only expired OpenBots scratch directories", async () => {
    const root = await mkdtemp(join(tmpdir(), "openbots-sweep-test-"))
    const old = join(root, "openbots-tool-old123")
    const fresh = join(root, "openbots-tool-new123")
    const user = join(root, "user-project")
    await Promise.all([mkdir(old), mkdir(fresh), mkdir(user)])
    const oldTime = new Date(Date.now() - 2 * 24 * 60 * 60 * 1000)
    utimesSync(old, oldTime, oldTime)

    const result = SandboxDrive.sweepScratch({ root, maxAgeMs: 24 * 60 * 60 * 1000 })
    expect(result.removed).toBe(1)
    expect(existsSync(old)).toBe(false)
    expect(existsSync(fresh)).toBe(true)
    expect(existsSync(user)).toBe(true)
    await rm(root, { recursive: true, force: true })
  })
})

/**
 * Ownership protection: the absence of a process referencing a drive is not proof that OpenBots owns
 * it, so nothing may be removed on that basis. These cases are the negative half of the lifecycle - a
 * sweep that removes a mapping it cannot attribute is worse than a leaked letter, because it breaks
 * a person's own substitution.
 */
describe("sandbox drive ownership protection", () => {
  test("keeps an unattributed mapping whose target survives and never deletes the target", () =>
    withLedger(async (ledger) => {
      const root = await mkdtemp(join(tmpdir(), "openbots-user-"))
      const user = join(root, "openbots-tool-user-owned")
      await mkdir(user)
      try {
        const drives = host()
        drives.table.set("Z:", user)

        const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
        expect(reconciled.released).toEqual([])
        expect(reconciled.unattributed).toEqual(["Z:"])
        expect(drives.table.get("Z:")).toBe(user)
        // A directory name that looks like ours is not ownership, so the janitor leaves it alone.
        expect(existsSync(user)).toBe(true)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    }))

  test("keeps a mapping whose letter now names a different directory than the ledger", () =>
    withLedger(async (ledger) => {
      const recorded = await workspace()
      const retargeted = await workspace()
      const drives = host()
      drives.table.set("Z:", retargeted)
      // The recorded owner is dead and its directory still exists, which would authorize a release if
      // the letter still named it. It does not, so the mapping belongs to somebody else now.
      await writeFile(ledger, JSON.stringify([{ drive: "Z:", directory: recorded, pid: await exited(), startedAt: 0 }]))

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual([])
      expect(drives.table.get("Z:")).toBe(retargeted)
      expect(existsSync(retargeted)).toBe(true)
      await rm(recorded, { recursive: true, force: true })
      await rm(retargeted, { recursive: true, force: true })
    }))

  test("a release never unmaps a letter another execution retargeted first", () =>
    withLedger(async (ledger) => {
      const mine = await workspace()
      const theirs = await workspace()
      const drives = host()
      const acquired = SandboxDrive.acquire({ directory: mine, host: drives, ledger })
      if (acquired.state !== "ready") return
      try {
        // Between allocation and release another owner takes the letter and maps its own directory.
        drives.table.set(acquired.lease.drive, theirs)

        acquired.lease.release()
        expect(drives.table.get(acquired.lease.drive)).toBe(theirs)
      } finally {
        await rm(mine, { recursive: true, force: true })
        await rm(theirs, { recursive: true, force: true })
      }
    }))

  test("releasing twice is idempotent and leaves another execution's mapping alone", () =>
    withLedger(async (ledger) => {
      const first = await workspace()
      const second = await workspace()
      const drives = host()
      const one = SandboxDrive.acquire({ directory: first, host: drives, ledger })
      const two = SandboxDrive.acquire({ directory: second, host: drives, ledger })
      if (one.state !== "ready" || two.state !== "ready") return
      try {
        one.lease.release()
        one.lease.release()
        one.lease.release()

        // The repeated finalizer must not have reached the other execution's letter.
        expect(drives.list()).toEqual([{ drive: two.lease.drive, target: second }])
        expect(JSON.parse(await readFile(ledger, "utf8"))).toHaveLength(1)
      } finally {
        one.lease.release()
        two.lease.release()
        await rm(first, { recursive: true, force: true })
        await rm(second, { recursive: true, force: true })
      }
    }))

  test("records every reclamation so the pass can be audited", () =>
    withLedger(async (ledger) => {
      const drives = host()
      drives.table.set("Z:", join(tmpdir(), "openbots-tool-goneaaa"))
      drives.table.set("Y:", join(tmpdir(), "openbots-tool-gonebbb"))
      drives.table.set("X:", "D:\\user\\projects")

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger, sweepAfterMs: 0 })
      expect(reconciled.released.toSorted()).toEqual(["Y:", "Z:"])
      expect(reconciled.unattributed).toEqual(["X:"])
      expect(drives.table.get("X:")).toBe("D:\\user\\projects")
    }))
})

/**
 * The allocation transaction, which is what keeps a leaked mapping attributable.
 *
 * The rules under test: the intent is durable before the drive exists, the ownership record is durable
 * before the caller may use the drive, and a letter that cannot be recorded is never mapped at all.
 */
describe("sandbox drive allocation transaction", () => {
  test("persists the intent before mapping and the ownership record before exposing the drive", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      const duringMap: Array<unknown> = []
      const observed = {
        ...drives,
        map: (drive: string, directory: string) => {
          duringMap.push(JSON.parse(readFileSync(ledger, "utf8")))
          return drives.map(drive, directory)
        },
      }

      const acquired = SandboxDrive.acquire({ directory: root, host: observed, ledger })
      // `live` is process-wide, so a failed assertion must still release the letter: otherwise a later
      // recovery test would meet this process as a live owner of its own letter.
      try {
        expect(acquired.state).toBe("ready")

        // The claim exists while the mapping is being created: a crash here leaves a named letter.
        expect(duringMap).toHaveLength(1)
        const intent = (duringMap[0] as Array<Record<string, unknown>>)[0]
        expect(intent?.drive).toBe("Z:")
        expect(intent?.pid).toBe(process.pid)
        expect(intent?.state).toBe("allocating")
        // The caller only sees the drive after the completed record replaced the intent.
        const recorded = JSON.parse(await readFile(ledger, "utf8"))
        expect(recorded).toHaveLength(1)
        expect(recorded[0]).toMatchObject({ drive: "Z:", pid: process.pid })
        expect(recorded[0]).not.toHaveProperty("state")
      } finally {
        if (acquired.state === "ready") acquired.lease.release()
      }
      expect(drives.list()).toEqual([])
      expect(JSON.parse(await readFile(ledger, "utf8"))).toEqual([])
      await rm(root, { recursive: true, force: true })
    }))

  test("refuses to create an untracked mapping when the ledger cannot be written", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      const scratch = await mkdtemp(join(tmpdir(), "openbots-drive-blocked-"))
      // A file where the ledger's directory belongs makes both the lock and the write impossible.
      const blocked = join(scratch, "not-a-directory")
      await writeFile(blocked, "x")

      const acquired = SandboxDrive.acquire({ directory: root, host: drives, ledger: join(blocked, "drives.json") })
      expect(acquired.state).toBe("unavailable")
      if (acquired.state !== "unavailable") return
      expect(acquired.reason).toContain("untracked")
      // Fail closed: no mapping exists, so there is nothing to leak and nothing to attribute.
      expect(drives.list()).toEqual([])

      await rm(scratch, { recursive: true, force: true })
      await rm(root, { recursive: true, force: true })
    }))

  test(
    "declines to allocate while another process holds the ledger lock",
    () =>
      withLedger(async (ledger) => {
        const root = await project()
        const drives = host()
        // A fresh lock is a live holder; waiting is bounded and then allocation must decline, because
        // mapping without the lock can retarget the letter another instance is recording.
        await mkdir(ledger + ".lock", { recursive: true })

        const acquired = SandboxDrive.acquire({ directory: root, host: drives, ledger })
        expect(acquired.state).toBe("unavailable")
        if (acquired.state === "unavailable") expect(acquired.reason).toContain("ledger")
        expect(drives.list()).toEqual([])

        await rm(ledger + ".lock", { recursive: true, force: true })
        await rm(root, { recursive: true, force: true })
      }),
    30_000,
  )

  test("reclaims an allocation a dead process recorded but never completed", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      drives.table.set("Z:", root)
      // Killed between the intent and the completion: the mapping exists and is named, but unowned.
      await writeFile(
        ledger,
        JSON.stringify([{ drive: "Z:", directory: root, pid: await exited(), startedAt: 0, state: "allocating" }]),
      )

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual(["Z:"])
      expect(drives.list()).toEqual([])
      expect(JSON.parse(await readFile(ledger, "utf8"))).toEqual([])
      await rm(root, { recursive: true, force: true })
    }))

  test("keeps an interrupted allocation whose owner is still running", () =>
    withLedger(async (ledger) => {
      const root = await project()
      const drives = host()
      drives.table.set("Z:", root)
      await writeFile(
        ledger,
        JSON.stringify([{ drive: "Z:", directory: root, pid: process.pid, startedAt: 0, state: "allocating" }]),
      )

      const reconciled = SandboxDrive.reconcile({ host: drives, ledger })
      expect(reconciled.released).toEqual([])
      expect(drives.table.get("Z:")).toBe(root)
      expect(JSON.parse(await readFile(ledger, "utf8"))).toHaveLength(1)
      await rm(root, { recursive: true, force: true })
    }))
})
