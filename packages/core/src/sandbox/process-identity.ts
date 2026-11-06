export * as ProcessIdentity from "./process-identity.js"

import { spawnSync } from "node:child_process"

/**
 * An OS-backed identity for a process. A PID alone is not an identity: Windows and Unix both reuse
 * PIDs, so terminating "whatever has the recorded PID" can kill an unrelated process. The start time
 * is read from the operating system and compared before anything is terminated.
 */

export function startTime(pid: number): string | undefined {
  if (!Number.isInteger(pid) || pid <= 0) return undefined
  if (process.platform === "win32") {
    const result = spawnSync(
      "powershell.exe",
      ["-NoProfile", "-NonInteractive", "-Command", `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')`],
      { encoding: "utf8", windowsHide: true, timeout: 10_000 },
    )
    return normalize(result.stdout)
  }
  const result = spawnSync("ps", ["-p", String(pid), "-o", "lstart="], { encoding: "utf8", timeout: 10_000 })
  if (result.status !== 0) return undefined
  return normalize(result.stdout)
}

export function alive(pid: number) {
  if (!Number.isInteger(pid) || pid <= 0) return false
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    // EPERM means the process exists and belongs to someone else; that is still "not ours".
    return typeof error === "object" && error !== null && "code" in error && error.code === "EPERM"
  }
}

/** Whether the live process is the one the registry recorded, not a later process with the same PID. */
export function matches(pid: number, recorded: string | undefined) {
  if (recorded === undefined) return false
  const current = startTime(pid)
  if (current === undefined) return false
  return current === recorded
}

function normalize(text: string | null | undefined) {
  const value = (text ?? "").trim()
  return value.length === 0 ? undefined : value
}
