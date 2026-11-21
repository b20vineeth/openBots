import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { SandboxShell } from "../src/shell/sandbox.js"

/**
 * Real-process crash recovery for the substituted-drive ledger.
 *
 * The unit suite proves the reclamation rules against an in-memory drive table. This test proves them
 * with the real thing: two Bun processes sharing one ledger and the session's real substitution
 * table, and a kill that runs no cleanup handler. The first instance allocates a drive for an
 * authorized directory and is terminated mid-execution. The second instance must release that drive
 * and leave a ledger with no entry for it.
 *
 * The execution directory survives the kill, so the drive cannot be identified as a leftover by its
 * name; only the recorded owner can explain why it may be removed. That is the case an owner-pid
 * check exists for, and the case a regression would turn back into a leaked letter.
 */

const win32 = process.platform === "win32"
const sandboxModule = new URL("../src/shell/sandbox.ts", import.meta.url).href

const record = (value: unknown): value is Record<string, unknown> =>
  typeof value === "object" && value !== null && !Array.isArray(value)

const readJson = (file: string): Promise<unknown> => Bun.file(file).json().catch(() => undefined)

const waitFor = async (read: () => Promise<unknown>, timeoutMs = 30_000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await read()
    if (value !== undefined) return value
    await Bun.sleep(100)
  }
  return undefined
}

/** Allocates a drive for the directory, records its readiness, and then stays alive until killed. */
const allocate = (directory: string, ready: string) => `
;(async () => {
  const { SandboxShell } = await import(${JSON.stringify(sandboxModule)})
  const mapping = SandboxShell.mapWorkingDirectory(${JSON.stringify(directory)})
  if (!mapping || mapping.state !== "mapped") {
    await Bun.write(
      ${JSON.stringify(ready)},
      JSON.stringify({ state: "unavailable", reason: mapping && mapping.reason ? mapping.reason : "no mapping" }),
    )
    process.exit(1)
  }
  await Bun.write(${JSON.stringify(ready)}, JSON.stringify({ state: "mapped", drive: mapping.directory }))
  setInterval(() => {}, 1 << 30)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
`

/** Reclaims what the ledger says no living process owns, as a fresh instance does on startup. */
const reclaim = (result: string) => `
;(async () => {
  const { SandboxShell } = await import(${JSON.stringify(sandboxModule)})
  await Bun.write(${JSON.stringify(result)}, JSON.stringify(SandboxShell.reconcile()))
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
`

describe("sandbox drive crash recovery", () => {
  test(
    "a surviving instance reclaims the drive of an instance killed mid-execution",
    async () => {
      // The subsystem only exists on Windows; the unit suite covers the rules on every platform.
      if (!win32) return
      const root = await mkdtemp(path.join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(path.join(tmpdir(), "openbots-crash-test-"))
      const ledger = path.join(scratch, "drives.json")
      const ready = path.join(scratch, "allocated.json")
      const result = path.join(scratch, "reclaimed.json")
      const env = { ...process.env, openbots_SANDBOX_DRIVES: ledger }
      let owner: ReturnType<typeof Bun.spawn> | undefined
      let drive: string | undefined
      try {
        owner = Bun.spawn([process.execPath, "-e", allocate(root, ready)], {
          env,
          stdin: "ignore",
          stdout: "ignore",
          stderr: "ignore",
        })
        const allocated = await waitFor(() => readJson(ready))
        if (!record(allocated) || allocated.state !== "mapped" || typeof allocated.drive !== "string")
          throw new Error(`allocation did not happen: ${JSON.stringify(allocated)}`)
        expect(allocated.state).toBe("mapped")
        drive = allocated.drive.slice(0, 2)
        expect(drive).toMatch(/^[A-Z]:$/)

        // The mapping and its owner are both recorded before the kill; recovery reads only these.
        expect(await readJson(ledger)).toEqual([expect.objectContaining({ drive, pid: owner.pid })])
        expect(SandboxShell.host.list().map((mapping) => mapping.drive)).toContain(drive)

        owner.kill("SIGKILL")
        await owner.exited
        // A substitution outlives the process that made it, so the leak is real until something
        // reconciles it. If the OS had cleaned up here, this test would prove nothing.
        expect(SandboxShell.host.list().map((mapping) => mapping.drive)).toContain(drive)
        expect(existsSync(root)).toBe(true)

        const survivor = Bun.spawn([process.execPath, "-e", reclaim(result)], {
          env,
          stdin: "ignore",
          stdout: "ignore",
          stderr: "ignore",
        })
        expect(await survivor.exited).toBe(0)
        const reclaimed = await waitFor(() => readJson(result))
        expect(reclaimed).toMatchObject({ released: [drive] })
        expect(SandboxShell.host.list().map((mapping) => mapping.drive)).not.toContain(drive)
        expect(await readJson(ledger)).toEqual([])
      } finally {
        owner?.kill("SIGKILL")
        if (drive) SandboxShell.host.unmap(drive)
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    120_000,
  )
})
