import { afterAll, describe, expect, test } from "bun:test"
import { spawnSync } from "node:child_process"
import { readdirSync } from "node:fs"
import { mkdir, mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import { dirname, join } from "node:path"
import { fileURLToPath } from "node:url"
import { SandboxDrive } from "../src/shell/drive.js"
import { SandboxShell } from "../src/shell/sandbox.js"

/**
 * The mandatory Windows lifecycle matrix, run against the session's real substitution table.
 *
 * Every case captures the drive table before and after it runs. The normal and failed cases prove the
 * release path; the kill cases prove that a mapping outlives its process and that the next start
 * reclaims it; the concurrency and 100-cycle cases prove the pool does not accumulate letters; and the
 * user-owned and exhaustion cases prove the allocator never takes a letter it does not own.
 */

const win32 = process.platform === "win32"
const sandboxModule = new URL("../src/shell/sandbox.ts", import.meta.url).href
const evidenceFile = fileURLToPath(new URL("../../../doc/fix/drive-lifecycle/test-evidence.json", import.meta.url))

type Snapshot = {
  readonly at: string
  readonly mappings: ReadonlyArray<{ drive: string; target: string }>
  readonly scratch: ReadonlyArray<string>
}

type Evidence = {
  readonly case: string
  readonly before: Snapshot
  readonly after: Snapshot
  readonly detail?: string
}

const evidence: Evidence[] = []

const snapshot = (): Snapshot => ({
  at: new Date().toISOString(),
  mappings: SandboxShell.host.list().map((mapping) => ({ drive: mapping.drive, target: mapping.target })),
  scratch: readdirSync(tmpdir())
    .filter((name) => /^(openbots|ob40|ob-sbx)/.test(name))
    .sort(),
})

const record = (name: string, before: Snapshot, detail?: string) => {
  evidence.push({ case: name, before, after: snapshot(), ...(detail === undefined ? {} : { detail }) })
}

afterAll(async () => {
  await mkdir(dirname(evidenceFile), { recursive: true })
  await Bun.write(evidenceFile, JSON.stringify(evidence, null, 2))
})

const readJson = <A = unknown>(file: string): Promise<A | undefined> =>
  Bun.file(file)
    .json()
    .catch(() => undefined) as Promise<A | undefined>

const waitFor = async <A>(read: () => Promise<A | undefined>, timeoutMs = 30_000) => {
  const deadline = Date.now() + timeoutMs
  while (Date.now() < deadline) {
    const value = await read()
    if (value !== undefined) return value
    await Bun.sleep(50)
  }
  return undefined
}

const childEnv = (ledger: string) => ({ ...process.env, openbots_SANDBOX_DRIVES: ledger })

const allocateScript = (input: {
  directory: string
  ready: string
  mode: "release" | "fail" | "hold"
  executionId?: string
}) => `
;(async () => {
  const { SandboxShell } = await import(${JSON.stringify(sandboxModule)})
  const mapping = SandboxShell.mapWorkingDirectory(${JSON.stringify(input.directory)}, {
    executionId: ${JSON.stringify(input.executionId ?? "lifecycle-exec")},
    workspaceId: "lifecycle-workspace",
    sessionId: "lifecycle-session",
  })
  const payload =
    mapping && mapping.state === "mapped"
      ? { state: "mapped", drive: mapping.directory.slice(0, 2) }
      : { state: mapping ? mapping.state : "none", reason: mapping ? mapping.reason : "no mapping" }
  await Bun.write(${JSON.stringify(input.ready)}, JSON.stringify(payload))
  if (!mapping || mapping.state !== "mapped") process.exit(2)
  if (${JSON.stringify(input.mode)} === "release") {
    mapping.release()
    process.exit(0)
  }
  if (${JSON.stringify(input.mode)} === "fail") {
    mapping.release()
    process.exit(7)
  }
  setInterval(() => {}, 1 << 30)
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
`

const reclaimScript = (result: string) => `
;(async () => {
  const { SandboxShell } = await import(${JSON.stringify(sandboxModule)})
  await Bun.write(${JSON.stringify(result)}, JSON.stringify(SandboxShell.reconcile({ force: true })))
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
`

const cyclesScript = (directory: string, result: string) => `
;(async () => {
  const { SandboxShell } = await import(${JSON.stringify(sandboxModule)})
  const { spawnSync } = await import("node:child_process")
  for (let cycle = 0; cycle < 100; cycle++) {
    const mapping = SandboxShell.mapWorkingDirectory(${JSON.stringify(directory)}, {
      executionId: "cycle-" + cycle,
      workspaceId: "lifecycle-workspace",
      sessionId: "lifecycle-session",
    })
    if (!mapping || mapping.state !== "mapped") {
      await Bun.write(${JSON.stringify(result)}, JSON.stringify({ ok: false, cycle, reason: mapping ? mapping.reason : "no mapping" }))
      process.exit(2)
    }
    mapping.release()
    const listed = spawnSync("subst", [], { encoding: "utf8" }).stdout || ""
    if (listed.toLowerCase().includes(${JSON.stringify(directory.toLowerCase())})) {
      await Bun.write(${JSON.stringify(result)}, JSON.stringify({ ok: false, cycle, reason: "mapping survived release" }))
      process.exit(3)
    }
  }
  await Bun.write(${JSON.stringify(result)}, JSON.stringify({ ok: true, cycles: 100 }))
})().catch((error) => {
  console.error(error)
  process.exit(1)
})
`

const spawnChild = (script: string, env: Record<string, string | undefined>) =>
  Bun.spawn([process.execPath, "-e", script], {
    env,
    stdin: "ignore",
    stdout: "ignore",
    stderr: "ignore",
  })

const start = async (input: {
  directory: string
  scratch: string
  ledger: string
  mode: "release" | "fail" | "hold"
  executionId?: string
}) => {
  const ready = join(input.scratch, `${crypto.randomUUID()}.json`)
  const child = spawnChild(
    allocateScript({
      directory: input.directory,
      ready,
      mode: input.mode,
      ...(input.executionId === undefined ? {} : { executionId: input.executionId }),
    }),
    childEnv(input.ledger),
  )
  const payload = await waitFor(() => readJson<Record<string, unknown>>(ready))
  if (typeof payload !== "object" || payload === null)
    throw new Error(`allocation did not report: ${JSON.stringify(payload)}`)
  return { child, payload: payload as Record<string, unknown>, ready }
}

const unmapIfOurs = (drive: string, directory: string) => {
  const mapping = SandboxShell.host.list().find((candidate) => candidate.drive === drive)
  if (mapping === undefined) return
  if (mapping.target.toLowerCase().replace(/[\\/]+$/, "") !== directory.toLowerCase().replace(/[\\/]+$/, "")) return
  SandboxShell.host.unmap(drive)
}

describe("sandbox drive lifecycle on real Windows processes", () => {
  test(
    "normal execution releases its mapping",
    async () => {
      if (!win32) return
      const root = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const before = snapshot()
      let drive: string | undefined
      try {
        const run = await start({ directory: root, scratch, ledger, mode: "release" })
        expect(run.payload.state).toBe("mapped")
        drive = String(run.payload.drive)
        expect(await run.child.exited).toBe(0)
        expect(SandboxShell.host.list().some((mapping) => mapping.drive === drive)).toBe(false)
        record("normal execution", before, `drive=${drive}`)
      } finally {
        if (drive) unmapIfOurs(drive, root)
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    90_000,
  )

  test(
    "failed execution releases its mapping",
    async () => {
      if (!win32) return
      const root = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const before = snapshot()
      let drive: string | undefined
      try {
        const run = await start({ directory: root, scratch, ledger, mode: "fail" })
        expect(run.payload.state).toBe("mapped")
        drive = String(run.payload.drive)
        expect(await run.child.exited).toBe(7)
        expect(SandboxShell.host.list().some((mapping) => mapping.drive === drive)).toBe(false)
        record("failed execution", before, `exit=7 drive=${drive}`)
      } finally {
        if (drive) unmapIfOurs(drive, root)
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    90_000,
  )

  test(
    "cancelled execution is reclaimed after the process is terminated",
    async () => {
      if (!win32) return
      const root = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const result = join(scratch, "reclaimed.json")
      const before = snapshot()
      let drive: string | undefined
      try {
        const run = await start({ directory: root, scratch, ledger, mode: "hold" })
        drive = String(run.payload.drive)
        run.child.kill("SIGTERM")
        await run.child.exited
        // The substitution outlives the process: this is the leak recovery must handle.
        expect(SandboxShell.host.list().some((mapping) => mapping.drive === drive)).toBe(true)

        const survivor = spawnChild(reclaimScript(result), childEnv(ledger))
        expect(await survivor.exited).toBe(0)
        const reclaimed = await waitFor(() => readJson<{ released?: string[] }>(result))
        expect(reclaimed?.released).toContain(drive)
        expect(SandboxShell.host.list().some((mapping) => mapping.drive === drive)).toBe(false)
        record("cancelled execution", before, `drive=${drive}`)
      } finally {
        if (drive) unmapIfOurs(drive, root)
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "execution timeout is reclaimed after the worker is killed",
    async () => {
      if (!win32) return
      const root = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const result = join(scratch, "reclaimed.json")
      const before = snapshot()
      let drive: string | undefined
      try {
        const run = await start({ directory: root, scratch, ledger, mode: "hold" })
        drive = String(run.payload.drive)
        await Bun.sleep(250)
        // The launcher's deadline terminates the job; this kill stands in for that termination.
        run.child.kill("SIGKILL")
        await run.child.exited

        const survivor = spawnChild(reclaimScript(result), childEnv(ledger))
        expect(await survivor.exited).toBe(0)
        expect((await waitFor(() => readJson<{ released?: string[] }>(result)))?.released).toContain(drive)
        expect(SandboxShell.host.list().some((mapping) => mapping.drive === drive)).toBe(false)
        record("execution timeout", before, `drive=${drive}`)
      } finally {
        if (drive) unmapIfOurs(drive, root)
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "forced termination with a deleted target is reclaimed from the ledger",
    async () => {
      if (!win32) return
      const root = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const result = join(scratch, "reclaimed.json")
      const before = snapshot()
      let drive: string | undefined
      try {
        const run = await start({ directory: root, scratch, ledger, mode: "hold" })
        drive = String(run.payload.drive)
        run.child.kill("SIGKILL")
        await run.child.exited
        // The scratch janitor or the test harness can delete the execution directory before recovery.
        await rm(root, { recursive: true, force: true })

        const survivor = spawnChild(reclaimScript(result), childEnv(ledger))
        expect(await survivor.exited).toBe(0)
        expect((await waitFor(() => readJson<{ released?: string[] }>(result)))?.released).toContain(drive)
        expect(SandboxShell.host.list().some((mapping) => mapping.drive === drive)).toBe(false)
        record("forced termination with deleted target", before, `drive=${drive}`)
      } finally {
        if (drive) unmapIfOurs(drive, root)
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "sandbox worker crash leaves a recoverable mapping, not a leaked letter",
    async () => {
      if (!win32) return
      const root = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const result = join(scratch, "reclaimed.json")
      const before = snapshot()
      let drive: string | undefined
      try {
        const run = await start({ directory: root, scratch, ledger, mode: "hold" })
        drive = String(run.payload.drive)
        run.child.kill("SIGKILL")
        await run.child.exited

        expect(await readJson(ledger)).toEqual([
          expect.objectContaining({ drive, workspaceId: "lifecycle-workspace", executionId: "lifecycle-exec" }),
        ])
        const survivor = spawnChild(reclaimScript(result), childEnv(ledger))
        expect(await survivor.exited).toBe(0)
        expect((await waitFor(() => readJson<{ released?: string[] }>(result)))?.released).toContain(drive)
        expect(await readJson(ledger)).toEqual([])
        record("sandbox worker crash", before, `drive=${drive}`)
      } finally {
        if (drive) unmapIfOurs(drive, root)
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "application restart recovers every mapping no live process owns",
    async () => {
      if (!win32) return
      const first = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const second = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const result = join(scratch, "reclaimed.json")
      const before = snapshot()
      const drives: string[] = []
      try {
        const one = await start({ directory: first, scratch, ledger, mode: "hold" })
        const two = await start({ directory: second, scratch, ledger, mode: "hold" })
        drives.push(String(one.payload.drive), String(two.payload.drive))
        one.child.kill("SIGKILL")
        two.child.kill("SIGKILL")
        await Promise.all([one.child.exited, two.child.exited])

        const survivor = spawnChild(reclaimScript(result), childEnv(ledger))
        expect(await survivor.exited).toBe(0)
        const reclaimed = await waitFor(() => readJson<{ released?: string[] }>(result))
        expect(reclaimed?.released).toEqual(expect.arrayContaining(drives))
        expect(SandboxShell.host.list().some((mapping) => drives.includes(mapping.drive))).toBe(false)
        record("application restart", before, `drives=${drives.join(",")}`)
      } finally {
        for (const drive of drives) unmapIfOurs(drive, drive === drives[0] ? first : second)
        await rm(first, { recursive: true, force: true })
        await rm(second, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "concurrent executions take distinct letters and release independently",
    async () => {
      if (!win32) return
      const first = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const second = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const before = snapshot()
      const drives: string[] = []
      try {
        const [a, b] = await Promise.all([
          start({ directory: first, scratch, ledger, mode: "hold" }),
          start({ directory: second, scratch, ledger, mode: "hold" }),
        ])
        drives.push(String(a.payload.drive), String(b.payload.drive))
        expect(drives[0]).not.toBe(drives[1])

        a.child.kill("SIGKILL")
        await a.child.exited
        expect(SandboxShell.host.list().some((mapping) => mapping.drive === drives[1])).toBe(true)
        b.child.kill("SIGKILL")
        await b.child.exited

        const result = join(scratch, "reclaimed.json")
        const survivor = spawnChild(reclaimScript(result), childEnv(ledger))
        expect(await survivor.exited).toBe(0)
        expect((await waitFor(() => readJson<{ released?: string[] }>(result)))?.released).toEqual(
          expect.arrayContaining(drives),
        )
        record("concurrent executions", before, `drives=${drives.join(",")}`)
      } finally {
        unmapIfOurs(drives[0] ?? "", first)
        unmapIfOurs(drives[1] ?? "", second)
        await rm(first, { recursive: true, force: true })
        await rm(second, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "100 consecutive execution cycles leave no mapping behind",
    async () => {
      if (!win32) return
      const root = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const result = join(scratch, "cycles.json")
      const before = snapshot()
      try {
        const child = spawnChild(cyclesScript(root, result), childEnv(ledger))
        expect(await child.exited).toBe(0)
        const outcome = await waitFor(() => readJson<{ ok?: boolean; cycles?: number }>(result))
        expect(outcome).toMatchObject({ ok: true, cycles: 100 })
        expect(SandboxShell.host.list().some((mapping) => mapping.target.toLowerCase() === root.toLowerCase())).toBe(
          false,
        )
        expect(JSON.parse(await Bun.file(ledger).text())).toEqual([])
        record("100 consecutive cycles", before, "released=100")
      } finally {
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    300_000,
  )

  test(
    "a pre-existing user mapping is never taken or removed",
    async () => {
      if (!win32) return
      const root = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const userTarget = await mkdtemp(join(tmpdir(), "ob-user-owned-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const before = snapshot()
      const occupied = new Set(SandboxShell.host.list().map((mapping) => mapping.drive))
      const letter = SandboxDrive.LETTERS.find((candidate) => !occupied.has(candidate))
      if (letter === undefined) throw new Error("no free letter to stand up a user mapping")
      let drive: string | undefined
      try {
        expect(spawnSync("subst", [letter, userTarget], { windowsHide: true }).status).toBe(0)
        const run = await start({ directory: root, scratch, ledger, mode: "release" })
        drive = String(run.payload.drive)
        expect(drive).not.toBe(letter)
        expect(await run.child.exited).toBe(0)
        const user = SandboxShell.host.list().find((mapping) => mapping.drive === letter)
        expect(user?.target.toLowerCase()).toBe(userTarget.toLowerCase())
        record("pre-existing user mapping", before, `user=${letter} sandbox=${drive}`)
      } finally {
        if (drive) unmapIfOurs(drive, root)
        spawnSync("subst", [letter, "/d"], { windowsHide: true })
        await rm(userTarget, { recursive: true, force: true })
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "drive-letter exhaustion is reported without touching the occupied letters",
    async () => {
      if (!win32) return
      const root = await mkdtemp(join(tmpdir(), "openbots-tool-"))
      const userTarget = await mkdtemp(join(tmpdir(), "ob-user-owned-exhaust-"))
      const scratch = await mkdtemp(join(tmpdir(), "openbots-lifecycle-"))
      const ledger = join(scratch, "drives.json")
      const before = snapshot()
      const existing = new Set(SandboxShell.host.list().map((mapping) => mapping.drive))
      const created: string[] = []
      try {
        for (const letter of SandboxDrive.LETTERS) {
          if (existing.has(letter)) continue
          expect(spawnSync("subst", [letter, userTarget], { windowsHide: true }).status).toBe(0)
          created.push(letter)
        }
        const run = await start({ directory: root, scratch, ledger, mode: "hold" })
        expect(run.payload.state).toBe("unavailable")
        expect(String(run.payload.reason)).toContain("no free drive letter")
        for (const letter of created) {
          expect(SandboxShell.host.list().find((mapping) => mapping.drive === letter)?.target.toLowerCase()).toBe(
            userTarget.toLowerCase(),
          )
        }
        await run.child.exited
        record("drive-letter exhaustion", before, `occupied=${SandboxDrive.LETTERS.length}`)
      } finally {
        for (const letter of created) spawnSync("subst", [letter, "/d"], { windowsHide: true })
        await rm(userTarget, { recursive: true, force: true })
        await rm(root, { recursive: true, force: true })
        await rm(scratch, { recursive: true, force: true })
      }
    },
    180_000,
  )
})
