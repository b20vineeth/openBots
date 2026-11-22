import { existsSync, readdirSync, rmSync, statSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"

import { readRegistration } from "./backend"

/**
 * Reclaims abandoned Electron test profiles.
 *
 * Every harness launch creates a throwaway profile with `mkdtemp` and is supposed to remove it. A run
 * that is killed, times out or crashes never gets there, so the profiles accumulate - each one holds
 * the staged CLI, a session database and logs, tens of megabytes at a time.
 *
 * A directory name is not ownership: a person may have a directory that happens to look like this,
 * and an active run's profile must survive however old it looks. A profile is therefore reclaimable
 * only when this fixture can prove it created it (it contains the service files `prepare()` writes, or
 * a staged copy of this product's CLI) and no application is driving a process inside it. Termination
 * and removal stay bounded, and a profile that cannot be provably released is reported, never deleted.
 */

export const PREFIX = "openbots-settings-e2e-"

/** How old an abandoned profile must be before it is reclaimed. */
export const DEFAULT_MAX_AGE_MS = 24 * 60 * 60 * 1000

/** Bound on profiles examined in one sweep. */
const SWEEP_LIMIT = 64

/** The registration file `prepare()` writes, which also names the service this profile owns. */
const REGISTRATION = path.join("desktop", "openbots", "service-local.json")

/** The service files the fixture writes into each profile it creates. */
const MARKERS = [
  REGISTRATION,
  path.join("config", "openbots", "service.json"),
  path.join("config", "openbots", "service-local.json"),
]

export interface Os {
  readonly alive: (pid: number) => boolean
  /** The image path the OS reports for a live process; registered PIDs are verified against it. */
  readonly imageOf: (pid: number) => string | undefined
  readonly terminate: (pid: number) => void
  /**
   * The process that started this one. A service whose launcher is gone is an orphan the application
   * never got to stop, which is the case this sweep exists for. Absent when the platform cannot say,
   * and then a live service is treated as active rather than assumed abandoned.
   */
  readonly parentOf?: (pid: number) => number | undefined
  /**
   * Processes whose image lives inside a directory. The adapter must resolve this from one bounded
   * inventory snapshot, never by walking the process table per directory, and must verify the image
   * path itself - a registration file can be gone while the service it started is still running.
   */
  readonly find?: (directory: string) => ReadonlyArray<number>
}

export interface Removed {
  readonly profile: string
  /** The service this sweep stopped before removing the profile, when one was still running. */
  readonly stopped?: number
}

export interface Swept {
  readonly removed: ReadonlyArray<Removed>
  /** Profiles kept because an application still drives a process inside them. */
  readonly active: ReadonlyArray<string>
  /** Directories that looked like profiles but carry no evidence this fixture created them. */
  readonly unverified: ReadonlyArray<string>
  /** Profiles kept because they are newer than the age bound, or still held by an exiting process. */
  readonly retained: ReadonlyArray<string>
}

export function sweepProfiles(input: {
  readonly root?: string
  readonly maxAgeMs?: number
  readonly now?: number
  readonly os: Os
  readonly keep?: ReadonlyArray<string>
  readonly limit?: number
}): Swept {
  const root = path.resolve(input.root ?? tmpdir())
  const maxAgeMs = input.maxAgeMs ?? DEFAULT_MAX_AGE_MS
  const now = input.now ?? Date.now()
  const keep = new Set((input.keep ?? []).map(normalize))
  const entries = list(root)
  const removed: Removed[] = []
  const active: string[] = []
  const unverified: string[] = []
  const retained: string[] = []

  // The bound applies to profiles, not to everything the temporary root holds: slicing first would
  // let unrelated entries consume the whole budget and silently skip every profile.
  const candidates = entries
    .filter((entry) => entry.directory && entry.name.startsWith(PREFIX))
    .slice(0, input.limit ?? SWEEP_LIMIT)

  for (const entry of candidates) {
    const profile = path.join(root, entry.name)

    if (keep.has(normalize(profile))) continue

    // Ownership evidence, not the directory name: the profile must carry the service files this
    // fixture writes, or a staged copy of this product's CLI. A directory a person happened to name
    // this way is left alone.
    if (!MARKERS.some((marker) => existsSync(path.join(profile, marker))) && !stagedCli(profile)) {
      unverified.push(profile)
      continue
    }

    // A process running from an image inside this profile is this profile's own service: the image
    // path is ownership evidence a directory name cannot provide. The registration is preferred
    // because it is the exact service this profile started; the inventory covers a profile whose
    // registration was already removed while its service kept running.
    const running = runningFrom(profile, input.os) ?? input.os.find?.(profile)[0]

    if (running !== undefined && parentRunning(running, input.os)) {
      // An application is still driving it, so this is an active run however old it looks.
      active.push(profile)
      continue
    }

    const stats = statSync(profile, { throwIfNoEntry: false })

    if (stats === undefined || now - stats.mtimeMs < maxAgeMs) {
      // A recent profile keeps its running service: the application may have only just exited.
      retained.push(profile)
      continue
    }

    // An orphaned service outlived the application that owned it, so it is stopped before its profile
    // can be removed. A profile still held by a process that is only now exiting is retained, and the
    // next pass finishes it.
    if (running !== undefined) input.os.terminate(running)

    if (!remove(profile)) {
      retained.push(profile)
      continue
    }

    removed.push(running === undefined ? { profile } : { profile, stopped: running })
  }

  return { removed, active, unverified, retained }
}

/**
 * Whether the profile holds a copy of this product's CLI, which the fixture stages before it launches
 * anything. It is the same image a running service executes from, so it survives a removed
 * registration and is still proof that this profile is ours.
 */
function stagedCli(profile: string) {
  const root = path.join(profile, "desktop", "cli")
  const image = process.platform === "win32" ? "openbots-cli.exe" : "openbots-cli"

  try {
    return readdirSync(root, { withFileTypes: true }).some(
      (entry) => entry.isDirectory() && existsSync(path.join(root, entry.name, image)),
    )
  } catch {
    return false
  }
}

/** Whether the application that started this service is still running. */
function parentRunning(pid: number, os: Os) {
  const parent = os.parentOf?.(pid)

  return parent !== undefined && parent > 0 && os.alive(parent)
}

/** The PID a profile's registration names, when a live process runs from an image inside it. */
function runningFrom(profile: string, os: Os) {
  const pid = readRegistration(path.join(profile, REGISTRATION))?.pid

  if (pid === undefined) return undefined

  if (!os.alive(pid)) return undefined

  if (!inside(profile, os.imageOf(pid))) return undefined

  return pid
}

/** Whether a process image lives under a directory, so a sibling with the same prefix does not match. */
export function inside(root: string, image: string | undefined) {
  if (image === undefined || image.trim().length === 0) return false

  const boundary = normalize(path.resolve(root))

  return normalize(path.resolve(image)).startsWith(boundary + path.sep)
}

function list(root: string): Array<{ name: string; directory: boolean }> {
  try {
    return readdirSync(root, { withFileTypes: true })
      .map((entry) => ({ name: entry.name, directory: entry.isDirectory() }))
      .sort((left, right) => left.name.localeCompare(right.name))
  } catch {
    return []
  }
}

function remove(profile: string) {
  try {
    rmSync(profile, { recursive: true, force: true })

    return true
  } catch {
    // A file still held by an exiting process is left for the next sweep, never forced further.
    return false
  }
}

const normalize = (value: string) => value.replace(/[\\/]+$/, "").toLowerCase()
