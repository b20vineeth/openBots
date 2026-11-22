export * as SandboxDrive from "./drive.js"

import { existsSync, mkdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import { dirname, join, resolve, sep } from "node:path"

/**
 * Lifecycle for the substituted drive roots confined PowerShell needs.
 *
 * Confined PowerShell cannot adopt a working directory whose ancestors lie outside the grant, so one
 * authorized directory is given a drive of its own for the duration of one execution. Those mappings
 * outlive the process that created them, which makes them a resource that needs an owner:
 *
 * - a mapping is never created over an existing one, so a user's or another application's drive is
 *   never taken over;
 * - every mapping this process creates is recorded in a per-user ledger under an exclusive lock, so
 *   two instances cannot lose each other's entry and a crash can be reconciled on the next start;
 * - a mapping is released only when its target still belongs to this execution, so a stale release
 *   cannot remove somebody else's drive;
 * - a mapping is reclaimed only from an owner that is provably gone. A live owner, a pid that cannot
 *   be identified, and a ledger entry this build cannot read are all retained, because removing a
 *   drive an execution is still using is worse than leaving one behind.
 */

/** Letters handed out per execution. Letters below M are skipped because an empty removable drive can block a mapping attempt. */
export const LETTERS = ["Z:", "Y:", "X:", "W:", "V:", "U:", "T:", "S:", "R:", "Q:", "P:", "O:", "N:", "M:"] as const

export interface Mapping {
  readonly drive: string
  readonly target: string
}

/** The operating-system drive table. Injected so allocation and reclamation are testable. */
export interface Host {
  readonly list: () => ReadonlyArray<Mapping>
  readonly map: (drive: string, directory: string) => boolean
  readonly unmap: (drive: string) => void
  /**
   * Whether a drive root resolves to this directory. Checked through the filesystem rather than the
   * text `subst` prints: that output is in the console code page, so a non-ASCII path would compare
   * unequal and be discarded as somebody else's mapping.
   */
  readonly verify: (drive: string, directory: string) => boolean
}

export interface Lease {
  readonly drive: string
  readonly directory: string
  /** Idempotent, and a no-op once another execution owns the letter. */
  readonly release: () => void
}

export type Acquired =
  | { readonly state: "ready"; readonly lease: Lease }
  | { readonly state: "exhausted"; readonly occupied: ReadonlyArray<string> }

export interface Reconciled {
  readonly released: ReadonlyArray<string>
  readonly retained: number
}

interface Entry {
  readonly drive: string
  readonly directory: string
  readonly pid: number
  readonly startedAt: number
  /** Wall-clock start of the owning process when this build recorded it, used to identify a reused pid. */
  readonly processStart?: number
}

/** What the ledger holds: entries this build understands, and records it must not discard. */
interface Ledger {
  readonly entries: readonly Entry[]
  readonly unreadable: readonly unknown[]
}

/**
 * Whether the process recorded in an entry is the process that still holds the pid.
 *
 * `dead` is the only verdict that authorizes removing a drive. `unknown` keeps it: a pid that exists
 * but cannot be identified might be the owner, and a pid that was reused by a process which started
 * before the mapping existed cannot have replaced the owner in a way this check would recognise.
 */
type Ownership = "live" | "dead" | "unknown"

/** Drives this process holds, so two concurrent shells never claim the same letter. */
const live = new Set<string>()

/** This process's start, from the monotonic uptime so it does not depend on when a mapping happens. */
const processStart = () => Date.now() - Math.round(process.uptime() * 1000)

/**
 * Gives one authorized directory a drive root of its own.
 *
 * An occupied letter is skipped instead of replaced: `subst` would happily retarget a mapping that
 * another session owns, and doing so both breaks that session and hides the leak. Exhaustion is
 * reported rather than approximated, because a command run at the real path cannot start.
 */
export function acquire(input: { readonly directory: string; readonly host: Host; readonly ledger: string }): Acquired {
  const directory = resolve(input.directory)
  const target = normalize(directory)
  const occupied = new Set(input.host.list().map((mapping) => mapping.drive.toUpperCase()))

  for (const drive of LETTERS) {
    if (occupied.has(drive) || live.has(drive)) continue
    if (!input.host.map(drive, directory)) continue
    // A letter this call mapped must name this directory; anything else means the mapping was
    // claimed concurrently and is not ours to release.
    if (!input.host.verify(drive, target)) continue
    live.add(drive)
    remember(input.ledger, { drive, directory: target, pid: process.pid, startedAt: Date.now(), processStart: processStart() })
    return { state: "ready", lease: { drive, directory: target, release: () => release(input.ledger, input.host, drive, target) } }
  }

  return { state: "exhausted", occupied: [...occupied] }
}

/**
 * Releases mappings left behind by processes that are gone.
 *
 * The whole pass runs under the ledger lock, so two instances starting together cannot both reclaim
 * a drive or overwrite each other's record. Every candidate is re-verified against its directory
 * immediately before it is removed, so a letter that was retargeted in between stays untouched.
 */
export function reconcile(input: {
  readonly host: Host
  readonly ledger: string
  /** Reads another process's start time. Absent when the platform has no reliable answer. */
  readonly startOf?: (pid: number) => number | undefined
}): Reconciled {
  return locked(input.ledger, () => {
    const mappings = input.host.list()
    const ledger = load(input.ledger)
    const doomed = new Set<string>()

    for (const mapping of mappings) {
      if (abandoned(mapping.target)) doomed.add(mapping.drive.toUpperCase())
    }
    // A recorded drive whose directory is gone cannot still be running: the letter stays mapped only
    // because the process that owned it never released it, and nobody else can claim a mapped letter.
    // Otherwise only a provably dead owner authorizes removal.
    for (const entry of ledger.entries) {
      const mapping = mappings.find((candidate) => candidate.drive.toUpperCase() === entry.drive.toUpperCase())
      if (mapping === undefined) continue
      const ours = input.host.verify(mapping.drive, normalize(entry.directory))
      if (!ours) continue
      if (!existsSync(entry.directory)) doomed.add(mapping.drive.toUpperCase())
      else if (ownership(entry, input.startOf) === "dead") doomed.add(mapping.drive.toUpperCase())
    }

    // A drive this process holds is a live execution, never a leftover - unless its directory is
    // already gone, in which case nothing can still be running there and the mapping is a leftover.
    for (const drive of live) {
      const mapping = mappings.find((candidate) => candidate.drive.toUpperCase() === drive)
      if (mapping !== undefined && existsSync(mapping.target)) doomed.delete(drive)
    }
    for (const drive of doomed) {
      // Re-check ownership of the letter right before removing it: validation and removal are two
      // syscalls apart, and an execution that retargeted the letter in between must not lose it.
      const mapping = mappings.find((candidate) => candidate.drive.toUpperCase() === drive)
      const entry = ledger.entries.find((candidate) => candidate.drive.toUpperCase() === drive)
      if (mapping === undefined) continue
      if (entry !== undefined && !input.host.verify(mapping.drive, normalize(entry.directory))) continue
      input.host.unmap(drive)
    }

    // A removal that did not happen must not also delete the ownership record: re-read the drive
    // table, keep the entry of a letter that is still mapped, and report only letters that are gone.
    const remaining = new Set(input.host.list().map((mapping) => mapping.drive.toUpperCase()))
    const kept = ledger.entries.filter((entry) => remaining.has(entry.drive.toUpperCase()))
    save(input.ledger, { entries: kept, unreadable: ledger.unreadable })

    return { released: [...doomed].filter((drive) => !remaining.has(drive)), retained: kept.length }
  })
}

/** The message a caller shows when every letter is taken; it names what to release. */
export function exhaustedMessage(occupied: ReadonlyArray<string>) {
  return `no free drive letter for the sandboxed working directory (${occupied.join(", ")} are mapped). Release unused substitutions with \`subst <drive>: /d\` and run the command again.`
}

function release(ledger: string, host: Host, drive: string, target: string) {
  if (!live.delete(drive)) return
  forget(ledger, drive)
  // Only a mapping that still names this execution's directory is removed.
  if (host.verify(drive, target)) host.unmap(drive)
}

function ownership(entry: Entry, startOf?: (pid: number) => number | undefined): Ownership {
  if (entry.pid === process.pid) return "live"
  if (!Number.isInteger(entry.pid) || entry.pid <= 0) return "unknown"
  if (!alive(entry.pid)) return "dead"
  // Without the time the mapping was made, "started after it" cannot be decided, so nothing is.
  if (!(entry.startedAt > 0)) return "unknown"
  // The pid exists, but it may belong to a process that reused the number. A process that started
  // after this mapping was created cannot be its owner, and that conclusion survives a wall-clock
  // adjustment because it compares two wall clock readings taken on this machine. Everything else -
  // no start time, or a start that disagrees with the recorded one in the other direction - stays
  // unverified and keeps the drive.
  const start = startOf?.(entry.pid)
  if (start === undefined) return "unknown"
  if (start > entry.startedAt + IDENTITY_MARGIN_MS) return "dead"
  if (entry.processStart === undefined) return "unknown"
  return Math.abs(start - entry.processStart) <= IDENTITY_MARGIN_MS ? "live" : "unknown"
}

/** A start time is compared with a two-second margin, which covers clock granularity, not clock jumps. */
const IDENTITY_MARGIN_MS = 2_000

/**
 * Whether the pid exists. A process that exists but may not be signalled reports `EPERM`, which also
 * means it is running.
 */
function alive(pid: number) {
  try {
    process.kill(pid, 0)
    return true
  } catch (error) {
    return (error as NodeJS.ErrnoException).code === "EPERM"
  }
}

/**
 * An execution directory OpenBots owned and no longer has. The name is the execution-directory shape
 * (`openbots-tool-` plus the six-character `mkdtemp` suffix) under the per-user temporary root, and
 * the directory itself must be gone: a live execution keeps its mapping.
 */
function abandoned(target: string) {
  const root = normalize(tmpdir()) + sep
  const normalized = normalize(target)
  if (!normalized.startsWith(root)) return false
  if (!/^openbots-tool-[a-z0-9]{6}$/i.test(normalized.slice(root.length))) return false
  if (existsSync(normalized)) return false
  return true
}

function normalize(value: string) {
  return resolve(value).toLowerCase().replace(/[\\/]+$/, "")
}

/**
 * Reads the ledger without discarding anything it cannot interpret.
 *
 * A record without a usable owner cannot authorize removing a drive, but it is still the only trace
 * of that drive's ownership. It is carried forward unchanged instead of being filtered out, so
 * recovery never destroys the evidence it declined to act on.
 */
function load(file: string): Ledger {
  if (!existsSync(file)) return { entries: [], unreadable: [] }
  const parsed = safeJson(file)
  if (!Array.isArray(parsed)) return { entries: [], unreadable: [] }
  const entries: Entry[] = []
  const unreadable: unknown[] = []
  for (const value of parsed) {
    const entry = parseEntry(value)
    if (entry === undefined) unreadable.push(value)
    else entries.push(entry)
  }
  return { entries, unreadable }
}

function parseEntry(value: unknown): Entry | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  if (!("drive" in value) || !("directory" in value)) return undefined
  if (typeof value.drive !== "string" || typeof value.directory !== "string") return undefined
  if (!("pid" in value) || typeof value.pid !== "number") return undefined
  if (!Number.isInteger(value.pid) || value.pid <= 0) return undefined
  const startedAt = "startedAt" in value && typeof value.startedAt === "number" ? value.startedAt : 0
  const processStart = "processStart" in value && typeof value.processStart === "number" ? value.processStart : undefined
  return {
    drive: value.drive,
    directory: value.directory,
    pid: value.pid,
    startedAt,
    ...(processStart === undefined ? {} : { processStart }),
  }
}

function safeJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    // A corrupt ledger must not authorize removing a drive; recovery starts from its own record.
    return undefined
  }
}

/** Writes the ledger atomically: a reader sees the old file or the new one, never a partial write. */
function save(file: string, ledger: Ledger) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + ".tmp"
  writeFileSync(temporary, JSON.stringify([...ledger.unreadable, ...ledger.entries], null, 2))
  renameSync(temporary, file)
}

// A ledger that cannot be written may leak a letter until the next recovery; it must never fail a
// command that is otherwise ready to run.
function remember(file: string, entry: Entry) {
  try {
    locked(file, () => {
      const ledger = load(file)
      save(file, {
        entries: ledger.entries.filter((existing) => existing.drive.toUpperCase() !== entry.drive.toUpperCase()).concat(entry),
        unreadable: ledger.unreadable,
      })
    })
  } catch {
    // The caller still holds the lease in this process, so a normal exit releases the drive.
  }
}

function forget(file: string, drive: string) {
  try {
    locked(file, () => {
      const ledger = load(file)
      const kept = ledger.entries.filter((entry) => entry.drive.toUpperCase() !== drive.toUpperCase())
      if (kept.length !== ledger.entries.length)
        save(file, { entries: kept, unreadable: ledger.unreadable })
    })
  } catch {
    // A stale record is reconciled later; the drive itself is already being released.
  }
}

/**
 * Runs one read-modify-write of the ledger under an exclusive directory lock.
 *
 * `mkdir` is atomic on every supported platform, which is what makes the lock portable. A holder that
 * died cannot wedge the ledger: a lock older than `LOCK_STALE_MS` is removed, and a writer that cannot
 * obtain the lock in `LOCK_TIMEOUT_MS` proceeds anyway rather than failing an execution. Proceeding
 * without the lock can lose a ledger record, which leaks a drive letter until the next recovery; it
 * cannot cause a drive to be removed.
 */
function locked<A>(file: string, body: () => A): A {
  mkdirSync(dirname(file), { recursive: true })
  const lock = file + ".lock"
  const deadline = Date.now() + LOCK_TIMEOUT_MS
  for (;;) {
    if (tryLock(lock)) {
      try {
        return body()
      } finally {
        rmSync(lock, { recursive: true, force: true })
      }
    }
    if (stale(lock)) {
      rmSync(lock, { recursive: true, force: true })
      continue
    }
    if (Date.now() >= deadline) return body()
    sleep(LOCK_POLL_MS)
  }
}

const LOCK_TIMEOUT_MS = 3_000
const LOCK_STALE_MS = 5_000
const LOCK_POLL_MS = 20
const sleepBuffer = new Int32Array(new SharedArrayBuffer(4))

function sleep(ms: number) {
  Atomics.wait(sleepBuffer, 0, 0, ms)
}

function tryLock(lock: string) {
  try {
    mkdirSync(lock)
    return true
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EEXIST") return false
    // A directory that cannot be created (a read-only ledger root) must not stop an execution.
    return true
  }
}

function stale(lock: string) {
  const stats = statSync(lock, { throwIfNoEntry: false })
  if (stats === undefined) return false
  return Date.now() - stats.mtimeMs > LOCK_STALE_MS
}

/** The default per-user ledger. An environment override keeps test runs off the real one. */
export function ledgerPath() {
  return process.env.openbots_SANDBOX_DRIVES ?? join(tmpdir(), "openbots-sandbox-drives.json")
}

/**
 * Reads the start time of another process.
 *
 * Only Linux and Windows answer; macOS has no drive subsystem here and returns nothing, which makes
 * its entries unverifiable and therefore retained. The value is wall-clock milliseconds.
 */
export function startTimeOf(pid: number): number | undefined {
  if (process.platform === "linux") return linuxStart(pid)
  if (process.platform === "win32") return windowsStart(pid)
  return undefined
}

function linuxStart(pid: number) {
  // The process can exit between the liveness check and this read; that is a dead owner, not an error.
  try {
    return linuxStartUnsafe(pid)
  } catch {
    return undefined
  }
}

function linuxStartUnsafe(pid: number) {
  const stat = readFileSync(`/proc/${pid}/stat`, { encoding: "utf8", flag: "r" })
  // The command name is parenthesised and may contain spaces, so fields are counted after it.
  const fields = stat.slice(stat.lastIndexOf(")") + 2).split(" ")
  const ticks = Number(fields[19])
  if (!Number.isFinite(ticks)) return undefined
  const boot = readFileSync("/proc/stat", { encoding: "utf8" })
    .split("\n")
    .find((line) => line.startsWith("btime "))
  const seconds = Number(boot?.slice("btime ".length).trim())
  if (!Number.isFinite(seconds)) return undefined
  return seconds * 1000 + (ticks * 1000) / 100
}

function windowsStart(pid: number) {
  const query = Bun.spawnSync({
    cmd: [
      "powershell.exe",
      "-NoProfile",
      "-NonInteractive",
      "-Command",
      `(Get-Process -Id ${pid} -ErrorAction SilentlyContinue).StartTime.ToUniversalTime().Subtract([datetime]'1970-01-01').TotalMilliseconds`,
    ],
    stdout: "pipe",
    stderr: "ignore",
    windowsHide: true,
  })
  if (query.exitCode !== 0) return undefined
  const value = Number(new TextDecoder().decode(query.stdout).trim())
  return Number.isFinite(value) && value > 0 ? value : undefined
}
