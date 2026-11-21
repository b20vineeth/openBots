export * as SandboxDrive from "./drive.js"

import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs"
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
 * - every mapping this process creates is recorded in a per-user ledger, so a crash can be
 *   reconciled on the next start instead of leaking a letter;
 * - a mapping is released only when its target still belongs to this execution, so a stale release
 *   cannot remove somebody else's drive;
 * - a mapping left behind by an earlier OpenBots process is reclaimed only when its target is an
 *   OpenBots execution directory that no longer exists. Nothing else is ever removed.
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
}

/** Drives this process holds, so two concurrent shells never claim the same letter. */
const live = new Set<string>()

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
    remember(input.ledger, { drive, directory: target, pid: process.pid, startedAt: Date.now() })
    return { state: "ready", lease: { drive, directory: target, release: () => release(input.ledger, input.host, drive, target) } }
  }

  return { state: "exhausted", occupied: [...occupied] }
}

/**
 * Releases mappings left behind by a process that died: this ledger's entries whose target is gone,
 * and OpenBots execution directories that no longer exist. A mapping that still names a live
 * directory is kept, because a running execution may still be using it.
 */
export function reconcile(input: { readonly host: Host; readonly ledger: string }): Reconciled {
  const mappings = input.host.list()
  const entries = load(input.ledger)
  const doomed = new Set<string>()

  for (const mapping of mappings) {
    if (abandoned(mapping.target)) doomed.add(mapping.drive.toUpperCase())
  }
  // A recorded drive whose directory is gone cannot still be running: the letter stays mapped only
  // because the process that owned it never released it, and nobody else can claim a mapped letter.
  // The comparison is on our own record, so a console-encoded path cannot defeat it.
  for (const entry of entries) {
    const mapping = mappings.find((candidate) => candidate.drive.toUpperCase() === entry.drive.toUpperCase())
    if (mapping === undefined) continue
    if (!existsSync(entry.directory)) doomed.add(mapping.drive.toUpperCase())
    // A recorded owner that no longer runs cannot still need the mapping, even when its directory
    // survived; without this a crashed execution keeps its letter until somebody deletes the tree.
    // The mapping must still name our recorded directory, so a retargeted letter is never removed.
    else if (!running(entry.pid) && input.host.verify(mapping.drive, normalize(entry.directory)))
      doomed.add(mapping.drive.toUpperCase())
  }

  // A drive this process holds is a live execution, never a leftover - unless its directory is
  // already gone, in which case nothing can still be running there and the mapping is a leftover.
  for (const drive of live) {
    const mapping = mappings.find((candidate) => candidate.drive.toUpperCase() === drive)
    if (mapping !== undefined && existsSync(mapping.target)) doomed.delete(drive)
  }
  for (const drive of doomed) input.host.unmap(drive)

  const retained = entries.filter((entry) => {
    const mapping = mappings.find((candidate) => candidate.drive.toUpperCase() === entry.drive.toUpperCase())
    return mapping !== undefined && !doomed.has(mapping.drive.toUpperCase())
  })
  save(input.ledger, retained)

  return { released: [...doomed], retained: retained.length }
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

/**
 * Whether the process that recorded a mapping still exists, so its execution may still be using it.
 * A process that exists but may not be signalled reports `EPERM`, which also means it is running.
 */
function running(pid: number) {
  if (!Number.isInteger(pid) || pid <= 0) return true
  if (pid === process.pid) return true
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

function load(file: string): Entry[] {
  if (!existsSync(file)) return []
  const parsed: unknown = safeJson(file)
  if (!Array.isArray(parsed)) return []
  return parsed.filter(
    (entry): entry is Entry =>
      typeof entry === "object" &&
      entry !== null &&
      "drive" in entry &&
      "directory" in entry &&
      typeof entry.drive === "string" &&
      typeof entry.directory === "string" &&
      // An entry without a valid owner cannot prove its process died, so it is not a reclaim
      // candidate. Dropping it keeps recovery conservative instead of guessing at ownership.
      "pid" in entry &&
      typeof entry.pid === "number" &&
      Number.isInteger(entry.pid) &&
      entry.pid > 0,
  )
}

function safeJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, "utf8"))
  } catch {
    // A corrupt ledger must not authorize removing a drive; recovery starts from empty.
    return undefined
  }
}

function save(file: string, entries: ReadonlyArray<Entry>) {
  mkdirSync(dirname(file), { recursive: true })
  const temporary = file + ".tmp"
  writeFileSync(temporary, JSON.stringify(entries, null, 2))
  renameSync(temporary, file)
}

function remember(file: string, entry: Entry) {
  save(
    file,
    load(file).filter((existing) => existing.drive.toUpperCase() !== entry.drive.toUpperCase()).concat(entry),
  )
}

function forget(file: string, drive: string) {
  const entries = load(file)
  const kept = entries.filter((entry) => entry.drive.toUpperCase() !== drive.toUpperCase())
  if (kept.length !== entries.length) save(file, kept)
}

/** The default per-user ledger. An environment override keeps test runs off the real one. */
export function ledgerPath() {
  return process.env.openbots_SANDBOX_DRIVES ?? join(tmpdir(), "openbots-sandbox-drives.json")
}
