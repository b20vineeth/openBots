export * as SandboxShell from "./sandbox.js"

import { spawn, spawnSync } from "node:child_process"
import { realpathSync, writeFileSync } from "node:fs"
import { open, stat } from "node:fs/promises"
import path from "node:path"
import { WindowsSandboxDriver } from "../filesystem/windows-driver.js"

/**
 * Drives one launcher execution: the request goes in on stdin, the structured response comes back on
 * stdout, and the child's combined output goes to a file the child writes through an inherited
 * handle. Nothing here ever runs the command itself, so a launcher failure cannot become an
 * unconfined run.
 */

const MAX_STDOUT = 1024 * 1024
const MAX_STDERR = 64 * 1024
const KILL_GRACE_MS = 1500

/** The exit code the launcher reports for a job it terminated because its deadline elapsed. */
export const TIMEOUT_EXIT = 124

export interface Mapping {
  readonly directory: string
  readonly release: () => void
}

// Drive letters handed out per execution. Letters below M are skipped because an empty removable
// drive can block a mapping attempt, and the set is process-local so two concurrent shells never
// claim the same letter.
const MAPPED_DRIVES = ["Z:", "Y:", "X:", "W:", "V:", "U:", "T:", "S:", "R:", "Q:", "P:", "O:", "N:", "M:"]
const mappings = new Set<string>()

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
export function mapWorkingDirectory(directory: string): Mapping | undefined {
  if (process.platform !== "win32") return undefined
  const target = realpathSync.native(directory).toLowerCase().replace(/[\\/]+$/, "")
  for (const drive of MAPPED_DRIVES) {
    if (mappings.has(drive)) continue
    if (spawnSync("subst", [drive, directory], { stdio: "ignore", windowsHide: true }).status !== 0) continue
    mappings.add(drive)
    const release = () => {
      if (!mappings.delete(drive)) return
      spawnSync("subst", [drive, "/d"], { stdio: "ignore", windowsHide: true })
    }
    // A mapping that does not name this directory is not a usable stand-in, so it is released
    // instead of being reported as one.
    const mapped = realpathSync.native(drive + path.sep).toLowerCase().replace(/[\\/]+$/, "")
    if (mapped !== target) {
      release()
      continue
    }
    return { directory: drive + path.sep, release }
  }
  return undefined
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
}): Run {
  let settle: (outcome: Outcome) => void = () => {}
  let finished = false
  const exited = new Promise<Outcome>((resolve) => {
    settle = (outcome) => {
      if (finished) return
      finished = true
      resolve(outcome)
    }
  })

  const child = spawn(input.launcherPath, [], { stdio: ["pipe", "pipe", "pipe"], windowsHide: true })
  let stdout = ""
  let stderr = ""
  child.stdout.on("data", (chunk: Buffer) => {
    if (stdout.length < MAX_STDOUT) stdout += chunk.toString()
  })
  child.stderr.on("data", (chunk: Buffer) => {
    if (stderr.length < MAX_STDERR) stderr += chunk.toString()
  })
  child.on("error", (error) => settle({ status: "failed", reason: `launcher_error: ${error.message}` }))
  child.on("close", (code) => {
    const response = parse(stdout)
    if (!response) {
      // The launcher died before it could report or clean up. Recovery removes only this expiring
      // execution's ACEs and profile, so a kill can neither leak a profile nor let a retry inherit the
      // rights of the attempt that was interrupted.
      void WindowsSandboxDriver.reconcile({ launcherPath: input.launcherPath, request: input.request })
        .catch(() => false)
        .then(() =>
          settle({ status: "failed", reason: `launcher_invalid_response: exit ${String(code)} ${stderr}`.trim() }),
        )
      return
    }
    // A refusal is reported with its own reason: a request the launcher refused before it could echo
    // the execution id still came from this launcher's stdout, so its code is the answer the caller
    // needs instead of an anonymous mismatch.
    const foreign = response.executionId !== undefined && response.executionId !== input.executionId
    if (response.status === "error" && !foreign)
      return settle({
        status: "failed",
        reason: `launcher_refused: ${response.error?.code ?? "unknown"}${response.error?.message ? `: ${response.error.message}` : ""}`,
      })
    if (response.executionId !== input.executionId)
      return settle({ status: "failed", reason: "launcher_execution_mismatch" })
    if (response.driver !== "windows-appcontainer" || response.confinementVerified !== true)
      return settle({ status: "failed", reason: "launcher_confinement_unverified" })
    if (typeof response.exitCode !== "number") return settle({ status: "failed", reason: "launcher_missing_exit_code" })
    if (response.status === "timeout") return settle({ status: "timeout", exit: response.exitCode })
    if (response.status === "cancelled") return settle({ status: "killed", exit: response.exitCode })
    settle({ status: "exited", exit: response.exitCode })
  })
  child.stdin.end(JSON.stringify(input.request))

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

