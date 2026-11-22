export * as ProcessLifecycle from "./lifecycle.js"

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
import { dirname, resolve, sep } from "node:path"

/**
 * Ownership records for the long-lived processes this product starts.
 *
 * A service that outlives the application that started it is the normal design, which means an
 * interrupted application leaves a running service nobody is talking to. Recognising that state
 * needs more than a process name: a name can be an unrelated program, and a PID can be reused by an
 * unrelated program between one sweep and the next.
 *
 * A record therefore stores the OS-reported start time of the process it describes and the only
 * directory that process's image may live under. Sweeping terminates a process only when all three
 * agree: it is still the same process (same start time), it is provably ours (its image is inside the
 * recorded root), and the instance that started it is gone. Anything that cannot be verified is
 * reported and kept, because terminating a process this product cannot identify is worse than
 * leaving one behind.
 */

export interface Owned {
  /** The service this process runs, so a record is attributable beyond its pid. */
  readonly serviceID: string
  /** The state directory this instance owns; its image must live inside it. */
  readonly root: string
  readonly pid: number
  /** OS-reported start time. Compared before anything is signalled, which defeats a reused pid. */
  readonly startedAt: string
  /** The process that started this service, so an abandoned service is recognisable. */
  readonly parentPid?: number
  readonly parentStartedAt?: string
  readonly recordedAt: number
}

export interface Os {
  readonly alive: (pid: number) => boolean
  readonly startOf: (pid: number) => string | undefined
  /** The image path the operating system reports for a live process, never a name match. */
  readonly imageOf: (pid: number) => string | undefined
  readonly terminate: (pid: number) => void
}

export type Reclaimed = {
  readonly serviceID: string
  readonly pid: number
  readonly reason: "parent_gone"
}

export type Skipped = {
  readonly serviceID: string
  readonly pid: number
  readonly reason: "pid_reused" | "ownership_unverified" | "invalid_record"
}

export interface Swept {
  /** Processes this sweep terminated, after proving they were ours and abandoned. */
  readonly reclaimed: ReadonlyArray<Reclaimed>
  /** Services kept because the instance that owns them is still running. */
  readonly retained: ReadonlyArray<string>
  /** Records that were dropped without signalling anything, and why. */
  readonly skipped: ReadonlyArray<Skipped>
}

/** Bound on records examined in one sweep, so a corrupt registry cannot make the sweep unbounded. */
const SWEEP_LIMIT = 128

export function load(file: string): Owned[] {
  if (!existsSync(file)) return []
  const parsed = parse(file)
  if (!Array.isArray(parsed)) return []
  // A record this build cannot interpret cannot authorize terminating anything, but it is also the
  // only trace of that process, so it stays in the file rather than being filtered out here.
  return parsed.filter(isOwned)
}

export function record(file: string, owned: Owned) {
  write(file, [...load(file).filter((entry) => entry.pid !== owned.pid || entry.root !== owned.root), owned])
  return owned
}

export function forget(file: string, pid: number) {
  const records = load(file)
  const kept = records.filter((entry) => entry.pid !== pid)
  if (kept.length !== records.length) write(file, kept)
}

/**
 * Reclaims services whose launching instance is gone.
 *
 * The decision order is deliberate: a process that no longer exists needs no action, a pid that now
 * belongs to a different process must never be signalled, and a process that cannot be proven ours
 * must never be signalled either. Only a service that is verifiably ours and whose instance is gone
 * is abandoned enough to stop.
 */
export function sweep(input: {
  readonly file: string
  readonly os: Os
  readonly limit?: number
  readonly now?: number
}): Swept {
  const limit = input.limit ?? SWEEP_LIMIT
  const records = load(input.file)
  const reclaimed: Reclaimed[] = []
  const retained: string[] = []
  const skipped: Skipped[] = []
  const examined = records.slice(0, limit)

  for (const entry of examined) {
    const startedAt = input.os.startOf(entry.pid)
    if (!input.os.alive(entry.pid) || startedAt === undefined) {
      // Nothing holds the pid, so the record describes a service that already ended.
      skipped.push({ serviceID: entry.serviceID, pid: entry.pid, reason: "invalid_record" })
      continue
    }
    if (startedAt !== entry.startedAt) {
      // The number now belongs to somebody else. Killing it would terminate an unrelated process.
      skipped.push({ serviceID: entry.serviceID, pid: entry.pid, reason: "pid_reused" })
      continue
    }
    if (!inside(entry.root, input.os.imageOf(entry.pid))) {
      // The pid is unchanged but the image is not the one this instance staged: it is not ours.
      skipped.push({ serviceID: entry.serviceID, pid: entry.pid, reason: "ownership_unverified" })
      continue
    }
    if (parentRunning(entry, input.os)) {
      // Two instances run side by side only if each one's own service is left alone.
      retained.push(entry.serviceID)
      continue
    }
    input.os.terminate(entry.pid)
    reclaimed.push({ serviceID: entry.serviceID, pid: entry.pid, reason: "parent_gone" })
  }

  const reclaimedPids = new Set(reclaimed.map((entry) => entry.pid))
  const retainedServices = new Set(retained)
  // A record of a service this sweep kept is kept too, so the next sweep can still identify it. A
  // reclaimed or unverifiable record is dropped: its evidence described a process that is gone or
  // that this product does not own.
  write(
    input.file,
    records.filter(
      (entry) =>
        !reclaimedPids.has(entry.pid) &&
        (retainedServices.has(entry.serviceID) ||
          !examined.some((candidate) => candidate.pid === entry.pid && candidate.root === entry.root)),
    ),
  )

  return { reclaimed, retained, skipped }
}

/** Whether the process that launched this service is still the one that did. */
function parentRunning(entry: Owned, os: Os) {
  if (entry.parentPid === undefined) return false
  if (!os.alive(entry.parentPid)) return false
  const started = os.startOf(entry.parentPid)
  if (started === undefined) return false
  return entry.parentStartedAt === undefined || started === entry.parentStartedAt
}

/**
 * Whether a process image lives under a directory. Both sides are resolved and compared with the
 * separator appended, so a sibling directory sharing a prefix is not mistaken for a match.
 */
export function inside(root: string, image: string | undefined) {
  if (image === undefined || image.trim().length === 0) return false
  const boundary = normalize(resolve(root))
  const value = normalize(resolve(image))
  return value.startsWith(boundary + sep)
}

const normalize = (value: string) => value.replace(/[\\/]+$/, "").toLowerCase()

function parse(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    // A corrupt registry must not authorize terminating anything; the caller starts from empty.
    return undefined
  }
}

function write(file: string, records: ReadonlyArray<Owned>) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + ".tmp"
  writeFileSync(temporary, JSON.stringify(records, null, 2))
  renameSync(temporary, file)
}

function isOwned(value: unknown): value is Owned {
  if (typeof value !== "object" || value === null) return false
  const entry = value as Record<string, unknown>
  return (
    typeof entry["serviceID"] === "string" &&
    entry["serviceID"].length > 0 &&
    typeof entry["root"] === "string" &&
    entry["root"].length > 0 &&
    typeof entry["pid"] === "number" &&
    Number.isInteger(entry["pid"]) &&
    entry["pid"] > 0 &&
    typeof entry["startedAt"] === "string" &&
    entry["startedAt"].length > 0 &&
    typeof entry["recordedAt"] === "number"
  )
}
