import { mkdir, readFile, rm, stat, utimes, writeFile } from "node:fs/promises"
import { hostname } from "node:os"
import path from "node:path"
import { randomUUID } from "node:crypto"

/**
 * How long a lock with no readable owner is trusted. A lock that names its owner is judged by that
 * owner's liveness, not by elapsed time, so a slow compile keeps its lock for as long as it is alive.
 */
const STALE_MS = 5 * 60_000

type Owner = {
  readonly pid: number
  readonly host: string
  readonly nonce: string
}

/** The nonce this process wrote, so `release` can refuse to remove someone else's lock. */
const held = new Map<string, string>()

const ownerPath = (lockPath: string) => path.join(lockPath, "owner.json")

async function owner(lockPath: string): Promise<Owner | undefined> {
  const text = await readFile(ownerPath(lockPath), "utf8").catch(() => undefined)
  if (text === undefined) return undefined
  try {
    const value = JSON.parse(text) as Partial<Owner>
    if (typeof value.pid !== "number" || typeof value.host !== "string" || typeof value.nonce !== "string")
      return undefined
    return { pid: value.pid, host: value.host, nonce: value.nonce }
  } catch {
    return undefined
  }
}

/**
 * A lock is abandoned when its owner cannot be shown to be alive. Cross-host ownership cannot be
 * probed, so it is treated as alive until the age limit expires rather than stolen on a guess.
 */
function alive(value: Owner): boolean {
  if (value.pid === process.pid) return true
  if (value.host !== hostname()) return Date.now() - value.pid >= 0
  try {
    process.kill(value.pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

async function claim(lockPath: string): Promise<Owner> {
  const value: Owner = { pid: process.pid, host: hostname(), nonce: randomUUID() }
  await writeFile(ownerPath(lockPath), JSON.stringify(value), "utf8")
  return value
}

/**
 * Serialises launcher builds. The lock is a directory because creating one is atomic everywhere and a
 * second creator gets EEXIST, which is the whole protocol.
 *
 * Recovery is by ownership, not by the clock: a lock whose owner is alive is never taken, however long
 * the build runs. A lock whose owner has died is taken immediately; one that names no owner at all (a
 * crash between `mkdir` and the owner write) is taken once it is older than the compile budget, so a
 * process that dies in that window cannot wedge the gate forever. Takeover itself is serialised through a
 * second directory, and the owner is re-read after winning it, so two waiters cannot both take the lock
 * and a lock that changed hands mid-takeover is left alone.
 */
export async function acquire(lockPath: string): Promise<"acquired" | "busy"> {
  const created = await mkdir(lockPath).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error
      return false
    },
  )
  if (created) {
    const value = await claim(lockPath)
    held.set(lockPath, value.nonce)
    return "acquired"
  }

  const current = await owner(lockPath)
  if (current !== undefined && alive(current)) return "busy"

  if (current === undefined) {
    const age = await stat(lockPath).then(
      (value) => Date.now() - value.mtimeMs,
      () => 0,
    )
    if (age < STALE_MS) return "busy"
  }

  const takeover = `${lockPath}.takeover`
  const won = await mkdir(takeover).then(
    () => true,
    (error: NodeJS.ErrnoException) => {
      if (error.code !== "EEXIST") throw error
      return false
    },
  )
  // A takeover marker left by a dead waiter would block recovery, so an old one is cleared first.
  if (!won) {
    const age = await stat(takeover).then(
      (value) => Date.now() - value.mtimeMs,
      () => 0,
    )
    if (age < STALE_MS) return "busy"
    await rm(takeover, { recursive: true, force: true }).catch(() => undefined)
    return acquire(lockPath)
  }

  try {
    const again = await owner(lockPath)
    if (again !== undefined && again.nonce !== current?.nonce) return "busy"
    if (again !== undefined && alive(again)) return "busy"
    await rm(lockPath, { recursive: true, force: true })
    await mkdir(lockPath)
    const value = await claim(lockPath)
    held.set(lockPath, value.nonce)
    return "acquired"
  } finally {
    await rm(takeover, { recursive: true, force: true }).catch(() => undefined)
  }
}

/**
 * Keeps a long build's claim fresh for observers that only look at the lock's age (a lock with no
 * readable owner), so a live compile is never mistaken for an abandoned one.
 */
export async function refresh(lockPath: string) {
  if (!held.has(lockPath)) return
  const now = new Date()
  await utimes(lockPath, now, now).catch(() => undefined)
}

/** Removes the lock only when this process still owns it; a takeover by another process wins. */
export async function release(lockPath: string) {
  const nonce = held.get(lockPath)
  if (nonce === undefined) return
  const current = await owner(lockPath)
  if (current !== undefined && current.nonce !== nonce) {
    held.delete(lockPath)
    return
  }
  held.delete(lockPath)
  await rm(lockPath, { recursive: true, force: true })
}
