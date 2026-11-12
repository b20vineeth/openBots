export * as SkillAuthoring from "./authoring.js"

import { createHash } from "node:crypto"
import { mkdir, readFile, realpath, rename, rm, stat, writeFile } from "node:fs/promises"
import path from "node:path"
import { ConfigMarkdown } from "../config/markdown.js"

/**
 * Writes are limited to the two OpenBots-owned skill roots: the global configuration directory and
 * the selected project's `.openbots` directory. Skills discovered from `.claude`, `.agents`, legacy
 * config directories, or built into the application are readable but never writable here.
 */

const namePattern = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
const maxName = 64
const maxDescription = 1024
const maxInstructions = 200_000
const manifestFile = ".openbots-skills.json"

export type Scope = "global" | "project"
export type Roots = {
  readonly global: string
  readonly project: string
  readonly legacyGlobal: string
  readonly legacyProject: string
}
export type FailureCode = "INVALID" | "CONFLICT" | "FORBIDDEN" | "NOT_FOUND"

export class Failure extends Error {
  constructor(
    readonly code: FailureCode,
    message: string,
    readonly field?: string,
  ) {
    super(message)
    this.name = "SkillAuthoring.Failure"
  }
}

export function roots(input: { readonly global: string; readonly directory: string }): Roots {
  return {
    global: path.resolve(input.global, "skills"),
    project: path.resolve(input.directory, ".openbots", "skills"),
    // Discovery still reads the singular directories used by earlier releases. New skills use the
    // plural roots, but existing skills there stay editable in place.
    legacyGlobal: path.resolve(input.global, "skill"),
    legacyProject: path.resolve(input.directory, ".openbots", "skill"),
  }
}

export function validateName(value: string) {
  const name = value.trim().toLowerCase()
  if (!name) throw new Failure("INVALID", "Enter a skill name.", "name")
  if (name.length > maxName) throw new Failure("INVALID", `Skill names are at most ${maxName} characters.`, "name")
  if (!namePattern.test(name))
    throw new Failure(
      "INVALID",
      "Use lowercase letters, numbers, and single hyphens, for example release-notes.",
      "name",
    )
  return name
}

function validateDescription(value: string) {
  const description = value.trim()
  if (!description) throw new Failure("INVALID", "Describe when this skill should be used.", "description")
  if (description.length > maxDescription)
    throw new Failure("INVALID", `Descriptions are at most ${maxDescription} characters.`, "description")
  return description
}

function validateInstructions(value: string) {
  const instructions = value.trim()
  if (!instructions) throw new Failure("INVALID", "Add the instructions this skill should follow.", "instructions")
  if (instructions.length > maxInstructions)
    throw new Failure("INVALID", "The instructions are too long.", "instructions")
  return instructions
}

/** Creates `<root>/<name>/SKILL.md` and never overwrites a skill already in that scope. */
export async function create(input: {
  readonly root: string
  readonly name: string
  readonly description: string
  readonly instructions: string
}) {
  const name = validateName(input.name)
  const description = validateDescription(input.description)
  const instructions = validateInstructions(input.instructions)
  const root = path.resolve(input.root)
  const directory = path.join(root, name)

  await mkdir(root, { recursive: true })
  // Creating the folder non-recursively claims this name atomically, so a concurrent create cannot
  // make this request overwrite or later remove the other skill's directory.
  await mkdir(directory).catch((error: NodeJS.ErrnoException) => {
    if (error.code === "EEXIST")
      throw new Failure("CONFLICT", `A skill named ${name} already exists in this scope.`, "name")
    throw error
  })

  if (await exists(path.join(root, `${name}.md`))) {
    await rm(directory, { force: true }).catch(() => undefined)
    throw new Failure("CONFLICT", `A skill named ${name} already exists in this scope.`, "name")
  }

  const content = ConfigMarkdown.stringify(instructions, { name, description })
  try {
    await writeFile(path.join(directory, "SKILL.md"), content, { encoding: "utf8", flag: "wx" })
  } catch (error) {
    // Only remove the empty folder this call claimed; never recurse into files another process added.
    await rm(directory, { force: true }).catch(() => undefined)
    throw error
  }
  return path.join(directory, "SKILL.md")
}

/** Reads a skill for editing and returns the revision used to detect concurrent changes. */
export async function read(input: { readonly roots: Roots; readonly file: string }) {
  const target = await authorized(input.roots, input.file)
  const content = await readFile(target.path, "utf8").catch(() => undefined)
  if (content === undefined) throw new Failure("NOT_FOUND", `${input.file} no longer exists.`)
  // The editor works on the markdown body; the revision covers the whole file so unchanged
  // frontmatter still participates in concurrency detection.
  return { content: ConfigMarkdown.parseOption(content)?.content ?? content, revision: revisionOf(content) }
}

/**
 * Rewrites the frontmatter fields the form owns and preserves every other field, including
 * `metadata` and `disable-model-invocation`, and the markdown body.
 */
export async function update(input: {
  readonly roots: Roots
  readonly file: string
  readonly name?: string
  readonly description: string
  readonly instructions: string
  readonly revision: string
}) {
  const description = validateDescription(input.description)
  const instructions = validateInstructions(input.instructions)
  const target = await authorized(input.roots, input.file)
  if (await isManaged(target.root, target.name))
    throw new Failure("FORBIDDEN", `${target.name} was installed from an external source. Duplicate it to edit a copy.`)

  const current = await readFile(target.path, "utf8").catch(() => undefined)
  if (current === undefined) throw new Failure("NOT_FOUND", `${input.file} no longer exists.`)
  if (revisionOf(current) !== input.revision)
    throw new Failure("CONFLICT", "This skill changed on disk after it was opened. Reload it before saving.")

  const parsed = ConfigMarkdown.parse(current)
  const name = input.name === undefined ? target.name : validateName(input.name)
  const moved = name === target.name ? undefined : await relocate(target, name)
  try {
    const frontmatter = {
      ...parsed.data,
      name: name === target.name ? (parsed.data.name ?? target.name) : name,
      description,
    }
    await writeAtomic(moved?.file ?? target.path, ConfigMarkdown.stringify(instructions, frontmatter))
  } catch (error) {
    if (moved) await moved.undo()
    throw error
  }
}

/** Removes a user-managed skill directory after the caller has confirmed the deletion. */
export async function remove(input: { readonly roots: Roots; readonly file: string }) {
  const target = await authorized(input.roots, input.file)
  if (await isManaged(target.root, target.name))
    throw new Failure("FORBIDDEN", `${target.name} was installed from an external source and is managed by its installer.`)

  if (path.basename(target.path) === "SKILL.md") {
    const directory = path.dirname(target.path)
    if (!(await exists(path.join(directory, "SKILL.md")))) throw new Failure("NOT_FOUND", `${input.file} no longer exists.`)
    await rm(directory, { recursive: true, force: true })
    return
  }

  if (!(await exists(target.path))) throw new Failure("NOT_FOUND", `${input.file} no longer exists.`)
  await rm(target.path, { force: true })
}

/** Moves a skill to its new folder or file name without overwriting another skill. */
async function relocate(
  target: { readonly root: string; readonly path: string },
  name: string,
) {
  const directory = path.basename(target.path) === "SKILL.md"
  const current = directory ? path.dirname(target.path) : target.path
  const parent = path.dirname(current)
  const next = directory ? path.join(parent, name) : path.join(parent, `${name}.md`)
  const relative = path.relative(target.root, next)
  if (!relative || relative.startsWith("..") || path.isAbsolute(relative))
    throw new Failure("INVALID", "The skill name is not a safe directory name.", "name")

  for (const candidate of directory ? [next, path.join(parent, `${name}.md`)] : [next, path.join(parent, name)]) {
    if (await exists(candidate))
      throw new Failure("CONFLICT", `A skill named ${name} already exists in this scope.`, "name")
  }

  await rename(current, next)
  return {
    file: directory ? path.join(next, "SKILL.md") : next,
    undo: async () => {
      await rename(next, current).catch(() => undefined)
    },
  }
}

async function authorized(roots: Roots, file: string) {
  const target = path.resolve(file)
  for (const root of [roots.global, roots.project, roots.legacyGlobal, roots.legacyProject]) {
    const relative = path.relative(root, target)
    if (!relative || relative.startsWith("..") || path.isAbsolute(relative)) continue
    const segments = relative.split(path.sep)
    const directorySkill = segments.length === 2 && segments[1] === "SKILL.md"
    const standaloneSkill = segments.length === 1 && segments[0]!.endsWith(".md") && segments[0] !== "SKILL.md"
    if (!directorySkill && !standaloneSkill) continue

    // A symlink inside the skill root must not turn a write into one outside it.
    const canonicalRoot = await realpath(root).catch(() => root)
    const canonicalTarget = await realpath(target).catch(() => target)
    const canonical = path.relative(canonicalRoot, canonicalTarget)
    if (!canonical || canonical.startsWith("..") || path.isAbsolute(canonical)) continue

    if (directorySkill) return { root, name: segments[0]!, path: target }
    return { root, name: segments[0]!.slice(0, -3), path: target }
  }
  throw new Failure("FORBIDDEN", "Only skills in the global or project OpenBots skill directory can be changed.")
}

/** Managed installs keep their installer's ownership: editing or deleting one would break updates. */
async function isManaged(root: string, name: string) {
  const text = await readFile(path.join(root, manifestFile), "utf8").catch(() => undefined)
  if (!text) return false
  try {
    const parsed: unknown = JSON.parse(text)
    const skills = typeof parsed === "object" && parsed !== null && "skills" in parsed ? parsed.skills : undefined
    if (!Array.isArray(skills)) return false
    return skills.some((entry) => typeof entry === "object" && entry !== null && "name" in entry && entry.name === name)
  } catch {
    return false
  }
}

function revisionOf(content: string) {
  return createHash("sha256").update(content).digest("hex")
}

/** A temporary file in the same directory keeps a failed write from truncating the original. */
async function writeAtomic(target: string, content: string) {
  const temporary = `${target}.${createHash("sha256").update(String(Date.now())).digest("hex").slice(0, 12)}`
  await writeFile(temporary, content, "utf8")
  try {
    await rename(temporary, target)
  } catch (error) {
    await rm(temporary, { force: true })
    throw error
  }
}

async function exists(target: string) {
  return stat(target).then(
    () => true,
    () => false,
  )
}
