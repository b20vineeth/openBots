export * as ConfigMigration from "./migration.js"

import { Flock } from "@openbots/util/flock"
import { createHash } from "node:crypto"
import { createReadStream, existsSync } from "node:fs"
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
 *
 * Migrating real user data needs authorization: `migrate` refuses to run without `confirm: true`, and
 * a lock in the canonical state directory keeps two application instances from copying at once.
 */

export const statusFile = "namespace-migration.json"

/** Bumped when the status document changes shape, so a reader can reject an older one. */
export const statusVersion = 2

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
  /** Canonical state directory, holding the migration lock. Defaults to `<home>/.openbots`. */
  readonly state?: string
  /** A project whose `.opencode` settings should move to `.openbots`, when one is open. */
  readonly project?: string
}

export interface Copy {
  readonly kind: "config" | "skill" | "plan" | "database" | "project"
  readonly from: string
  readonly to: string
}

export interface Conflict {
  readonly kind?: Copy["kind"]
  readonly from: string
  readonly to: string
  readonly reason: string
}

export interface Plan {
  readonly copies: readonly Copy[]
  readonly conflicts: readonly Conflict[]
  /** True when there is nothing left to copy. */
  readonly complete: boolean
}

export interface Verification {
  readonly path: string
  readonly bytes: number
  readonly sha256: string
}

export interface Integrity {
  readonly path: string
  readonly status: "ok" | "failed" | "unavailable"
  readonly detail?: string
}

export type Phase = "none" | "available" | "running" | "conflict" | "completed" | "failed"

export interface Status {
  readonly version: number
  readonly phase: "running" | "completed" | "blocked" | "failed"
  readonly startedAt?: string
  readonly completedAt?: string
  /** Both legacy roots, so the user can verify and then remove them deliberately. */
  readonly backup: { readonly config: string; readonly data: string }
  readonly copied: readonly string[]
  readonly conflicts: readonly Conflict[]
  readonly verified: readonly Verification[]
  readonly integrity?: Integrity
  readonly error?: string
}

/** What an upgrade prompt needs to decide whether to ask, without copying anything. */
export interface Snapshot extends Plan {
  readonly phase: Phase
  /** True when at least one legacy entry is still missing from the canonical tree. */
  readonly required: boolean
  readonly legacy: { readonly config: boolean; readonly data: boolean }
  readonly counts: {
    readonly config: number
    readonly skills: number
    readonly plans: number
    readonly databases: number
    readonly projects: number
  }
  readonly status?: Status
}

export interface Report extends Plan {
  readonly phase: "completed" | "blocked"
  readonly copied: readonly string[]
  readonly verified: readonly Verification[]
  readonly integrity?: Integrity
  readonly statusFile: string
  readonly completedAt: string
}

export interface MigrateOptions {
  /** Only an explicit user decision may copy real user data. */
  readonly confirm: true
  readonly signal?: AbortSignal
  /** How long to wait for another instance's migration before giving up. */
  readonly lockTimeoutMs?: number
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
      // An interrupted run can rename an identical copy into place before it records completion; that
      // is this migration's own result, not a competing canonical document.
      if (await identical(from, to)) continue
      conflicts.push({ kind: "config", from, to, reason: "a canonical document already exists" })
      continue
    }
    copies.push({ kind: "config", from, to })
  }

  for (const directory of ["skill", "skills"]) {
    for (const entry of await entries(path.join(paths.legacyConfig, directory))) {
      const from = path.join(paths.legacyConfig, directory, entry)
      const to = path.join(paths.config, "skill", entry)
      if (existsSync(to)) {
        if (await identical(from, to)) continue
        conflicts.push({ kind: "skill", from, to, reason: "a skill with this name is already installed" })
        continue
      }
      copies.push({ kind: "skill", from, to })
    }
  }

  for (const entry of await entries(path.join(paths.home, ".opencode", "plan"))) {
    const from = path.join(paths.home, ".opencode", "plan", entry)
    const to = path.join(paths.home, ".openbots", "plan", entry)
    if (existsSync(to)) {
      if (await identical(from, to)) continue
      conflicts.push({ kind: "plan", from, to, reason: "a plan with this name already exists" })
      continue
    }
    copies.push({ kind: "plan", from, to })
  }

  // The V1 importer still reads this exact file name, so it is the handoff both installations use.
  const database = path.join(paths.legacyData, "opencode-next.db")
  if (existsSync(database)) {
    const to = path.join(paths.data, "opencode-next.db")
    if (!existsSync(to)) copies.push({ kind: "database", from: database, to })
    else if (!(await identical(database, to)))
      conflicts.push({ kind: "database", from: database, to, reason: "a V1 database is already present" })
  }

  if (paths.project !== undefined) {
    for (const entry of await entries(path.join(paths.project, ".opencode"))) {
      const from = path.join(paths.project, ".opencode", entry)
      const to = path.join(paths.project, ".openbots", entry)
      if (existsSync(to)) {
        if (await identical(from, to)) continue
        conflicts.push({ kind: "project", from, to, reason: "a canonical project entry already exists" })
        continue
      }
      copies.push({ kind: "project", from, to })
    }
  }

  return { copies, conflicts, complete: copies.length === 0 }
}

function legacyState(paths: Paths) {
  const plans = existsSync(path.join(paths.home, ".opencode", "plan"))
  const project = paths.project !== undefined && existsSync(path.join(paths.project, ".opencode"))
  return {
    config: existsSync(paths.legacyConfig),
    data: existsSync(paths.legacyData),
    plans,
    project,
    present: existsSync(paths.legacyConfig) || existsSync(paths.legacyData) || plans || project,
  }
}

/**
 * Reads what an upgrade would do. It never copies: a caller can show this to the user and wait for an
 * explicit decision, and the answer is stable until something in either tree changes.
 */
export async function status(paths: Paths): Promise<Snapshot> {
  const plan = await inspect(paths)
  const recorded = await readStatus(paths)
  const legacy = legacyState(paths)
  const phase = phaseOf(plan, recorded, legacy.present)
  return {
    ...plan,
    phase,
    required: plan.copies.length > 0,
    legacy: { config: legacy.config, data: legacy.data },
    counts: {
      config: plan.copies.filter((copy) => copy.kind === "config").length,
      skills: plan.copies.filter((copy) => copy.kind === "skill").length,
      plans: plan.copies.filter((copy) => copy.kind === "plan").length,
      databases: plan.copies.filter((copy) => copy.kind === "database").length,
      projects: plan.copies.filter((copy) => copy.kind === "project").length,
    },
    status: recorded,
  }
}

function phaseOf(plan: Plan, recorded: Status | undefined, present: boolean): Phase {
  if (recorded?.phase === "running") return "running"
  // A completed run leaves the canonical targets in place, so its own leftovers are expected conflicts.
  if (recorded?.phase === "completed" && plan.copies.length === 0) return "completed"
  if (plan.copies.length > 0) return plan.conflicts.length > 0 ? "conflict" : "available"
  if (recorded?.phase === "failed") return "failed"
  if (plan.conflicts.length > 0) return "conflict"
  if (recorded !== undefined && !present) return "completed"
  return "none"
}

export async function migrate(paths: Paths, options: MigrateOptions): Promise<Report> {
  if (options?.confirm !== true) {
    throw new Error("Namespace migration copies user data and requires explicit confirmation")
  }
  const release = await acquire(paths, options)
  try {
    await sweep(paths)
    const plan = await inspect(paths)
    const previous = await readStatus(paths)
    // Everything is already represented canonically: the legacy entries now appear as conflicts, and
    // rewriting the completed status would turn a finished upgrade back into a permanent prompt.
    if (plan.copies.length === 0 && previous?.phase === "completed") {
      // A run that was killed after its rename but before recording completion leaves a canonical
      // database with no recorded integrity check. Verify it now so the resumed status is complete.
      const integrity = previous.integrity ?? (await existingIntegrity(paths))
      if (integrity !== undefined && previous.integrity === undefined) await writeStatus(paths, { ...previous, integrity })
      return {
        ...plan,
        phase: "completed",
        copied: [],
        verified: previous.verified,
        ...(integrity === undefined ? {} : { integrity }),
        statusFile: path.join(paths.config, statusFile),
        completedAt: previous.completedAt ?? new Date().toISOString(),
      }
    }
    const startedAt = new Date().toISOString()
    await writeStatus(paths, {
      version: statusVersion,
      phase: "running",
      startedAt,
      backup: { config: paths.legacyConfig, data: paths.legacyData },
      copied: [],
      conflicts: plan.conflicts,
      verified: [],
    })

    const copied: string[] = []
    const verified: Verification[] = []
    let integrity: Integrity | undefined
    try {
      for (const copy of plan.copies) {
        const result = await copyInto(copy, paths)
        copied.push(copy.to)
        verified.push(...result.verified)
        if (result.integrity !== undefined) integrity = result.integrity
      }
    } catch (error) {
      await writeStatus(paths, {
        version: statusVersion,
        phase: "failed",
        startedAt,
        backup: { config: paths.legacyConfig, data: paths.legacyData },
        copied,
        conflicts: plan.conflicts,
        verified,
        ...(integrity === undefined ? {} : { integrity }),
        error: message(error),
      })
      throw error
    }

    const completedAt = new Date().toISOString()
    const phase = plan.conflicts.length > 0 ? "blocked" : "completed"
    await writeStatus(paths, {
      version: statusVersion,
      phase,
      startedAt,
      completedAt,
      backup: { config: paths.legacyConfig, data: paths.legacyData },
      copied,
      conflicts: plan.conflicts,
      verified,
      ...(integrity === undefined ? {} : { integrity }),
    })
    return {
      ...plan,
      phase,
      copied,
      verified,
      ...(integrity === undefined ? {} : { integrity }),
      statusFile: path.join(paths.config, statusFile),
      completedAt,
    }
  } finally {
    await release()
  }
}

/** Whether a completed migration recorded by an earlier run is still present. */
export async function recorded(paths: Paths) {
  return readStatus(paths)
}

async function acquire(paths: Paths, options: MigrateOptions) {
  const directory = path.join(paths.state ?? path.join(paths.home, ".openbots"), "locks")
  try {
    const lease = await Flock.acquire(path.join(paths.config, statusFile), {
      dir: directory,
      timeoutMs: options.lockTimeoutMs ?? 30_000,
      ...(options.signal === undefined ? {} : { signal: options.signal }),
    })
    return () => lease.release()
  } catch (error) {
    throw new Error(
      `Another OpenBots instance is migrating the previous installation; wait for it to finish and retry. ${message(error)}`,
    )
  }
}

async function readStatus(paths: Paths): Promise<Status | undefined> {
  const file = path.join(paths.config, statusFile)
  if (!existsSync(file)) return undefined
  const text = await readFile(file, "utf8").catch(() => undefined)
  if (text === undefined) return undefined
  const parsed: unknown = await Promise.resolve()
    .then(() => JSON.parse(text) as unknown)
    .catch(() => undefined)
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return undefined
  const value = parsed as Partial<Status>
  // A run recorded by the previous release still means the upgrade happened; only its extra evidence
  // fields are missing, so it is upgraded instead of being ignored and offered a second time.
  if (value.version === 1 && value.phase === "completed" && value.backup) {
    return {
      version: statusVersion,
      phase: "completed",
      ...(value.completedAt === undefined ? {} : { completedAt: value.completedAt }),
      backup: value.backup,
      copied: value.copied ?? [],
      conflicts: [],
      verified: [],
    }
  }
  if (value.version !== statusVersion || typeof value.phase !== "string" || !value.backup) return undefined
  return value as Status
}

async function writeStatus(paths: Paths, status: Status) {
  const file = path.join(paths.config, statusFile)
  await mkdir(path.dirname(file), { recursive: true })
  // Temp then rename: a killed process leaves either the previous status or the new one, never a
  // truncated document a reader would have to guess about.
  const temporary = `${file}.${process.pid}.tmp`
  await writeFile(temporary, JSON.stringify(status, null, 1))
  await rename(temporary, file)
}

async function existingIntegrity(paths: Paths): Promise<Integrity | undefined> {
  const file = path.join(paths.data, "opencode-next.db")
  if (!existsSync(file)) return

  return integrity(file)
}

/**
 * Whether a canonical target is already exactly the copy this migration would write. Only byte-identical
 * content counts, so a target that differs by even one byte stays a conflict and is never overwritten.
 */
async function identical(from: string, to: string): Promise<boolean> {
  const [source, target] = await Promise.all([stat(from), stat(to)])
  if (source.isDirectory() !== target.isDirectory()) return false
  if (!source.isDirectory()) {
    if (source.size !== target.size) return false
    return (await digest(from)) === (await digest(to))
  }
  const [left, right] = await Promise.all([readdir(from, { withFileTypes: true }), readdir(to, { withFileTypes: true })])
  if (left.length !== right.length) return false
  for (const entry of left) {
    const match = right.find((item) => item.name === entry.name && item.isDirectory() === entry.isDirectory())
    if (!match) return false
    if (!(await identical(path.join(from, entry.name), path.join(to, entry.name)))) return false
  }
  return true
}

async function entries(directory: string) {
  return existsSync(directory) ? (await readdir(directory)).toSorted() : []
}

/**
 * Copies one entry, file or directory, through a temporary sibling so an interrupted run never leaves
 * a half-written canonical document that looks like a finished migration. Each file is hashed before
 * and after the copy, so a short or corrupt read is reported instead of recorded as success.
 */
async function copyInto(copy: Copy, paths: Paths) {
  await mkdir(path.dirname(copy.to), { recursive: true })
  const temporary = `${copy.to}.migrating-${process.pid}-${Date.now()}`
  const info = await stat(copy.from)
  if (info.isDirectory()) {
    const verified = await copyTree(copy.from, temporary)
    await rename(temporary, copy.to)
    return { verified }
  }
  await copyFile(copy.from, temporary)
  const verified = [await verify(copy.from, temporary, copy.to)]
  await rename(temporary, copy.to)
  if (copy.kind !== "database") return { verified }

  // A V1 database that was closed cleanly still has its WAL and SHM beside it. Copying only the main
  // file would silently drop the tail of the user's conversation history, so the sidecars travel too.
  for (const suffix of ["-wal", "-shm"]) {
    const source = copy.from + suffix
    if (!existsSync(source)) continue
    const target = copy.to + suffix
    const sidecar = `${target}.migrating-${process.pid}-${Date.now()}`
    await copyFile(source, sidecar)
    const check = await verify(source, sidecar, target)
    await rename(sidecar, target)
    verified.push(check)
  }
  return { verified, integrity: await integrity(copy.to) }
}

async function copyTree(from: string, to: string): Promise<Verification[]> {
  await mkdir(to, { recursive: true })
  const verified: Verification[] = []
  for (const entry of await readdir(from, { withFileTypes: true })) {
    const source = path.join(from, entry.name)
    const target = path.join(to, entry.name)
    if (entry.isDirectory()) {
      verified.push(...(await copyTree(source, target)))
      continue
    }
    if (entry.isSymbolicLink()) continue
    await copyFile(source, target)
    verified.push(await verify(source, target, target))
  }
  return verified
}

async function verify(source: string, target: string, recordedPath: string): Promise<Verification> {
  const [expected, actual] = await Promise.all([digest(source), digest(target)])
  if (expected !== actual) {
    throw new Error(`Migration copy verification failed for ${recordedPath}`)
  }
  return { path: recordedPath, bytes: (await stat(target)).size, sha256: actual }
}

async function digest(file: string) {
  const hash = createHash("sha256")
  await new Promise<void>((resolve, reject) => {
    const stream = createReadStream(file)
    stream.on("data", (chunk) => hash.update(chunk))
    stream.on("error", reject)
    stream.on("end", () => resolve())
  })
  return hash.digest("hex")
}

/** Confirms the copied handoff database is readable before the importer is pointed at it. */
type SqliteLike = { query: (sql: string) => { all: () => unknown[] }; close: () => void }

async function integrity(file: string): Promise<Integrity> {
  let database: SqliteLike
  try {
    const sqlite = await import("bun:sqlite")
    database = new sqlite.Database(file, { readonly: true }) as unknown as SqliteLike
  } catch (error) {
    return { path: file, status: "unavailable", detail: message(error) }
  }
  try {
    const rows = database.query("PRAGMA integrity_check").all() as Record<string, unknown>[]
    const values = rows.map((row) => String(Object.values(row)[0]))
    if (values.length === 1 && values[0] === "ok") return { path: file, status: "ok" }
    return { path: file, status: "failed", detail: values.join("; ") }
  } catch (error) {
    return { path: file, status: "failed", detail: message(error) }
  } finally {
    database.close()
  }
}

function message(error: unknown) {
  return error instanceof Error ? error.message : String(error)
}

/**
 * Removes temporary copies a killed migration left behind; only paths carrying the migration's own
 * prefix are swept, so nothing else in those directories is touched.
 */
export async function sweep(paths: Paths) {
  const directories = [
    paths.config,
    path.join(paths.home, ".openbots", "plan"),
    paths.data,
    ...(paths.project === undefined ? [] : [path.join(paths.project, ".openbots")]),
  ]
  for (const directory of directories) {
    for (const entry of await entries(directory)) {
      if (!entry.includes(".migrating-")) continue
      await rm(path.join(directory, entry), { recursive: true, force: true })
    }
  }
}
