// Ownership-aware cleanup for OpenBots temporary directories. The doctor reports what outlived a run; this
// module decides what may be removed, and it only removes a directory when all of the following hold:
//
//   1. it is inside the temporary root the caller names (never a source tree, project, database or home),
//   2. it is old enough that a live run can no longer own it,
//   3. no running process references it, so an active profile is never pulled out from under its owner.
//
// Processes are never terminated here. A task-owned process is expected to be stopped by the fixture that
// started it; anything still running is reported and left alone.
import { readdirSync, rmSync, statSync } from "node:fs"
import path from "node:path"
import type { ProcessRecord, TempEntry } from "./environment-doctor"

export type CleanupPlan = {
  root: string
  /** Stale, unreferenced directories inside the temporary root. The only removable bucket. */
  removable: TempEntry[]
  /** Old enough, but a running process still names the directory. */
  active: TempEntry[]
  /** Too young to attribute: a concurrent run may still own it. */
  recent: TempEntry[]
  /** Outside the temporary root. Never removable, whatever its age. */
  foreign: TempEntry[]
}

export type RemovalFailure = { path: string; reason: string }

export type RemovalResult = { removed: TempEntry[]; failed: RemovalFailure[]; bytes: number }

/** Windows compares paths case-insensitively and both separators reach us, so every comparison is folded. */
const comparable = (value: string) => path.resolve(value).replaceAll("\\", "/").toLowerCase()

export function planTemporaryCleanup(input: {
  root: string
  entries: TempEntry[]
  processes: ProcessRecord[]
  minAgeHours?: number
}): CleanupPlan {
  const minAgeHours = input.minAgeHours ?? 24
  const root = comparable(input.root)
  if (path.parse(root).root === root) throw new Error(`Refusing to treat a filesystem root as a temporary root: ${input.root}`)
  return input.entries.reduce<CleanupPlan>((plan, entry) => {
    const bucket = classify(entry, root, input.processes, minAgeHours)
    if (bucket === "removable") return { ...plan, removable: [...plan.removable, entry] }
    if (bucket === "active") return { ...plan, active: [...plan.active, entry] }
    if (bucket === "recent") return { ...plan, recent: [...plan.recent, entry] }
    return { ...plan, foreign: [...plan.foreign, entry] }
  }, { root: input.root, removable: [], active: [], recent: [], foreign: [] })
}

function classify(
  entry: TempEntry,
  root: string,
  processes: ProcessRecord[],
  minAgeHours: number,
): "removable" | "active" | "recent" | "foreign" {
  const target = comparable(entry.path)
  if (target === root || !target.startsWith(`${root}/`)) return "foreign"
  if (entry.ageHours < minAgeHours) return "recent"
  if (referencedByRunningProcess(entry.path, processes)) return "active"
  return "removable"
}

/** A directory is active when any live command line names it, whatever started that process. */
export function referencedByRunningProcess(target: string, processes: ProcessRecord[]): boolean {
  const needle = comparable(target)
  return processes.some((process) => process.command !== "" && process.command.replaceAll("\\", "/").toLowerCase().includes(needle))
}

/** Sums regular files without following links, so a linked directory cannot pull in another tree's size. */
export function directoryBytes(target: string): number {
  const entries = readdirSync(target, { withFileTypes: true })
  return entries.reduce((total, entry) => {
    const child = path.join(target, entry.name)
    if (entry.isSymbolicLink()) return total
    if (entry.isDirectory()) return total + directoryBytes(child)
    if (!entry.isFile()) return total
    return total + fileSize(child)
  }, 0)
}

function fileSize(target: string): number {
  try {
    return statSync(target).size
  } catch {
    return 0
  }
}

export function removeTemporaryDirectories(plan: CleanupPlan): RemovalResult {
  return plan.removable.reduce<RemovalResult>(
    (result, entry) => {
      const bytes = directoryBytes(entry.path)
      try {
        rmSync(entry.path, { recursive: true, force: true })
        return { ...result, removed: [...result.removed, entry], bytes: result.bytes + bytes }
      } catch (cause) {
        return { ...result, failed: [...result.failed, { path: entry.path, reason: messageOf(cause) }] }
      }
    },
    { removed: [], failed: [], bytes: 0 },
  )
}

function messageOf(cause: unknown): string {
  return cause instanceof Error ? cause.message : String(cause)
}
