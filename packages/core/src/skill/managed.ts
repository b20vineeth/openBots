export * as SkillManaged from "./managed.js"

import { randomUUID } from "node:crypto"
import { mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { inflateRawSync } from "node:zlib"
import { Schema } from "effect"
import {
  ErrorCode,
  Manifest,
  type Installed,
  type Managed,
  type Source,
  type Update,
} from "@openbots/schema/skill-managed"
import type { ExtensionRepository } from "@openbots/schema/extension-repository"
import type { Permission } from "@openbots/schema/permission"
import { detectComponents } from "../extension-repository/detect.js"
import { install as installExtensions, InstallFailure, type Spend as InstallSpend } from "../extension-repository/install.js"
import { inspectRepository } from "../extension-repository/inspect.js"
import type { Audit } from "../extension-repository/security.js"

/**
 * Managed skills reuse the Git inspector and the approved installer from the extension pipeline:
 * this module only adds the directory layout, the install record, and the lifecycle around them.
 * A skill copied here is an ordinary directory under `<root>/<name>`, so existing discovery finds
 * it; disabling renames it under a dot-directory that discovery already skips.
 */

const manifestFile = ".openbots-skills.json"
const disabledDirectory = ".disabled"
const maxDepth = 6
const maxZipFile = 20 * 1024 * 1024
const maxZipTotal = 64 * 1024 * 1024
const maxZipEntries = 2_000

const decodeManifest = Schema.decodeUnknownOption(Schema.fromJsonString(Manifest))

export class SkillFailure extends Error {
  constructor(
    readonly code: typeof ErrorCode.Type,
    message: string,
    readonly detail?: string,
  ) {
    super(message)
    this.name = "SkillFailure"
  }
}

export type SourceInput =
  | {
      readonly type: "git"
      readonly url: string
      readonly reference?: ExtensionRepository.GitReference
      readonly subdirectory?: string
      readonly allowLocalNetwork?: boolean
    }
  | { readonly type: "folder"; readonly path: string }
  | { readonly type: "zip"; readonly path: string }

export type Inspection = {
  readonly preview: ExtensionRepository.Preview
  readonly source: Source
  /** Where the candidates' files live: a checkout, the folder, or an extracted archive. */
  readonly checkout: string
  readonly cleanup: () => Promise<void>
}

export type InstallInput = {
  readonly source: SourceInput
  readonly root: string
  readonly names: readonly string[]
  readonly approval: ExtensionRepository.Approval
  /** Spends the server-issued approval for this operation; there is no other way to authorize one. */
  readonly spend: InstallSpend
  readonly policy?: Permission.ApprovalSettings
  readonly audit?: Audit
  readonly operation?: "install" | "update"
  readonly signal?: AbortSignal
  readonly onProgress?: (progress: ExtensionRepository.Progress) => void
}

/** Validates a source and lists its skills without executing or installing anything. */
export async function inspectSource(input: SourceInput): Promise<Inspection> {
  if (input.type === "git") {
    const result = await inspectRepository(input.url, {
      keepCheckout: true,
      ...(input.reference ? { reference: input.reference } : {}),
      ...(input.subdirectory ? { subdirectory: input.subdirectory } : {}),
      ...(input.allowLocalNetwork ? { allowLocalNetwork: true } : {}),
    })
    return {
      preview: {
        ...result.preview,
        candidates: result.preview.candidates.filter((candidate) => candidate.kind === "skill"),
      },
      source: {
        type: "git",
        location: result.preview.repository.webUrl,
        ...(input.reference ? { reference: input.reference.value, referenceType: input.reference.type } : {}),
        commit: result.preview.commit,
      },
      checkout: result.checkout ?? "",
      cleanup: result.cleanup,
    }
  }

  if (input.type === "folder") {
    const root = path.resolve(input.path)
    if (!(await isDirectory(root))) throw new SkillFailure("INVALID_SOURCE", "Choose a folder that contains a SKILL.md file.")
    const found = await candidatesFrom(root)
    return {
      preview: localPreview(root, found.candidates, found.warnings),
      source: { type: "folder", location: root },
      checkout: root,
      cleanup: async () => undefined,
    }
  }

  const file = path.resolve(input.path)
  if (!(await isFile(file))) throw new SkillFailure("INVALID_SOURCE", "Choose a ZIP archive that exists.")
  const directory = await mkdtemp(path.join(tmpdir(), "openbots-skill-zip-"))
  try {
    await extractZip(file, directory)
    const found = await candidatesFrom(directory)
    return {
      preview: localPreview(file, found.candidates, found.warnings),
      source: { type: "zip", location: file },
      checkout: directory,
      cleanup: async () => {
        await rm(directory, { recursive: true, force: true })
      },
    }
  } catch (error) {
    await rm(directory, { recursive: true, force: true })
    throw error
  }
}

/** Installs the named skills through the approved extension pipeline and records where they came from. */
export async function install(input: InstallInput): Promise<Installed[]> {
  const root = path.resolve(input.root)
  const inspection = await inspectSource(input.source)
  try {
    const selected = select(inspection.preview.candidates, input.names)
    for (const candidate of selected) {
      if (await exists(path.join(root, candidate.name)) || (await exists(path.join(root, disabledDirectory, candidate.name)))) {
        throw new SkillFailure("SKILL_EXISTS", `${candidate.name} is already installed in this scope.`)
      }
    }

    const installed = await installExtensions({
      checkout: inspection.checkout,
      preview: { ...inspection.preview, candidates: selected },
      destination: root,
      approval: { ...input.approval, candidates: selected.map((candidate) => candidate.id) },
      spend: input.spend,
      ...(input.policy ? { policy: input.policy } : {}),
      ...(input.audit ? { audit: input.audit } : {}),
      ...(input.operation ? { operation: input.operation } : {}),
      ...(input.signal ? { signal: input.signal } : {}),
      ...(input.onProgress ? { onProgress: input.onProgress } : {}),
    })

    try {
      const manifest = await readManifest(root)
      const names = new Set(installed.map((item) => item.name))
      await writeManifest(root, {
        version: 1,
        skills: [
          ...manifest.skills.filter((skill) => !names.has(skill.name)),
          ...installed.map((item) => ({
            name: item.name,
            enabled: true,
            directory: item.name,
            source: inspection.source,
            installedAt: Date.now(),
          })),
        ],
      })
    } catch (error) {
      await Promise.all(installed.map((item) => rm(item.location, { recursive: true, force: true })))
      throw error
    }

    return installed.map((item) => ({
      name: item.name,
      location: item.location,
      enabled: true,
      source: inspection.source.type,
      ...(inspection.source.commit ? { commit: inspection.source.commit } : {}),
    }))
  } finally {
    await inspection.cleanup()
  }
}

export async function list(root: string): Promise<Managed[]> {
  const manifest = await readManifest(path.resolve(root))
  return [...manifest.skills].sort((left, right) => left.name.localeCompare(right.name))
}

/** Disabling moves the skill out of the scanned tree; no file is deleted and enabling restores it. */
export async function setEnabled(input: { readonly root: string; readonly name: string; readonly enabled: boolean }): Promise<Managed> {
  const root = path.resolve(input.root)
  const manifest = await readManifest(root)
  const entry = manifest.skills.find((skill) => skill.name === input.name)
  if (!entry) throw new SkillFailure("UNMANAGED_SKILL", `${input.name} is not a managed skill.`)
  const active = managedPath(root, entry.directory)
  const disabled = managedPath(root, disabledDirectory, entry.directory)

  if (input.enabled && !(await exists(active)) && (await exists(disabled))) {
    await rename(disabled, active)
  }
  if (!input.enabled && (await exists(active))) {
    await mkdir(path.dirname(disabled), { recursive: true })
    await rename(active, disabled)
  }

  const updated: Managed = { ...entry, enabled: input.enabled }
  await writeManifest(root, {
    version: 1,
    skills: manifest.skills.map((skill) => (skill.name === entry.name ? updated : skill)),
  })
  return updated
}

/** Only a skill this service recorded can be removed; a user-managed directory is left alone. */
export async function uninstall(input: { readonly root: string; readonly name: string }): Promise<void> {
  const root = path.resolve(input.root)
  const manifest = await readManifest(root)
  const entry = manifest.skills.find((skill) => skill.name === input.name)
  if (!entry) throw new SkillFailure("UNMANAGED_SKILL", `${input.name} is not a managed skill; remove it manually if it is yours.`)
  await rm(managedPath(root, entry.directory), { recursive: true, force: true })
  await rm(managedPath(root, disabledDirectory, entry.directory), { recursive: true, force: true })
  await writeManifest(root, { version: 1, skills: manifest.skills.filter((skill) => skill.name !== entry.name) })
}

export async function checkUpdate(input: {
  readonly root: string
  readonly name: string
  readonly allowLocalNetwork?: boolean
}): Promise<Update> {
  const root = path.resolve(input.root)
  const manifest = await readManifest(root)
  const entry = manifest.skills.find((skill) => skill.name === input.name)
  if (!entry) throw new SkillFailure("UNMANAGED_SKILL", `${input.name} is not a managed skill.`)
  if (entry.source.type !== "git") {
    return {
      name: entry.name,
      available: false,
      reason: "Only Git-installed skills can be updated; folder and ZIP copies are managed snapshots.",
    }
  }

  const inspection = await inspectSource({
    type: "git",
    url: entry.source.location,
    ...(entry.source.reference
      ? { reference: { type: entry.source.referenceType ?? "branch", value: entry.source.reference } }
      : {}),
    ...(input.allowLocalNetwork ? { allowLocalNetwork: true } : {}),
  })
  try {
    const candidate = inspection.preview.candidates.find((item) => item.name === entry.name)
    if (!candidate) return { name: entry.name, available: false, reason: "The repository no longer contains this skill." }
    return {
      name: entry.name,
      available: inspection.preview.commit !== entry.source.commit,
      ...(entry.source.commit ? { current: entry.source.commit } : {}),
      latest: inspection.preview.commit,
    }
  } finally {
    await inspection.cleanup()
  }
}

/**
 * Installs the newer revision beside the current one and swaps directories only after the new copy
 * exists, so a failed update leaves the installed skill untouched.
 */
export async function applyUpdate(input: InstallInput & { readonly name: string }): Promise<Installed> {
  const root = path.resolve(input.root)
  const manifest = await readManifest(root)
  const entry = manifest.skills.find((skill) => skill.name === input.name)
  if (!entry) throw new SkillFailure("UNMANAGED_SKILL", `${input.name} is not a managed skill.`)
  const update = await checkUpdate({
    root,
    name: input.name,
    ...(input.source.type === "git" && input.source.allowLocalNetwork ? { allowLocalNetwork: true } : {}),
  })
  if (!update.available) throw new SkillFailure("UPDATE_UNAVAILABLE", update.reason ?? `${input.name} is already up to date.`)

  const staging = path.join(root, `.staging-${randomUUID()}`)
  const backup = path.join(root, `.backup-${randomUUID()}`)
  try {
    const [installed] = await install({ ...input, root: staging, names: [input.name], operation: "update" })
    if (!installed) throw new SkillFailure("INSTALLATION_FAILED", `${input.name} was not installed.`)
    const staged = (await readManifest(staging)).skills.find((skill) => skill.name === input.name)
    const fresh = path.join(staging, installed.name)
    if (!staged || !(await exists(fresh))) throw new SkillFailure("INSTALLATION_FAILED", `${input.name} did not appear after installation.`)

    const active = managedPath(root, entry.directory)
    const disabled = managedPath(root, disabledDirectory, entry.directory)
    const current = (await exists(active)) ? active : (await exists(disabled)) ? disabled : undefined
    if (current) await rename(current, backup)
    try {
      if (entry.enabled) await rename(fresh, active)
      else {
        await mkdir(path.dirname(disabled), { recursive: true })
        await rename(fresh, disabled)
      }
    } catch (error) {
      if (current) await rename(backup, current).catch(() => undefined)
      throw error
    }
    await rm(backup, { recursive: true, force: true }).catch(() => undefined)
    await writeManifest(root, {
      version: 1,
      skills: manifest.skills.map((skill) => (skill.name === entry.name ? { ...skill, source: staged.source, installedAt: staged.installedAt } : skill)),
    })
    return {
      name: installed.name,
      location: entry.enabled ? active : disabled,
      enabled: entry.enabled,
      source: staged.source.type,
      ...(staged.source.commit ? { commit: staged.source.commit } : {}),
    }
  } finally {
    await rm(staging, { recursive: true, force: true })
  }
}

function select(candidates: readonly ExtensionRepository.Candidate[], names: readonly string[]) {
  if (!names.length) throw new SkillFailure("INVALID_SKILL", "Select at least one skill to install.")
  return names.map((name) => {
    const matches = candidates.filter((candidate) => candidate.name === name)
    if (!matches.length) throw new SkillFailure("INVALID_SKILL", `${name} is not a compatible skill in this source.`)
    if (matches.length > 1) {
      throw new SkillFailure(
        "DUPLICATE_SKILL",
        `${name} appears in more than one directory (${matches.map((match) => match.directory).join(", ")}).`,
      )
    }
    return matches[0]!
  })
}

async function candidatesFrom(root: string) {
  const files = await walk(root)
  const detected = await detectComponents({ root, files })
  return {
    candidates: detected.candidates.filter((candidate) => candidate.kind === "skill"),
    warnings: detected.warnings,
  }
}

/** All files below a source root, skipping dot directories and `node_modules`, never following links. */
async function walk(root: string, directory = "", depth = 0): Promise<string[]> {
  if (depth > maxDepth) return []
  const entries = await readdir(path.join(root, directory), { withFileTypes: true }).catch(() => [])
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.isSymbolicLink()) continue
    const relative = directory ? `${directory}/${entry.name}` : entry.name
    if (entry.isDirectory()) files.push(...(await walk(root, relative, depth + 1)))
    else if (entry.isFile()) files.push(relative)
  }
  return files
}

function localPreview(
  location: string,
  candidates: readonly ExtensionRepository.Candidate[],
  warnings: readonly string[],
): ExtensionRepository.Preview {
  return {
    repository: { input: location, webUrl: location, cloneUrl: location, host: "local", path: location },
    commit: "local",
    candidates: [...candidates],
    warnings: [
      ...warnings,
      ...(candidates.length ? [] : ["No compatible SKILL.md was found in this source."]),
    ],
  }
}

function manifestPath(root: string) {
  return path.join(root, manifestFile)
}

function managedPath(root: string, ...segments: readonly string[]) {
  const target = path.resolve(root, ...segments)
  if (!inside(root, target) || target === root) throw new SkillFailure("PATH_TRAVERSAL", "The skill directory is outside the managed root.")
  return target
}

async function readManifest(root: string): Promise<typeof Manifest.Type> {
  const text = await readFile(manifestPath(root), "utf8").catch(() => undefined)
  if (!text) return { version: 1, skills: [] }
  const decoded = decodeManifest(text)
  if (decoded._tag === "None") throw new SkillFailure("MANIFEST_INVALID", "The managed skill manifest is not readable.")
  return decoded.value
}

async function writeManifest(root: string, manifest: typeof Manifest.Type) {
  await mkdir(root, { recursive: true })
  const temporary = `${manifestPath(root)}.${randomUUID()}`
  await writeFile(temporary, JSON.stringify(manifest, null, 2))
  await rename(temporary, manifestPath(root))
}

/** Reads the central directory instead of shelling out, and refuses anything that escapes the target. */
async function extractZip(file: string, destination: string) {
  const buffer = await readFile(file)
  const end = centralDirectoryOffset(buffer)
  const count = buffer.readUInt16LE(end + 10)
  if (count > maxZipEntries) throw new SkillFailure("ZIP_INVALID", "The archive contains too many files.")
  let cursor = buffer.readUInt32LE(end + 16)
  let total = 0

  for (let index = 0; index < count; index++) {
    if (cursor + 46 > buffer.length || buffer.readUInt32LE(cursor) !== 0x02014b50) {
      throw new SkillFailure("ZIP_INVALID", "The ZIP archive's index is malformed.")
    }
    const flags = buffer.readUInt16LE(cursor + 8)
    const method = buffer.readUInt16LE(cursor + 10)
    const compressed = buffer.readUInt32LE(cursor + 20)
    const size = buffer.readUInt32LE(cursor + 24)
    const nameLength = buffer.readUInt16LE(cursor + 28)
    const extraLength = buffer.readUInt16LE(cursor + 30)
    const commentLength = buffer.readUInt16LE(cursor + 32)
    const attributes = buffer.readUInt32LE(cursor + 38)
    const local = buffer.readUInt32LE(cursor + 42)
    const name = buffer.toString("utf8", cursor + 46, cursor + 46 + nameLength)
    cursor += 46 + nameLength + extraLength + commentLength

    if (name.endsWith("/")) continue
    if (flags & 1) throw new SkillFailure("ZIP_INVALID", "Encrypted ZIP entries are not supported.")
    if (((attributes >>> 16) & 0o170000) === 0o120000) throw new SkillFailure("SYMLINK_REJECTED", `${name} is a symbolic link.`)
    const relative = safeZipPath(name)
    if (!relative) throw new SkillFailure("ZIP_TRAVERSAL", `The archive contains an unsafe path: ${name}`)
    if (size > maxZipFile || total + size > maxZipTotal) {
      throw new SkillFailure("ZIP_INVALID", "The archive is larger than the installation limit.")
    }

    const localNameLength = buffer.readUInt16LE(local + 26)
    const localExtraLength = buffer.readUInt16LE(local + 28)
    const start = local + 30 + localNameLength + localExtraLength
    if (start + compressed > buffer.length) throw new SkillFailure("ZIP_INVALID", "The archive is truncated.")
    const raw = buffer.subarray(start, start + compressed)
    const data = method === 0 ? raw : method === 8 ? inflateRawSync(raw) : undefined
    if (!data) throw new SkillFailure("ZIP_INVALID", `Unsupported ZIP compression for ${name}.`)
    total += data.length

    const target = path.resolve(destination, relative)
    if (!inside(destination, target) || target === destination) throw new SkillFailure("ZIP_TRAVERSAL", `The archive escapes its destination: ${name}`)
    await mkdir(path.dirname(target), { recursive: true })
    await writeFile(target, data)
  }
}

function centralDirectoryOffset(buffer: Buffer) {
  const minimum = Math.max(0, buffer.length - 65_557)
  for (let offset = buffer.length - 22; offset >= minimum; offset--) {
    if (buffer.readUInt32LE(offset) === 0x06054b50) return offset
  }
  throw new SkillFailure("ZIP_INVALID", "The file is not a ZIP archive.")
}

function safeZipPath(name: string) {
  if (!name || name.includes("\\") || name.includes("\0") || name.startsWith("/") || /^[A-Za-z]:/.test(name)) return undefined
  const segments = name.split("/")
  if (segments.some((segment) => segment === "" || segment === "." || segment === "..")) return undefined
  return segments.join(path.sep)
}

function inside(parent: string, child: string) {
  const relative = path.relative(parent, child)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

async function exists(target: string) {
  return stat(target).then(
    () => true,
    () => false,
  )
}

async function isDirectory(target: string) {
  return stat(target).then(
    (info) => info.isDirectory(),
    () => false,
  )
}

async function isFile(target: string) {
  return stat(target).then(
    (info) => info.isFile(),
    () => false,
  )
}

export { InstallFailure }
