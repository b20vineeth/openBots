import { describe, expect, test } from "bun:test"
import { existsSync } from "node:fs"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { WindowsSandboxDriver } from "@openbots/core/filesystem/windows-driver"
import { SandboxShell } from "@openbots/core/shell/sandbox"

// A process that reads nothing, writes nothing and never exits: the shape of a launcher that is
// wedged before it can report, which is the case the watchdog exists for. Remote Desktop is a
// plain Win32 dialog host with no arguments, so the process the launcher started is the process the
// kill must reach (unlike packaged apps, which re-launch under another pid).
const neverAnswers = path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "notepad.exe")
const launcher = path.join(import.meta.dir, "..", "native", "windows-sandbox", "bin", "openbots-sandbox.exe")

const request = (executionID: string, root: string) => ({
  protocolVersion: 2,
  projectId: "openbots-watchdog-test",
  executionId: executionID,
  executable: path.join(process.env.SystemRoot ?? "C:\\Windows", "System32", "cmd.exe"),
  arguments: ["/c", "echo WATCHDOG"],
  workingDirectory: root,
  tempDirectory: root,
  filesystemRoots: [{ path: root, mode: "read-write" }],
  timeoutMs: 10_000,
  outputRoot: root,
  outputFile: path.join(root, "session.out"),
})

const gone = async (pid: number | undefined) => {
  if (pid === undefined) return true
  for (let attempt = 0; attempt < 60; attempt++) {
    try {
      process.kill(pid, 0)
    } catch {
      return true
    }
    await Bun.sleep(50)
  }
  return false
}

describe.skipIf(process.platform !== "win32" || !existsSync(neverAnswers))("sandbox launcher watchdog", () => {
  const workspace = (name: string) => mkdtemp(path.join(tmpdir(), name))

  test(
    "settles a launcher that never answers instead of waiting for it",
    async () => {
      const root = await workspace("openbots-watchdog-silent-")
      const executionID = `watchdog-silent-${Date.now()}`
      const cancelFile = path.join(root, "cancel.flag")
      try {
        const run = SandboxShell.start({
          launcherPath: neverAnswers,
          request: request(executionID, root),
          cancelFile,
          executionId: executionID,
          watchdogMs: 700,
        })
        const started = Date.now()
        const outcome = await run.exited
        const elapsed = Date.now() - started

        // The watchdog plus its kill grace, with room for a loaded machine, but far below "forever".
        expect(elapsed).toBeLessThan(15_000)
        expect(outcome.status).toBe("failed")
        expect(outcome.status === "failed" ? outcome.reason : "").toContain("launcher_watchdog_timeout")
        // The cancel flag is written before the kill, so the launcher side sees the same intent.
        expect(existsSync(cancelFile)).toBe(true)
        // The process the watchdog stopped is gone, not merely detached.
        expect(await gone(run.pid)).toBe(true)
      } finally {
        await WindowsSandboxDriver.forget(executionID)
        await rm(root, { recursive: true, force: true })
      }
    },
    30_000,
  )

  test(
    "does not fire while a real launcher is still working",
    async () => {
      const root = await workspace("openbots-watchdog-live-")
      const executionID = `watchdog-live-${Date.now()}`
      try {
        const verification = await WindowsSandboxDriver.verify({ launcherPath: launcher })
        if (!verification.enforced) throw new Error(`launcher unavailable: ${verification.reason}`)
        const run = SandboxShell.start({
          launcherPath: launcher,
          request: request(executionID, root),
          cancelFile: path.join(root, "cancel.flag"),
          executionId: executionID,
          // A real launch takes seconds here; the production bound is the command window plus a
          // minute, so a bound this tight still must not fire before the launcher answers.
          watchdogMs: 20_000,
        })

        expect(await run.exited).toEqual({ status: "exited", exit: 0 })
        expect(await gone(run.pid)).toBe(true)
        // A settled execution leaves no record for a later sweep to chase. Forgetting is cleanup that
        // follows the outcome, so it is given a moment rather than expected in the same tick.
        await Bun.sleep(500)
        expect(existsSync(WindowsSandboxDriver.recordPath(executionID) ?? "")).toBe(false)
      } finally {
        await WindowsSandboxDriver.forget(executionID)
        // Verifying here caches a successful driver for the whole process, which changes what a
        // policy test elsewhere in the run sees. The cache is left as it was found.
        WindowsSandboxDriver.reset()
        await rm(root, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test(
    "keeps watchdog state per execution",
    async () => {
      const silentRoot = await workspace("openbots-watchdog-silent2-")
      const quietRoot = await workspace("openbots-watchdog-quiet2-")
      const silentID = `watchdog-silent2-${Date.now()}`
      const quietID = `watchdog-quiet2-${Date.now()}`
      try {
        const verification = await WindowsSandboxDriver.verify({ launcherPath: launcher })
        if (!verification.enforced) throw new Error(`launcher unavailable: ${verification.reason}`)
        const silent = SandboxShell.start({
          launcherPath: neverAnswers,
          request: request(silentID, silentRoot),
          cancelFile: path.join(silentRoot, "cancel.flag"),
          executionId: silentID,
          watchdogMs: 700,
        })
        const quiet = SandboxShell.start({
          launcherPath: launcher,
          request: request(quietID, quietRoot),
          cancelFile: path.join(quietRoot, "cancel.flag"),
          executionId: quietID,
          watchdogMs: 20_000,
        })

        // The healthy execution settles on its own while the silent one is still being stopped.
        expect(await quiet.exited).toEqual({ status: "exited", exit: 0 })
        const stalled = await silent.exited
        expect(stalled.status === "failed" ? stalled.reason : "").toContain("launcher_watchdog_timeout")
      } finally {
        WindowsSandboxDriver.reset()
        await WindowsSandboxDriver.forget(silentID)
        await WindowsSandboxDriver.forget(quietID)
        await rm(silentRoot, { recursive: true, force: true })
        await rm(quietRoot, { recursive: true, force: true })
      }
    },
    120_000,
  )

  test.skipIf(!existsSync(neverAnswers))(
    "does not let a settled execution's watchdog stop a later one",
    async () => {
      const firstRoot = await workspace("openbots-watchdog-first-")
      const secondRoot = await workspace("openbots-watchdog-second-")
      const firstID = `watchdog-first-${Date.now()}`
      const secondID = `watchdog-second-${Date.now()}`
      let later: ReturnType<typeof SandboxShell.start> | undefined
      try {
        const verification = await WindowsSandboxDriver.verify({ launcherPath: launcher })
        if (!verification.enforced) throw new Error(`launcher unavailable: ${verification.reason}`)
        const first = SandboxShell.start({
          launcherPath: launcher,
          request: request(firstID, firstRoot),
          cancelFile: path.join(firstRoot, "cancel.flag"),
          executionId: firstID,
          // A bound long enough to survive this launch and then outlive it.
          watchdogMs: 3_000,
        })
        expect(await first.exited).toEqual({ status: "exited", exit: 0 })

        later = SandboxShell.start({
          launcherPath: neverAnswers,
          request: request(secondID, secondRoot),
          cancelFile: path.join(secondRoot, "cancel.flag"),
          executionId: secondID,
          watchdogMs: 30_000,
        })
        // Wait past the first execution's bound: its timer must already be disarmed.
        await Bun.sleep(3_500)
        expect(await gone(later.pid)).toBe(false)
        later.cancel()
        expect((await later.exited).status).toBe("failed")
      } finally {
        WindowsSandboxDriver.reset()
        await WindowsSandboxDriver.forget(firstID)
        await WindowsSandboxDriver.forget(secondID)
        await rm(firstRoot, { recursive: true, force: true })
        await rm(secondRoot, { recursive: true, force: true })
      }
    },
    120_000,
  )
})
