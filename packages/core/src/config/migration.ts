export * as ConfigMigration from "./migration.js"

import { existsSync } from "node:fs"
import { copyFile, mkdir, readdir, readFile, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"

/**
 * One-time migration out of the OpenCode namespace.
 *
 * Every rule is copy-only: the legacy tree is the backup and is never modified or removed, so an
 * interrupted or rejected migration leaves the previous installation exactly as it was. A target that
 * already exists is a conflict, reported and skipped rather than overwritten, because the canonical
 * tree may hold work the legacy tree never had. The operation is idempotent: running it again copies
 * only what is still missing and rewrites the same status.
 */

export const statusFile = "namespace-migration.json"

export interface Paths {
  /** Canonical configuration directory (`~/.config/openbots` or the platform equivalent). */
  readonly config: string
  /** Configuration directory an earlier release used. Read only. */
  readonly legacyConfig: string
  /** Canonical application-data directory. */
  readonly data: string
  /** Application-data directory an earlier release used. Read only. */
  readonly legacyData: string
  /** Home directory, where plans live under `.openbots/plan` and `.opencode/plan`. */
  readonly home: string
  /** A project whose `.opencode` settings should move to `.openbots`, when one is open. */
  readonly project?: string
}

export interface Copy {
  readonly kind: "config" | "skill" | "plan" | "database" | "project"
  readonly from: string
  readonly to: string
}

export interface Conflict {
  readonly from: string
  readonly to: string
  readonly reason: string
}

export interface Plan {
  readonly copies: readonly Copy[]
  readonly conflicts: readonly Conflict[]
  /** True when a previous run completed and nothing is left to copy. */
  readonly complete: boolean
}

export interface Report extends Plan {
  readonly copied: readonly string[]
  readonly statusFile: string
}

/** Names the canonical tree may already hold, so a migration never decides between two documents. */
const configDocuments = [
  { from: "opencode.json", to: "openbots.json" },
  { from: "opencode.jsonc", to: "openbots.jsonc" },
]

export async function inspect(paths: Paths): Promise<Plan> {
  const copies: Copy[] = []
  const conflicts: Conflict[] = []

  for (const document of configDocuments) {
    const from = path.join(paths.legacyConfig, document.from)
    if (!existsSync(from)) continue
    const to = path.join(paths.config, document.to)
    if (existsSync(to)) {
      conflicts.push({ from, to, reason: "a canonical document already exists" })
      continue
    }
    copies.push({ kind: "config", from, to })
  }

  for (const directory of ["skill", "skills"]) {
    for (const entry of await entries(path.join(paths.legacyConfig, directory))) {
      const from = path.join(paths.legacyConfig, directory, entry)
      const to = path.join(paths.config, "skill", entry)
      if (existsSync(to)) {
        conflicts.push({ from, to, reason: "a skill with this name is already installed" })
        continue
      }
      copies.push({ kind: "skill", from, to })
    }
  }

  for (const entry of await entries(path.join(paths.home, ".opencode", "plan"))) {
    const from = path.join(paths.home, ".opencode", "plan", entry)
    const to = path.join(paths.home, ".openbots", "plan", entry)
    if (existsSync(to)) {
      conflicts.push({ from, to, reason: "a plan with this name already exists" })
      continue
    }
    copies.push({ kind: "plan", from, to })
  }

  // The V1 importer still reads this exact file name, so it is the handoff both installations use.
  const database = path.join(paths.legacyData, "opencode-next.db")
  if (existsSync(database)) {
    const to = path.join(paths.data, "opencode-next.db")
    if (existsSync(to)) conflicts.push({ from: database, to, reason: "a V1 database is already present" })
    else copies.push({ kind: "database", from: database, to })
  }

  if (paths.project !== undefined) {
    for (const entry of await entries(path.join(paths.project, ".opencode"))) {
      const from = path.join(paths.project, ".opencode", entry)
      const to = path.join(paths.project, ".openbots", entry)
      if (existsSync(to)) {
        conflicts.push({ from, to, reason: "a canonical project entry already exists" })
        continue
      }
      copies.push({ kind: "project", from, to })
    }
  }

  return { copies, conflicts, complete: copies.length === 0 }
}

export async function migrate(paths: Paths): Promise<Report> {
  const plan = await inspect(paths)
  const copied: string[] = []
  for (const copy of plan.copies) {
    await copyInto(copy.from, copy.to)
    copied.push(copy.to)
  }
  const status = path.join(paths.config, statusFile)
  await mkdir(path.dirname(status), { recursive: true })
  await writeFile(
    status,
    JSON.stringify(
      {
        version: 1,
        completedAt: new Date().toISOString(),
        // The legacy tree is the backup: migration copies and never removes, so it stays readable
        // until the user deletes it deliberately, after verifying the canonical installation.
        backup: { config: paths.legacyConfig, data: paths.legacyData },
        copied,
        conflicts: plan.conflicts,
      },
      null,
      1,
    ),
  )
  return { ...plan, copied, statusFile: status }
}

/** Whether a completed migration recorded by an earlier run is still present. */
export async function recorded(paths: Paths) {
  const status = path.join(paths.config, statusFile)
  if (!existsSync(status)) return undefined
  const text = await readFile(status, "utf8").catch(() => undefined)
  if (text === undefined) return undefined
  const parsed: unknown = JSON.parse(text)
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined
  return parsed as { readonly completedAt?: string; readonly copied?: readonly string[] }
}

async function entries(directory: string) {
  return existsSync(directory) ? (await readdir(directory)).toSorted() : []
}

/**
 * Copies one entry, file or directory, through a temporary sibling so an interrupted run never leaves
 * a half-written canonical document that looks like a finished migration.
 */
async function copyInto(from: string, to: string) {
  await mkdir(path.dirname(to), { recursive: true })
  const temporary = `${to}.migrating-${process.pid}-${Date.now()}`
  const info = await stat(from)
  if (info.isDirectory()) {
    await copyTree(from, temporary)
    await rename(temporary, to)
    return
  }
  await copyFile(from, temporary)
  await rename(temporary, to)
}

async function copyTree(from: string, to: string) {
  await mkdir(to, { recursive: true })
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) {
      await copyTree(source, target)
      continue
    }
    if (entry.isSymbolicLink()) continue
    await copyFile(source, target)
  }
}

/** Removes temporary copies a killed migration left behind; only the migration's own prefix is swept. */
export async function sweep(paths: Paths) {
  for (const directory of [paths.config, path.join(paths.home, ".openbots", "plan")]) {
    for (const entry of await entries(directory)) {
      if (!entry.includes(".migrating-")) continue
      await rm(path.join(directory, entry), { recursive: true, force: true })
    }
  }
}
