import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { WindowsSandboxDriver } from "@openbots/core/filesystem/windows-driver"

const launcher = path.join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")
const neverAnswers = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "notepad.exe")

const request = (executionID: string, root: string) => ({
  protocolVersion: 2,
  projectId: "openbots-sweep-test",
  executionId: executionID,
  executable: path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"),
  arguments: ["/c", "echo SWEEP"],
  workingDirectory: root,
  tempDirectory: root,
  filesystemRoots: [{ path: root, mode: "read-write" }],
  timeoutMs: 10_000,
  outputRoot: root,
  outputFile: path.join(root, "session.out"),
})

/** The pid of a process that has already exited. */
const deadPid = async () => {
  const child = Bun.spawn([process.execPath, "-e", "process.exit(0)"], { stdout: "ignore", stderr: "ignore" })
  await child.exited
  return child.pid!
}

/** Rewrites a record, so a test can describe an abandoned launch without waiting for one. */
const rewrite = async (executionID: string, change: Record<string, unknown>) => {
  const file = WindowsSandboxDriver.recordPath(executionID) ?? ""
  const record = JSON.parse(await readFile(file, "utf8"))
  await writeFile(file, JSON.stringify({ ...record, ...change }))
}

const present = (executionID: string) => existsSync(WindowsSandboxDriver.recordPath(executionID) ?? "")
const claimPresent = (executionID: string) => existsSync((WindowsSandboxDriver.recordPath(executionID) ?? "") + ".claim")

describe.skipIf(process.platform !== "win32")("stale AppContainer profile recovery", () => {
  test(
    "recovers a launch whose host and launcher are both gone",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-sweep-dead-"))
      const executionID = `sweep-dead-${Date.now()}`
      try {
        await WindowsSandboxDriver.remember({ request: request(executionID, root), pid: await deadPid() })
        await rewrite(executionID, { hostPid: await deadPid() })

        const result = await WindowsSandboxDriver.sweepStaleProfiles({ launcherPath: launcher })

        expect(result.removed).toContain(executionID)
        expect(result.kept).not.toContain(executionID)
        expect(present(executionID)).toBe(false)
        expect(claimPresent(executionID)).toBe(false)
      } finally {
        await WindowsSandboxDriver.forget(executionID)
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "keeps a record whose writer is still running",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-sweep-livehost-"))
      const executionID = `sweep-livehost-${Date.now()}`
      try {
        await WindowsSandboxDriver.remember({ request: request(executionID, root), pid: await deadPid() })

        const result = await WindowsSandboxDriver.sweepStaleProfiles({ launcherPath: launcher })

        // This process wrote the record, so it is still the one that owns its recovery.
        expect(result.kept).toContain(executionID)
        expect(present(executionID)).toBe(true)
      } finally {
        await WindowsSandboxDriver.forget(executionID)
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test.skipIf(!existsSync(neverAnswers))(
    "never recovers a profile under a live launcher, however old the record",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-sweep-live-"))
      const executionID = `sweep-live-${Date.now()}`
      const launcherProcess = Bun.spawn([neverAnswers], { stdout: "ignore", stderr: "ignore" })
      try {
        await WindowsSandboxDriver.remember({ request: request(executionID, root), pid: launcherProcess.pid })
        // The writer is gone and the record is ancient: age alone must not authorize a deletion.
        await rewrite(executionID, { hostPid: await deadPid(), startedAt: Date.now() - 30 * 24 * 60 * 60 * 1000 })

        const result = await WindowsSandboxDriver.sweepStaleProfiles({ launcherPath: launcher })

        expect(result.kept).toContain(executionID)
        expect(present(executionID)).toBe(true)
      } finally {
        launcherProcess.kill()
        await launcherProcess.exited
        await WindowsSandboxDriver.forget(executionID)
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "keeps the record when recovery itself fails, so a later sweep can retry",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-sweep-fail-"))
      const executionID = `sweep-fail-${Date.now()}`
      try {
        await WindowsSandboxDriver.remember({ request: request(executionID, root), pid: await deadPid() })
        await rewrite(executionID, { hostPid: await deadPid() })

        // A launcher that cannot run is a failed recovery, not a recovered profile.
        const result = await WindowsSandboxDriver.sweepStaleProfiles({
          launcherPath: path.join(root, "absent-launcher.exe"),
        })

        expect(result.kept).toContain(executionID)
        expect(result.removed).not.toContain(executionID)
        expect(present(executionID)).toBe(true)
        expect(claimPresent(executionID)).toBe(false)
      } finally {
        await WindowsSandboxDriver.forget(executionID)
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "gives one concurrent sweep the record instead of letting two recover it",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-sweep-race-"))
      const executionID = `sweep-race-${Date.now()}`
      try {
        await WindowsSandboxDriver.remember({ request: request(executionID, root), pid: await deadPid() })
        await rewrite(executionID, { hostPid: await deadPid() })

        const [first, second] = await Promise.all([
          WindowsSandboxDriver.sweepStaleProfiles({ launcherPath: launcher }),
          WindowsSandboxDriver.sweepStaleProfiles({ launcherPath: launcher }),
        ])

        // The rename is the claim: exactly one sweep owns the recovery, and neither reports a failure
        // as a removal.
        const removed = [...first.removed, ...second.removed].filter((entry) => entry === executionID)
        expect(removed).toHaveLength(1)
        expect(present(executionID)).toBe(false)
        expect(claimPresent(executionID)).toBe(false)
      } finally {
        await WindowsSandboxDriver.forget(executionID)
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "refuses a record name that describes a path",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-sweep-name-"))
      const executionID = `sweep-name-${Date.now()}`
      try {
        // A record is a file in the registry, so a name that walks out of it is not a record name.
        expect(WindowsSandboxDriver.recordPath("../escaped")).toBeUndefined()
        expect(WindowsSandboxDriver.recordPath("a/b")).toBeUndefined()
        expect(WindowsSandboxDriver.recordPath(`..${String.fromCharCode(92)}escaped`)).toBeUndefined()

        expect(await WindowsSandboxDriver.remember({ request: request("../escaped", root), pid: await deadPid() })).toBe(false)
        expect(await WindowsSandboxDriver.forget("../escaped")).toBe(false)
        expect(existsSync(path.join(path.dirname(WindowsSandboxDriver.recordPath(executionID) ?? ""), "escaped.json"))).toBe(false)
      } finally {
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "skips a corrupt record instead of abandoning the sweep",
    async () => {
      const root = await mkdtemp(path.join(tmpdir(), "openbots-sweep-corrupt-"))
      const validID = `sweep-valid-${Date.now()}`
      const corruptID = `sweep-corrupt-${Date.now()}`
      try {
        await WindowsSandboxDriver.remember({ request: request(validID, root), pid: await deadPid() })
        await rewrite(validID, { hostPid: await deadPid() })
        const directory = path.dirname(WindowsSandboxDriver.recordPath(corruptID) ?? "")
        await mkdir(directory, { recursive: true })
        // A half-written record must not hide the recoverable one next to it.
        await writeFile(path.join(directory, `${corruptID}.json`), "{ not json")

        const result = await WindowsSandboxDriver.sweepStaleProfiles({ launcherPath: launcher })

        expect(result.removed).toContain(validID)
        expect(result.removed).not.toContain(corruptID)
      } finally {
        await WindowsSandboxDriver.forget(validID)
        // A record the driver cannot parse cannot be forgotten either, so the test removes the file
        // it wrote instead of leaving it in the shared registry.
        await rm(path.join(path.dirname(WindowsSandboxDriver.recordPath(corruptID) ?? ""), `${corruptID}.json`), {
          force: true,
        })
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )
})
