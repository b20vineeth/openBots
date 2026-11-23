export * as ScriptStore from "./store.js"

import { createHash, randomUUID } from "node:crypto"
import { chmod, mkdir, readFile, readdir, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { ProcessIdentity } from "../sandbox/process-identity.js"

/**
 * Project-scoped artifacts for `script_execute`.
 *
 * Scripts are staged under the OpenBots data directory, never in the project, so running one never
 * adds a file the user did not ask for. Every directory is named by an execution ID this module
 * created, which is also the guard that cleanup can never remove anything else.
 */

export const DIRECTORY = "script"
/** The Python file name, and the default when a caller names no language. */
export const SOURCE = "main.py"
export const META = "meta.json"
export const MAX_SOURCE_BYTES = 256 * 1024
export const RETENTION_MS = 7 * 24 * 60 * 60 * 1000
/**
 * How long a staging directory with no readable ownership must sit untouched before it is reclaimed.
 * It is longer than the maximum execution, so a live but unrecorded run is never swept.
 */
export const ABANDONED_MS = 60 * 60 * 1000

const identifier = /^[A-Za-z0-9_-]{1,64}$/

/**
 * The languages `script_execute` can run. Each has a staged file name whose extension is what the
 * interpreter uses to decide how to read it, so the file must be named before it is written.
 */
export type Language = "python" | "javascript" | "typescript" | "powershell" | "bash"
export type Retention = "none" | "on-failure" | "always"

const SOURCE_FILES: Record<Language, string> = {
  python: SOURCE,
  javascript: "main.js",
  typescript: "main.ts",
  powershell: "main.ps1",
  bash: "main.sh",
}

/** The staged file name for one language; the extension is part of what the interpreter is given. */
export const fileName = (language: Language) => SOURCE_FILES[language]

export type Meta = {
  readonly executionID: string
  readonly projectID: string
  readonly language: Language
  readonly purpose: string
  readonly hash: string
  readonly args: readonly string[]
  readonly createdAt: string
  readonly retainUntil?: string
  /**
   * The process that staged this execution. It is the ownership evidence a sweep needs: a staging
   * directory whose owner is still running belongs to a live instance, and a directory name alone is
   * never proof that nobody is using it.
   */
  readonly owner?: Owner
}

export type Owner = {
  readonly hostPid: number
  /** When staging happened. An OS process that started after it cannot be this owner. */
  readonly startedAt: number
}

/** Clock and scheduling slack allowed between a process start and the staging it performed. */
const IDENTITY_MARGIN_MS = 5_000

export type Written = {
  readonly executionID: string
  readonly directory: string
  readonly file: string
  readonly hash: string
}

export function executionID() {
  return `sc_${randomUUID().replace(/-/g, "").slice(0, 16)}`
}

export function hash(source: string) {
  return createHash("sha256").update(source, "utf8").digest("hex")
}

/** The base directory for one project. It is created on first use and never derived from a request. */
export function base(data: string, projectID: string) {
  // A project ID comes from the location service, but it still must not be able to name a parent.
  if (!identifier.test(projectID)) throw new Error("The project identifier is not valid for script storage.")
  return path.join(path.resolve(data), DIRECTORY, projectID)
}

/**
 * Writes the source atomically and proves the result stayed inside the managed base after following
 * every link, so a pre-existing junction cannot redirect the write into the project or another tree.
 */
export async function write(input: {
  readonly data: string
  readonly projectID: string
  readonly executionID: string
  readonly language: Language
  readonly purpose: string
  readonly args: readonly string[]
  readonly source: string
  readonly retainUntil?: string
  /**
   * Additional app-owned files the interpreter needs beside the script, such as PowerShell's runner.
   * They are written into the same execution directory, so the read-only grant already covers them.
   */
  readonly extras?: ReadonlyArray<{ readonly name: string; readonly content: string }>
}): Promise<Written> {
  if (!identifier.test(input.executionID)) throw new Error("The execution identifier is not valid.")
  const bytes = Buffer.byteLength(input.source, "utf8")
  if (bytes > MAX_SOURCE_BYTES) throw new Error(`The script is ${bytes} bytes; the limit is ${MAX_SOURCE_BYTES}.`)

  const root = base(input.data, input.projectID)
  await mkdir(root, { recursive: true })
  const canonicalRoot = await realpath(root)
  const canonicalData = await realpath(path.resolve(input.data))
  if (!inside(canonicalData, canonicalRoot)) throw new Error("The script store resolved outside the data directory.")

  const directory = path.join(canonicalRoot, input.executionID)
  await mkdir(directory, { recursive: false })
  const name = fileName(input.language)
  const file = path.join(directory, name)
  const temporary = path.join(directory, `${name}.${randomUUID()}.tmp`)
  // `wx` refuses an existing file, and the rename is atomic within the directory.
  await writeFile(temporary, input.source, { encoding: "utf8", mode: 0o600, flag: "wx" })
  await rename(temporary, file)
  await chmod(file, 0o600).catch(() => {})

  for (const extra of input.extras ?? []) {
    if (!/^[A-Za-z0-9_.-]{1,64}$/.test(extra.name)) throw new Error("An extra script file name is not valid.")
    await writeFile(path.join(directory, extra.name), extra.content, { encoding: "utf8", mode: 0o600, flag: "wx" })
  }

  const canonicalFile = await realpath(file)
  if (!inside(canonicalRoot, canonicalFile)) {
    await rm(directory, { recursive: true, force: true }).catch(() => {})
    throw new Error("The script file resolved outside the script store.")
  }

  const digest = hash(input.source)
  await writeFile(
    path.join(directory, META),
    JSON.stringify(
      {
        executionID: input.executionID,
        projectID: input.projectID,
        language: input.language,
        purpose: input.purpose,
        hash: digest,
        args: [...input.args],
        createdAt: new Date().toISOString(),
        owner: { hostPid: process.pid, startedAt: Date.now() } satisfies Owner,
        ...(input.retainUntil === undefined ? {} : { retainUntil: input.retainUntil }),
      } satisfies Meta,
      null,
      2,
    ),
    { encoding: "utf8", mode: 0o600 },
  )
  return { executionID: input.executionID, directory, file, hash: digest }
}

/** Reads the staged bytes back, so the caller can prove they still match what was approved. */
export async function read(file: string) {
  return readFile(file, "utf8")
}

/** Removes one execution directory, but only when it is a direct child of this project's store. */
export async function remove(data: string, projectID: string, directory: string) {
  const root = await realpath(base(data, projectID)).catch(() => undefined)
  if (root === undefined) return
  const target = await realpath(directory).catch(() => undefined)
  if (target === undefined) return
  if (path.dirname(target) !== root || !identifier.test(path.basename(target))) return
  await rm(target, { recursive: true, force: true }).catch(() => {})
}

/**
 * Reclaims executions that nobody owns any more.
 *
 * A retained execution is removed when its expiry passed. An execution that recorded its owner is
 * reclaimed only after that owner is verifiably gone, so another instance's run - or this process's
 * own staging directory - is never removed however old it looks. A directory with no readable
 * ownership is a leftover from before ownership was recorded, and only its age decides, because an
 * unknown age is not evidence that it is abandoned. Removal is idempotent and records nothing, so a
 * repeated restart cannot produce duplicate cleanup evidence.
 */
export async function sweep(
  data: string,
  projectID: string,
  options: {
    readonly now?: number
    readonly alive?: (pid: number) => boolean
    /** The OS-reported start of a live process, used to detect a reused PID. */
    readonly startedAt?: (pid: number) => number | undefined
  } = {},
) {
  const now = options.now ?? Date.now()
  const alive = options.alive ?? ProcessIdentity.alive
  const starts = new Map<number, number | undefined>()
  const startedAt = (pid: number) => {
    if (!starts.has(pid)) starts.set(pid, (options.startedAt ?? osStartTime)(pid))
    return starts.get(pid)
  }
  const root = base(data, projectID)
  const entries = await readdir(root, { withFileTypes: true }).catch(() => [])
  for (const entry of entries) {
    if (!entry.isDirectory() || !identifier.test(entry.name)) continue
    const directory = path.join(root, entry.name)
    const meta = await readFile(path.join(directory, META), "utf8")
      .then((value) => JSON.parse(value) as Meta)
      .catch(() => undefined)
    if (meta?.retainUntil !== undefined) {
      if (Date.parse(meta.retainUntil) <= now) await remove(data, projectID, directory)
      continue
    }
    if (meta?.owner !== undefined) {
      const owner = meta.owner
      // A live PID is not proof of ownership: Windows and Unix reuse PIDs, and a process that
      // started after this execution was staged is somebody else. Without an OS start time the
      // record is kept, because an unknown process is not evidence that the run is abandoned.
      const abandoned =
        !alive(owner.hostPid) || (startedAt(owner.hostPid) ?? 0) > owner.startedAt + IDENTITY_MARGIN_MS
      if (abandoned) await remove(data, projectID, directory)
      continue
    }
    const age = await stat(directory)
      .then((value) => now - value.mtimeMs)
      .catch(() => 0)
    if (age > ABANDONED_MS) await remove(data, projectID, directory)
  }
}

function osStartTime(pid: number): number | undefined {
  const started = ProcessIdentity.startTime(pid)
  if (started === undefined) return undefined
  const parsed = Date.parse(started)
  return Number.isNaN(parsed) ? undefined : parsed
}

function inside(root: string, target: string) {
  const normalize = (value: string) => value.replace(/[\\/]+$/, "").toLowerCase()
  const boundary = normalize(path.resolve(root))
  const value = normalize(path.resolve(target))
  return value === boundary || value.startsWith(boundary + path.sep)
}
