export * as SkillImport from "./import.js"

import { createHash, randomUUID } from "node:crypto"
import { copyFile, lstat, mkdir, mkdtemp, readFile, readdir, rename, rm, stat, writeFile } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import type { ExtensionApproval } from "@openbots/schema/extension-approval"
import { ConfigMarkdown } from "../config/markdown.js"
import { redact } from "../extension-repository/git.js"
import { SkillAuthoring } from "./authoring.js"
import { SkillManaged } from "./managed.js"

/**
 * Local and Git imports reuse the managed installer's source inspector, which never executes a
 * source file and already rejects ZIP-slip paths, symlinks, oversized archives and excessive entry
 * counts. Unlike a managed install, the copied skill stays user-owned: it is an ordinary directory
 * in the writable skill root, so the existing editor can change it. Installation itself is staged
 * inside the destination and committed with a rename, with the replaced directory kept until every
 * selected skill succeeds.
 */

const maxFile = 20 * 1024 * 1024
const maxTotal = 64 * 1024 * 1024
const maxFiles = 2_000
const maxDescription = 1_024
const maxInstructions = 200_000
const namePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const stagingPrefix = ".import-"
const backupPrefix = ".backup-"

export type Source =
  | { readonly type: "file"; readonly path: string }
  | { readonly type: "folder"; readonly path: string }
  | { readonly type: "zip"; readonly path: string }
  | {
      readonly type: "git"
      readonly url: string
      readonly subdirectory?: string
      readonly reference?: { readonly type: "branch" | "tag" | "commit"; readonly value: string }
      readonly allowLocalNetwork?: boolean
    }

export type Discovered = {
  readonly name: string
  readonly path?: string
  readonly origin?: "builtin" | "global" | "project" | "external" | null
}

export type Conflict = {
  readonly kind: "builtin" | "global" | "project" | "external"
  readonly location: string
  readonly replaceable: boolean
  readonly installed?: { readonly description?: string; readonly content: string; readonly files: string[] }
}

export type PreviewSkill = {
  readonly name: string
  readonly description?: string
  readonly directory: string
  readonly files: readonly string[]
  readonly content: string
  readonly errors: readonly string[]
  readonly warnings: readonly string[]
  /** Relative paths named by SKILL.md that the source does not include. */
  readonly references: readonly string[]
  readonly conflict?: Conflict
}

export type Preview = {
  readonly source: { readonly type: Source["type"]; readonly location: string; readonly commit?: string }
  readonly skills: readonly PreviewSkill[]
  readonly warnings: readonly string[]
}

export type Inspection = Preview & {
  readonly root: string
  /** The folder, checkout, or extracted archive the preview was read from. */
  readonly checkout: string
  readonly cleanup: () => Promise<void>
}

/**
 * The server-side approval this installation spends. The comparison and the write happen in the
 * backend; this module only states the operation it is about to perform, so a caller cannot install
 * an unapproved source, a changed revision, or a different set of skills.
 */
export type ApprovalGuard = {
  readonly id: string
  readonly actor: string
  readonly projectID?: string
  readonly consume: (request: ExtensionApproval.Request) => Promise<void>
}

/**
 * Everything the approval is bound to: the source, the immutable revision, the scope and the exact
 * skills. Permission, dependency, script and credential lists are empty because importing a skill
 * copies text; it grants no execution, no tool access and no credentials by itself.
 */
/**
 * A digest of the bytes that would be written: each selected skill's files, relative paths and
 * contents. A file, folder or ZIP can change without its path changing, so the approval is bound to
 * this digest and not to the location alone. A Git source is already pinned by its commit; this is
 * the binding that also covers a mutable checkout and a rewritten archive.
 */
export async function contentDigest(
  checkout: string,
  skills: readonly { readonly name: string; readonly directory: string; readonly files: readonly string[] }[],
) {
  const hash = createHash("sha256")
  const selected = [...skills].sort((left, right) => (left.name < right.name ? -1 : left.name > right.name ? 1 : 0))
  for (const skill of selected) {
    hash.update(`skill\0${skill.name}\0`)
    for (const file of [...skill.files].sort()) {
      const bytes = await readFile(path.join(checkout, skill.directory, file))
      hash.update(`file\0${file.replaceAll(path.sep, "/")}\0${bytes.byteLength}\0`)
      hash.update(bytes)
    }
  }
  return hash.digest("hex")
}

export function approvalRequest(input: {
  readonly source: Source
  readonly sourceLocation: string
  readonly commit?: string
  /** The content digest from `contentDigest`; omitted only for a caller that cannot compute one. */
  readonly digest?: string
  readonly scope: "global" | "project"
  readonly projectID?: string
  readonly names: readonly string[]
}): ExtensionApproval.Request {
  if (!input.names.length) throw new SkillAuthoring.Failure("INVALID", "Select at least one skill to import.", "name")
  if (input.scope === "project" && !input.projectID)
    throw new SkillAuthoring.Failure("FORBIDDEN", "A project-scoped import needs the project it belongs to.")
  return {
    operation: "install",
    kind: "skill",
    target: [...input.names].sort().join(","),
    scope: input.scope === "global" ? { type: "global" } : { type: "project", projectID: input.projectID! },
    source:
      input.source.type === "git"
        ? redact(input.source.url)
        : `${input.source.type}:${(input.source as { path: string }).path}`,
    ...(input.commit ? { commit: input.commit } : {}),
    ...(input.digest ? { digest: input.digest } : {}),
    permissions: [],
    dependencies: [],
    scripts: [],
    credentials: [],
  }
}

/** Inspects without installing and always releases the temporary checkout. */
export async function preview(input: {
  readonly source: Source
  readonly root: string
  readonly scope?: "global" | "project"
  readonly discovered?: readonly Discovered[]
}): Promise<Preview> {
  const inspection = await inspect(input)
  try {
    return { source: inspection.source, skills: inspection.skills, warnings: inspection.warnings }
  } finally {
    await inspection.cleanup()
  }
}

/** Validates a source and describes its skills, without installing or executing anything. */
export async function inspect(input: {
  readonly source: Source
  readonly root: string
  readonly scope?: "global" | "project"
  readonly discovered?: readonly Discovered[]
}): Promise<Inspection> {
  const root = path.resolve(input.root)
  const inspection = await inspectSource(input.source)
  try {
    const discovered = input.discovered ?? []
    const managed = new Set(await SkillManaged.list(root).then((entries) => entries.map((entry) => entry.name), () => []))
    const counts = new Map<string, number>()
    for (const candidate of inspection.preview.candidates) counts.set(candidate.name, (counts.get(candidate.name) ?? 0) + 1)

    const skills: PreviewSkill[] = []
    for (const candidate of inspection.preview.candidates) {
      const ownSkill = path.posix.join(candidate.directory, "SKILL.md")
      const content = await readFile(
        path.join(inspection.checkout, candidate.files.includes(ownSkill) ? ownSkill : (candidate.files.find((file) => path.posix.basename(file) === "SKILL.md") ?? "")),
        "utf8",
      ).catch(() => "")
      // Detection lists a root-level skill's own files with a `./` prefix that does not match the
      // file list, so read the whole checkout for that one case; a folder source is the skill folder.
      const own = (candidate.directory === "." ? await walk(inspection.checkout) : candidate.files).map((file) =>
        file.replaceAll("\\", "/"),
      )
      const files = own.map((file) => path.posix.relative(candidate.directory, file)).filter((file) => file && !file.startsWith(".."))
      const errors: string[] = []
      const warnings = [...candidate.warnings]
      const missing = missingReferences(content, files)

      if (!namePattern.test(candidate.name) || candidate.name.length > 64)
        errors.push("The skill name must use lowercase letters, numbers, and single hyphens, and be at most 64 characters.")
      if ((counts.get(candidate.name) ?? 0) > 1) errors.push("This source contains more than one skill with this name.")
      if (!candidate.description?.trim()) errors.push("SKILL.md must declare a description in its frontmatter.")
      if ((candidate.description?.trim().length ?? 0) > maxDescription) errors.push("The description is longer than 1024 characters.")
      const body = ConfigMarkdown.parseOption(content)?.content ?? content
      if (body.trim().length > maxInstructions) errors.push("The skill instructions are longer than 200000 characters.")
      if (!content) errors.push("SKILL.md could not be read.")
      if (missing.length) warnings.push(`SKILL.md references files that this source does not include: ${missing.join(", ")}`)

      skills.push({
        name: candidate.name,
        ...(candidate.description ? { description: candidate.description } : {}),
        directory: candidate.directory,
        files,
        content,
        errors,
        warnings,
        references: missing,
        ...(await conflict(root, input.scope ?? "global", candidate.name, discovered, managed).then((value) =>
          value ? { conflict: value } : {},
        )),
      })
    }

    return {
      source: inspection.source,
      root,
      checkout: inspection.checkout,
      skills,
      warnings: inspection.preview.warnings,
      cleanup: inspection.cleanup,
    }
  } catch (error) {
    await inspection.cleanup()
    throw map(error)
  }
}

/** Installs the named skills into the writable root, replacing only explicitly approved skills. */
export async function install(input: {
  readonly source: Source
  readonly root: string
  readonly scope?: "global" | "project"
  readonly projectID?: string
  readonly names: readonly string[]
  readonly replace?: readonly string[]
  readonly discovered?: readonly Discovered[]
  /** The backend approval; installation refuses without one. */
  readonly approval?: ApprovalGuard
}): Promise<{ readonly name: string; readonly location: string }[]> {
  if (!input.names.length) throw new SkillAuthoring.Failure("INVALID", "Select at least one skill to import.", "name")
  const inspection = await inspect({
    source: input.source,
    root: input.root,
    ...(input.scope ? { scope: input.scope } : {}),
    ...(input.discovered ? { discovered: input.discovered } : {}),
  })
  const root = inspection.root
  // Declared before the try so rollback can also undo commits made before a later failure.
  const commit: { target: string; backup?: string }[] = []
  try {
    const selected = input.names.map((name) => {
      const matches = inspection.skills.filter((skill) => skill.name === name)
      if (!matches.length) throw new SkillAuthoring.Failure("INVALID", `${name} is not a compatible skill in this source.`, "name")
      if (matches.length > 1) throw new SkillAuthoring.Failure("CONFLICT", `${name} appears more than once in this source.`, "name")
      const match = matches[0]!
      if (match.errors.length) throw new SkillAuthoring.Failure("INVALID", match.errors.join(" "), "name")
      return match
    })
    const replace = new Set(input.replace ?? [])

    // Every imported skill is an external source, so it is approved here, after the source was
    // inspected and the selection validated, and before anything is written.
    if (!input.approval)
      throw new SkillAuthoring.Failure(
        "FORBIDDEN",
        "Installing skills needs a server-issued approval. Request one and answer it before retrying.",
      )
    await input.approval.consume(
      approvalRequest({
        source: input.source,
        sourceLocation: inspection.source.location,
        ...(inspection.source.commit ? { commit: inspection.source.commit } : {}),
        // The approval was bound to the content a person reviewed; different bytes are a different
        // request even when the source path, name and revision are unchanged.
        digest: await contentDigest(inspection.checkout, selected),
        scope: input.scope ?? "global",
        ...(input.projectID ? { projectID: input.projectID } : {}),
        names: selected.map((skill) => skill.name),
      }),
    )

    // Check every destination before copying so a conflict cannot leave a partial import behind.
    for (const skill of selected) {
      if (!skill.conflict) continue
      if (!replace.has(skill.name))
        throw new SkillAuthoring.Failure("CONFLICT", `A skill named ${skill.name} already exists in this scope.`, "name")
      if (!skill.conflict.replaceable)
        throw new SkillAuthoring.Failure(
          "FORBIDDEN",
          `${skill.name} is read-only (${skill.conflict.kind}) and cannot be replaced by an import.`,
        )
    }

    await mkdir(root, { recursive: true })
    for (const skill of selected) {
      const staging = path.join(root, `${stagingPrefix}${randomUUID()}`)
      try {
        await copy(inspection, skill, staging)
        const target = destination(root, skill.name)
        const backup = (await exists(target)) ? path.join(root, `${backupPrefix}${randomUUID()}`) : undefined
        if (backup) await rename(target, backup)
        try {
          await rename(staging, target)
        } catch (error) {
          if (backup) await rename(backup, target).catch(() => undefined)
          throw error
        }
        commit.push({ target, ...(backup ? { backup } : {}) })
      } finally {
        await rm(staging, { recursive: true, force: true }).catch(() => undefined)
      }
    }

    await Promise.all(commit.flatMap((entry) => (entry.backup ? [rm(entry.backup, { recursive: true, force: true })] : [])))
    return selected.map((skill) => ({ name: skill.name, location: destination(root, skill.name) }))
  } catch (error) {
    // Restore a replaced skill and remove anything this call already committed, in reverse order.
    for (const entry of commit.reverse()) {
      await rm(entry.target, { recursive: true, force: true }).catch(() => undefined)
      if (entry.backup) await rename(entry.backup, entry.target).catch(() => undefined)
    }
    throw map(error)
  } finally {
    await inspection.cleanup()
  }
}

async function copy(inspection: Inspection, skill: PreviewSkill, staging: string) {
  const checkout = inspection.checkout
  let total = 0
  let count = 0
  for (const relative of skill.files) {
    count += 1
    if (count > maxFiles) throw new SkillAuthoring.Failure("INVALID", "The source contains too many files.")
    const source = path.join(checkout, skill.directory, relative)
    const info = await lstat(source)
    if (info.isSymbolicLink()) throw new SkillAuthoring.Failure("INVALID", `${relative} is a symbolic link.`)
    if (!info.isFile()) throw new SkillAuthoring.Failure("INVALID", `${relative} is not a regular file.`)
    if (info.size > maxFile) throw new SkillAuthoring.Failure("INVALID", `${relative} is larger than 20 MB.`)
    total += info.size
    if (total > maxTotal) throw new SkillAuthoring.Failure("INVALID", "The source is larger than the installation limit.")
    const target = path.resolve(staging, relative)
    if (!inside(staging, target) || target === staging) throw new SkillAuthoring.Failure("INVALID", `${relative} escapes the skill directory.`)
    await mkdir(path.dirname(target), { recursive: true })
    await copyFile(source, target)
  }
  if (!(await exists(path.join(staging, "SKILL.md")))) throw new SkillAuthoring.Failure("INVALID", "The skill has no SKILL.md.")
}

async function inspectSource(source: Source): Promise<SkillManaged.Inspection> {
  if (source.type === "file") {
    const staged = await stageFile(source.path)
    try {
      const inspection = await SkillManaged.inspectSource({ type: "folder", path: staged })
      return {
        ...inspection,
        cleanup: async () => {
          await inspection.cleanup()
          await rm(staged, { recursive: true, force: true })
        },
      }
    } catch (error) {
      await rm(staged, { recursive: true, force: true })
      throw map(error)
    }
  }

  const converted: SkillManaged.SourceInput =
    source.type === "git"
      ? {
          type: "git",
          url: source.url,
          ...(source.subdirectory ? { subdirectory: source.subdirectory } : {}),
          ...(source.reference ? { reference: source.reference } : {}),
          ...(source.allowLocalNetwork ? { allowLocalNetwork: true } : {}),
        }
      : source
  try {
    return await SkillManaged.inspectSource(converted)
  } catch (error) {
    throw map(error)
  }
}

/** A single SKILL.md is inspected as a folder of its own so the same detector and limits apply. */
async function stageFile(file: string) {
  const resolved = path.resolve(file)
  if (path.basename(resolved) !== "SKILL.md")
    throw new SkillAuthoring.Failure("INVALID", "Choose a file named SKILL.md.", "path")
  const content = await readFile(resolved, "utf8").catch(() => undefined)
  if (content === undefined) throw new SkillAuthoring.Failure("NOT_FOUND", "The selected SKILL.md no longer exists.", "path")
  const frontmatter = ConfigMarkdown.parseOption(content)?.data as Record<string, unknown> | undefined
  const declared = typeof frontmatter?.name === "string" ? frontmatter.name : undefined
  const name = SkillAuthoring.validateName(declared ?? path.basename(path.dirname(resolved)))
  const directory = await mkdtemp(path.join(tmpdir(), "openbots-skill-file-"))
  await mkdir(path.join(directory, name), { recursive: true })
  await writeFile(path.join(directory, name, "SKILL.md"), content)
  return directory
}

async function conflict(
  root: string,
  scope: "global" | "project",
  name: string,
  discovered: readonly Discovered[],
  managed: ReadonlySet<string>,
): Promise<Conflict | undefined> {
  const target = destination(root, name)
  const match = discovered.find((entry) => entry.name === name)
  if (!(await exists(target))) {
    if (match?.origin === "builtin") return { kind: "builtin", location: match.path ?? "built-in", replaceable: false }
    return undefined
  }
  const kind = match?.origin ?? scope
  const installed = await readInstalled(target)
  if (kind === "builtin" || kind === "external" || managed.has(name))
    return { kind, location: target, replaceable: false, ...(installed ? { installed } : {}) }
  return { kind, location: target, replaceable: true, ...(installed ? { installed } : {}) }
}

function destination(root: string, name: string) {
  const target = path.resolve(root, name)
  if (!inside(root, target) || target === root) throw new SkillAuthoring.Failure("INVALID", "The skill name is not a safe directory name.", "name")
  return target
}

function missingReferences(content: string, files: readonly string[]) {
  const available = new Set(files.map((file) => file.replaceAll(path.sep, "/")))
  const targets = [...content.matchAll(/!?\[[^\]]*\]\(([^)\s]+)(?:\s+"[^"]*")?\)/g)].map((match) => decodeURI(match[1]!))
  return [
    ...new Set(
      targets.filter((target) => {
        if (!target || target.startsWith("#") || target.startsWith("/") || target.includes("://") || target.startsWith("mailto:")) return false
        if (target.endsWith("/")) return false
        const normalized = path.posix.normalize(target.split(/[?#]/)[0]!.replaceAll("\\", "/"))
        if (normalized.startsWith("..")) return false
        return !available.has(normalized)
      }),
    ),
  ]
}

async function readInstalled(target: string) {
  const info = await stat(target)
  if (info.isFile()) {
    return { content: await readFile(target, "utf8").catch(() => ""), files: [path.basename(target)] }
  }
  const skill = path.join(target, "SKILL.md")
  const content = await readFile(skill, "utf8").catch(() => undefined)
  if (content === undefined) return undefined
  const files = (await walk(target)).map((file) => file.replaceAll(path.sep, "/"))
  const description = ConfigMarkdown.parseOption(content)?.data as Record<string, unknown> | undefined
  return {
    ...(typeof description?.description === "string" ? { description: description.description } : {}),
    content,
    files,
  }
}

async function walk(directory: string, relative = ""): Promise<string[]> {
  const entries = await readdir(path.join(directory, relative), { withFileTypes: true }).catch(() => [])
  const files: string[] = []
  for (const entry of entries) {
    if (entry.name.startsWith(".") || entry.name === "node_modules" || entry.isSymbolicLink()) continue
    const next = relative ? path.join(relative, entry.name) : entry.name
    if (entry.isDirectory()) files.push(...(await walk(directory, next)))
    else if (entry.isFile()) files.push(next)
  }
  return files
}

function map(error: unknown): never {
  if (error instanceof SkillAuthoring.Failure) throw error
  if (error instanceof SkillManaged.SkillFailure) {
    if (["SKILL_EXISTS", "DUPLICATE_SKILL"].includes(error.code))
      throw new SkillAuthoring.Failure("CONFLICT", error.message)
    if (["PERMISSION_DENIED", "UNMANAGED_SKILL"].includes(error.code))
      throw new SkillAuthoring.Failure("FORBIDDEN", error.message)
    if (error.code === "INVALID_SOURCE") throw new SkillAuthoring.Failure("NOT_FOUND", error.message)
    throw new SkillAuthoring.Failure("INVALID", error.message)
  }
  throw error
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
