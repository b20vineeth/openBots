export * as SandboxShell from "./sandbox.js"

import { spawn, spawnSync } from "node:child_process"
import { realpathSync, writeFileSync } from "node:fs"
import { open, stat } from "node:fs/promises"
import path from "node:path"
import { WindowsSandboxDriver } from "../filesystem/windows-driver.js"
import { SandboxDrive } from "./drive.js"

/**
 * Drives one launcher execution: the request goes in on stdin, the structured response comes back on
 * stdout, and the child's combined output goes to a file the child writes through an inherited
 * handle. Nothing here ever runs the command itself, so a launcher failure cannot become an
 * unconfined run.
 */

const MAX_STDOUT = 1024 * 1024
const MAX_STDERR = 64 * 1024
const KILL_GRACE_MS = 1500

/**
 * How long a launcher may stay silent past the deadline it was given before the host stops waiting.
 * The deadline itself is enforced by the launcher, so a wedged launcher is exactly the process that
 * never reaches it. The margin is for a real launcher's own teardown, not for slow commands.
 */
export const WATCHDOG_GRACE_MS = 60_000

/** The exit code the launcher reports for a job it terminated because its deadline elapsed. */
export const TIMEOUT_EXIT = 124

export type Mapping =
  | { readonly state: "mapped"; readonly directory: string; readonly release: () => void }
  | { readonly state: "unavailable"; readonly reason: string }

/**
 * Gives one authorized directory a drive root of its own, or nothing when that is not possible.
 *
 * Confined PowerShell cannot adopt a working directory whose ancestors lie outside the grant: it
 * reports access denied from `Set-Location` even when the directory itself is readable, falls back
 * to the drive root, and resolves every relative path there. A mapped root adds no access - the
 * grants and their ACLs are untouched, and the mapping names the same authorized directory - it only
 * removes the unreadable ancestors from the path. The mapping is session-scoped, so it is created for
 * one execution and removed when that execution settles.
 */
export function mapWorkingDirectory(directory: string, owner?: SandboxDrive.Owner): Mapping | undefined {
  if (process.platform !== "win32") return undefined
  // Recovery runs before allocation (throttled, not once per process), so drives an earlier OpenBots
  // process leaked are released instead of being waited out or reused as if they were free.
  reconcile()
  const acquired = SandboxDrive.acquire({ directory, host, ledger: SandboxDrive.ledgerPath(), ...owner })
  if (acquired.state === "exhausted") return { state: "unavailable", reason: SandboxDrive.exhaustedMessage(acquired.occupied) }
  // An unrecorded mapping is never exposed: an untracked drive is the leak recovery cannot attribute.
  if (acquired.state === "unavailable") return { state: "unavailable", reason: acquired.reason }
  return { state: "mapped", directory: acquired.lease.drive + path.sep, release: acquired.lease.release }
}

/**
 * Releases substituted drives left by a process that died and sweeps expired scratch directories.
 *
 * Startup calls it with `force`, so residue from the previous run is reclaimed before the first
 * command. The request path calls it throttled instead of once per process: a long-lived backend must
 * still reclaim a letter another process leaked after this one started.
 */
export function reconcile(options: { readonly force?: boolean } = {}) {
  if (process.platform !== "win32")
    return { released: [], retained: 0, unattributed: [], swept: 0 }
  const now = Date.now()
  if (!options.force && now - reconciledAt < RECONCILE_INTERVAL_MS)
    return { released: [], retained: 0, unattributed: [], swept: 0 }
  reconciledAt = now
  // Identifying a reused pid needs the other process's start time, which only the platform can
  // answer. Without it the entry stays unverifiable and is retained.
  return SandboxDrive.reconcile({
    host,
    ledger: SandboxDrive.ledgerPath(),
    startOf: SandboxDrive.startTimeOf,
    now,
  })
}

let reconciledAt = 0
const RECONCILE_INTERVAL_MS = 5_000

/** The session's real drive table. Exported so crash-recovery tests exercise the same allocation path. */
export const host: SandboxDrive.Host = {
  list: () => mappings(),
  map: (drive, directory) =>
    spawnSync("subst", [drive, directory], { stdio: "ignore", windowsHide: true }).status === 0,
  unmap: (drive) => {
    // `subst <drive> /d` can hang when the mapped directory was already removed (observed on Windows
    // with a deleted target). Recovery runs on the request path, so an unbounded call would freeze
    // the whole backend instead of reclaiming one stale letter.
    spawnSync("subst", [drive, "/d"], { stdio: "ignore", windowsHide: true, timeout: 10_000 })
  },
  verify: (drive, directory) => sameDirectory(drive + path.sep, directory),
}

/**
 * Compares two locations through the filesystem. A drive root that cannot be resolved (its target is
 * gone) is not this directory.
 */
function sameDirectory(left: string, right: string) {
  try {
    return normalize(resolved(left)) === normalize(resolved(right))
  } catch {
    return false
  }
}

const resolved = (value: string) => realpathSync.native(value)

const normalize = (value: string) => value.toLowerCase().replace(/[\\/]+$/, "")

/** The session's substitution table, as `subst` reports it (`Z:\: => C:\directory`). */
function mappings(): ReadonlyArray<SandboxDrive.Mapping> {
  const listed = spawnSync("subst", [], { encoding: "utf8", windowsHide: true })
  if (listed.status !== 0 || typeof listed.stdout !== "string") return []
  return listed.stdout.split(/\r?\n/).flatMap((line) => {
    const match = /^([A-Z]):\\+:\s*=>\s*(.+)$/i.exec(line.trim())
    if (match?.[1] === undefined || match[2] === undefined) return []
    return [{ drive: match[1] + ":", target: match[2].trim() }]
  })
}

export type Outcome =
  | {
      readonly status: "exited" | "timeout" | "killed"
      readonly exit?: number
      readonly signal?: string
    }
  | { readonly status: "failed"; readonly reason: string }

export interface Run {
  readonly pid: number | undefined
  readonly exited: Promise<Outcome>
  /** Asks the launcher to terminate the whole job through its session-owned cancel file. */
  readonly cancel: () => void
  /** Cancels and, if the launcher does not exit in time, kills it; closing it kills the job. */
  readonly stop: () => Promise<void>
}

export function start(input: {
  readonly launcherPath: string
  readonly request: Readonly<Record<string, unknown>>
  readonly cancelFile: string
  readonly executionId: string
  /** Bound on the launcher staying silent. Defaults to the grace margin alone for direct callers. */
  readonly watchdogMs?: number
}): Run {
  let settle: (outcome: Outcome) => void = () => {}
  let finished = false
  let watchdog: ReturnType<typeof setTimeout> | undefined
  let watchdogFired = false
  let childExited = false
  const watchdogMs = input.watchdogMs ?? WATCHDOG_GRACE_MS
  const watchdogReason = () => `launcher_watchdog_timeout: no response after ${watchdogMs}ms`
  // Every outcome disarms the watchdog, so a settled execution cannot later kill an unrelated child.
  const finish = (outcome: Outcome) => {
    if (watchdog !== undefined) clearTimeout(watchdog)
    watchdog = undefined
    settle(outcome)
  }
  const exited = new Promise<Outcome>((resolve) => {
    settle = (outcome) => {
      if (finished) return
      finished = true
      resolve(outcome)
    }
  })

  const child = spawn(input.launcherPath, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
  // The record is what lets a later sweep recover this execution's profile if this process dies
  // before the launcher reports. It is not needed once the execution settles.
  void WindowsSandboxDriver.remember({ request: input.request, pid: child.pid }).catch(() => false)
  let stdout = ""
  let stderr = ""
  child.stdout.on("data", (chunk: Buffer) => {
    if (stdout.length < MAX_STDOUT) stdout += chunk.toString()
  })
  child.stderr.on("data", (chunk: Buffer) => {
    if (stderr.length < MAX_STDERR) stderr += chunk.toString()
  })
  // Recorded before the close event so a delayed escalation can tell "this child is gone" from
  // "this pid was reused".
  child.on("exit", () => {
    childExited = true
  })
  child.on("error", (error) => {
    void WindowsSandboxDriver.forget(input.executionId)
    finish({ status: "failed", reason: `launcher_error: ${error.message}` })
  })
  child.on("close", (code, signal) => {
    const response = parse(stdout)
    if (!response) {
      // The launcher died before it could report or clean up. Recovery removes only this expiring
      // execution's ACEs and profile, so a kill can neither leak a profile nor let a retry inherit the
      // rights of the attempt that was interrupted.
      void WindowsSandboxDriver.reconcile({ launcherPath: input.launcherPath, request: input.request })
        .catch(() => false)
        .then((recovered) => {
          // A recovered execution leaves nothing for a sweep to finish, so its record goes too. A
          // failed recovery keeps the record: that is the case the next sweep exists for.
          if (recovered) void WindowsSandboxDriver.forget(input.executionId)
          finish({
            status: "failed",
            reason: watchdogFired ? watchdogReason() : failureReason(code, signal, stderr),
          })
        })
      return
    }
    // A refusal is reported with its own reason: a request the launcher refused before it could echo
    // the execution id still came from this launcher's stdout, so its code is the answer the caller
    // needs instead of an anonymous mismatch.
    // The launcher answered, so it cleaned up after itself on every path it controls.
    void WindowsSandboxDriver.forget(input.executionId)
    const foreign = response.executionId !== undefined && response.executionId !== input.executionId
    if (response.status === "error" && !foreign)
      return finish({
        status: "failed",
        reason: `launcher_refused: ${response.error?.code ?? "unknown"}${response.error?.message ? `: ${response.error.message}` : ""}`,
      })
    if (response.executionId !== input.executionId)
      return finish({ status: "failed", reason: "launcher_execution_mismatch" })
    if (response.driver !== "windows-appcontainer" || response.confinementVerified !== true)
      return finish({ status: "failed", reason: "launcher_confinement_unverified" })
    if (typeof response.exitCode !== "number") return finish({ status: "failed", reason: "launcher_missing_exit_code" })
    if (response.status === "timeout") return finish({ status: "timeout", exit: response.exitCode })
    if (response.status === "cancelled") return finish({ status: "killed", exit: response.exitCode })
    finish({ status: "exited", exit: response.exitCode })
  })
  child.stdin.end(JSON.stringify(input.request))

  // A launcher that never answers cannot hold the execution open: the command deadline lives inside
  // the launcher, so a wedged launcher is precisely the process that never enforces it. The cancel
  // file asks it to stop the job; the kill is the backstop; and the outcome is settled locally because
  // a wedged child can defer its close event indefinitely.
  watchdog = setTimeout(() => {
    if (finished) return
    watchdogFired = true
    try {
      writeFileSync(input.cancelFile, "cancel")
    } catch {
      // The kill below does not depend on the flag being writable.
    }
    child.kill()
    // A kill can report success and still leave the process behind (a packaged or re-launched child
    // is not the process that was spawned), so the escalation is by pid. It is skipped once this
    // child has exited: a released pid can belong to an unrelated process, and signalling that one
    // would be worse than leaving a wedged child alone.
    setTimeout(() => {
      if (finished) return
      if (!childExited && child.pid !== undefined) {
        try {
          process.kill(child.pid, "SIGKILL")
        } catch {
          // Already gone: the outcome below is what the caller needs either way.
        }
      }
      setTimeout(() => finish({ status: "failed", reason: watchdogReason() }), KILL_GRACE_MS)
    }, KILL_GRACE_MS)
  }, watchdogMs)

  // The cancel file is the normal path; the kill is the backstop that holds even when the launcher
  // cannot observe the file. Closing the launcher kills the job object, so neither path can leave a
  // surviving descendant.
  const cancel = () => {
    if (finished) return
    try {
      writeFileSync(input.cancelFile, "cancel")
    } catch {
      // Fall through to the kill backstop below.
    }
    const timer = setTimeout(() => child.kill(), KILL_GRACE_MS)
    exited.then(() => clearTimeout(timer), () => clearTimeout(timer))
  }

  const stop = async () => {
    cancel()
    await exited
  }

  return { pid: child.pid, exited, cancel, stop }
}

/**
 * Why a launcher produced no usable response.
 *
 * A null exit code means the process was terminated instead of exiting, which is a different fact
 * from an unparsable answer: a launcher killed while it was still working (a caller deadline, a job
 * teardown, or something outside this process) must not read as a corrupt response, or a caller
 * cannot tell a slow launch from a broken one. The terminating signal and the launcher's own stderr
 * are kept for the same reason.
 */
export function failureReason(code: number | null, signal: string | null, stderr: string) {
  const detail = stderr.trim()
  const suffix = detail === "" ? "" : ` ${detail}`
  if (code === null) return `launcher_terminated: signal ${signal ?? "unknown"}${suffix}`
  return `launcher_invalid_response: exit ${code}${suffix}`
}

interface Response {
  readonly status?: string
  readonly driver?: string
  readonly confinementVerified?: boolean
  readonly exitCode?: number
  readonly executionId?: string
  readonly error?: { readonly code?: string; readonly message?: string }
}

function parse(text: string): Response | undefined {
  try {
    const parsed: unknown = JSON.parse(text)
    if (typeof parsed !== "object" || parsed === null) return undefined
    return parsed as Response
  } catch {
    return undefined
  }
}

/**
 * Follows the launcher's output file and maintains byte and newline counts. The file is read in
 * bounded chunks from the last known offset, so a command that writes a gigabyte costs memory per
 * chunk, not per file. Output persistence is the file itself; nothing is copied.
 */
export function follow(input: {
  readonly file: string
  readonly active: { size: number; newlines: number }
  readonly finished: Promise<unknown>
  readonly intervalMs?: number
  readonly chunkBytes?: number
}): { readonly done: Promise<void>; readonly stop: () => void } {
  const intervalMs = input.intervalMs ?? 40
  const chunkBytes = input.chunkBytes ?? 256 * 1024
  let stopped = false
  let settled = false
  input.finished.then(
    () => {
      settled = true
    },
    () => {
      settled = true
    },
  )

  const read = async () => {
    while (true) {
      const stats = await stat(input.file).catch(() => undefined)
      if (!stats || stats.size <= input.active.size) return
      const length = Math.min(chunkBytes, stats.size - input.active.size)
      const buffer = Buffer.alloc(length)
      const handle = await open(input.file, "r").catch(() => undefined)
      if (!handle) return
      try {
        const { bytesRead } = await handle.read(buffer, 0, length, input.active.size)
        if (bytesRead === 0) return
        input.active.size += bytesRead
        const view = buffer.subarray(0, bytesRead)
        for (let index = view.indexOf(10); index !== -1; index = view.indexOf(10, index + 1)) input.active.newlines++
        if (bytesRead < length) return
      } finally {
        await handle.close()
      }
    }
  }

  const done = (async () => {
    while (!stopped) {
      await read()
      if (settled) {
        // The launcher has closed the sink; one more pass captures what it flushed last.
        await read()
        return
      }
      await new Promise((resolve) => setTimeout(resolve, intervalMs))
    }
  })()

  return {
    done,
    stop: () => {
      stopped = true
    },
  }
}

