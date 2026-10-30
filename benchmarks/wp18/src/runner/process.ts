import { $ } from "bun"

/** Process-tree primitives. Windows has no process groups, so it uses taskkill /T. */

export function isAlive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function killTree(pid: number) {
  if (process.platform === "win32") {
    await $`taskkill /PID ${pid} /T /F`.nothrow().quiet()
    return
  }
  // Negative pid signals the process group when the child was spawned detached.
  try {
    process.kill(-pid, "SIGKILL")
  } catch {
    await $`pkill -P ${pid}`.nothrow().quiet()
    process.kill(pid, "SIGKILL")
  }
}

export async function waitForExit(pid: number, timeoutMs: number, intervalMs = 100) {
  const started = performance.now()
  while (performance.now() - started < timeoutMs) {
    if (!isAlive(pid)) return Math.round(performance.now() - started)
    await Bun.sleep(intervalMs)
  }
  return null
}
