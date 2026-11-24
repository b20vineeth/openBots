export * as SkillExport from "./export.js"

import { randomUUID } from "node:crypto"
import { copyFile, lstat, mkdir, readdir, rename, rm, stat } from "node:fs/promises"
import path from "node:path"
import { SkillAuthoring } from "./authoring.js"

/**
 * Export copies a skill package as ordinary files, so the result can be imported again from a
 * folder. It never reads the destination as a skill and never runs anything from either side.
 */

const maxFiles = 2_000
const maxFile = 20 * 1024 * 1024
const maxTotal = 64 * 1024 * 1024
const skippedDirectories = new Set([".git", "node_modules"])

export type Exported = {
  readonly name: string
  readonly location: string
  readonly files: number
}

export async function exportSkill(input: {
  readonly path: string
  readonly destination: string
}): Promise<Exported> {
  const source = path.resolve(input.path)
  const directory = path.basename(source) === "SKILL.md"
  const name = directory ? path.basename(path.dirname(source)) : path.basename(source, ".md")
  if (!name) throw new SkillAuthoring.Failure("INVALID", "This skill has no directory name to export.")

  const sourceRoot = directory ? path.dirname(source) : undefined
  const destination = path.resolve(input.destination)
  const target = path.join(destination, name)
  if (
    sourceRoot !== undefined &&
    (inside(sourceRoot, destination) || inside(sourceRoot, target))
  )
    throw new SkillAuthoring.Failure("INVALID", "Choose a destination outside the skill's own folder.")
  if (await exists(target))
    throw new SkillAuthoring.Failure("CONFLICT", `A folder named ${name} already exists in the destination.`)

  const sourceInfo = await lstat(source).catch(() => undefined)
  if (!sourceInfo) throw new SkillAuthoring.Failure("NOT_FOUND", `${input.path} no longer exists.`)
  if (sourceInfo.isSymbolicLink())
    throw new SkillAuthoring.Failure("FORBIDDEN", "A symbolic link cannot be exported as a skill.")

  await mkdir(destination, { recursive: true })
  const staging = path.join(destination, `.openbots-export-${randomUUID()}`)
  try {
    await mkdir(staging)
    const files =
      sourceRoot === undefined
        ? await copyStandalone(source, staging)
        : await copyDirectory(sourceRoot, staging, { files: 0, bytes: 0 })
    if (files.files === 0) throw new SkillAuthoring.Failure("INVALID", "This skill has no files to export.")
    await rename(staging, target)
    return { name, location: target, files: files.files }
  } catch (error) {
    await rm(staging, { recursive: true, force: true }).catch(() => undefined)
    throw error
  }
}

async function copyStandalone(source: string, staging: string) {
  const info = await lstat(source)
  if (!info.isFile()) throw new SkillAuthoring.Failure("INVALID", "Only a SKILL.md or standalone skill file can be exported.")
  if (info.size > maxFile) throw new SkillAuthoring.Failure("INVALID", "The skill file is larger than the export limit.")
  await copyFile(source, path.join(staging, "SKILL.md"))
  return { files: 1, bytes: info.size }
}

async function copyDirectory(
  source: string,
  target: string,
  totals: { files: number; bytes: number },
): Promise<{ files: number; bytes: number }> {
  const entries = await readdir(source, { withFileTypes: true })
  for (const entry of entries) {
    if (entry.isDirectory() && skippedDirectories.has(entry.name)) continue
    const from = path.join(source, entry.name)
    const to = path.join(target, entry.name)
    if (entry.isSymbolicLink())
      throw new SkillAuthoring.Failure("FORBIDDEN", `${entry.name} is a symbolic link and cannot be exported.`)
    if (entry.isDirectory()) {
      if (!inside(source, from) || !inside(target, to))
        throw new SkillAuthoring.Failure("FORBIDDEN", `${entry.name} escapes the skill folder.`)
      await mkdir(to)
      await copyDirectory(from, to, totals)
      continue
    }
    if (!entry.isFile()) continue
    const info = await stat(from)
    totals.files += 1
    totals.bytes += info.size
    if (totals.files > maxFiles)
      throw new SkillAuthoring.Failure("INVALID", "The skill contains more files than the export limit.")
    if (info.size > maxFile || totals.bytes > maxTotal)
      throw new SkillAuthoring.Failure("INVALID", "The skill is larger than the export limit.")
    await copyFile(from, to)
  }
  return totals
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
