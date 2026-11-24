export * as ExtensionFilesystem from "./filesystem.js"

/**
 * Filesystem access for an isolated extension.
 *
 * The runtime process has no grant on any project directory: it can read only its own staged bundle
 * and mailbox. Every operation here is therefore mediated by the trusted host, which owns the
 * project root, the invocation context and the live grant journal. The checks below are the second
 * line of defense behind the unsandboxed host, not the sandbox itself.
 */

import { lstat, readFile, readdir, realpath, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { Capabilities } from "../capabilities.js"
import { ExecutionContext } from "../execution-context.js"
import { ExtensionError } from "../error.js"

const textLimit = 4 * 1024 * 1024

type Relative = string

/** Reads one UTF-8 file below the invocation's project root. */
export async function read(context: ExecutionContext.Context, value: unknown) {
  ExecutionContext.requireCapability(context, "filesystem.read", "project")
  const file = await resolve(context, value, "read")
  const data = await readFile(file).catch((cause: unknown) => {
    throw new ExtensionError("failed", { cause, message: "The file could not be read." })
  })

  if (data.byteLength > textLimit) throw new ExtensionError("tooLarge")
  return data.toString("utf8")
}

/** Replaces one UTF-8 file below the invocation's project root. */
export async function write(context: ExecutionContext.Context, value: unknown) {
  ExecutionContext.requireCapability(context, "filesystem.write", "project")
  if (typeof value !== "object" || value === null) throw new ExtensionError("input")
  if (!("path" in value) || !("content" in value)) throw new ExtensionError("input")
  if (typeof value.content !== "string" || Buffer.byteLength(value.content) > textLimit)
    throw new ExtensionError("tooLarge")
  const file = await resolve(context, value.path, "write")

  await writeFile(file, value.content, { encoding: "utf8", flag: "w" }).catch((cause: unknown) => {
    throw new ExtensionError("failed", { cause, message: "The file could not be written." })
  })
  return true
}

/** Deletes one file below the invocation's project root. */
export async function remove(context: ExecutionContext.Context, value: unknown) {
  ExecutionContext.requireCapability(context, "filesystem.delete", "project")
  const file = await resolve(context, value, "delete")

  await rm(file, { force: false }).catch((cause: unknown) => {
    throw new ExtensionError("failed", { cause, message: "The file could not be deleted." })
  })
  return true
}

/** Lists one directory below the invocation's project root. */
export async function list(context: ExecutionContext.Context, value: unknown) {
  ExecutionContext.requireCapability(context, "filesystem.read", "project")
  const directory = await resolve(context, value, "read")

  return readdir(directory, { withFileTypes: true }).then((items) =>
    items.map((item) => ({ name: item.name, directory: item.isDirectory(), link: item.isSymbolicLink() })),
  )
}

/** What the invocation is allowed to know about its own project. */
export function project(context: ExecutionContext.Context) {
  if (!context.project) throw new Capabilities.Denied(context.extension.id, "filesystem.read", "missing_project")

  return { id: context.project.id, root: context.project.root }
}

/**
 * Turns an extension-supplied relative path into a real path below the trusted project root.
 *
 * `..`, absolute paths, drive-qualified paths and UNC paths are refused before touching the disk.
 * Every existing component must be a real directory or file: a symlink or junction is refused even
 * when it points back inside the root, so a path cannot be swapped between validation and use.
 */
async function resolve(context: ExecutionContext.Context, value: unknown, operation: "read" | "write" | "delete") {
  const relative = relativePath(value)
  if (!context.project) throw new Capabilities.Denied(context.extension.id, "filesystem.read", "missing_project")

  const root = await realpath(context.project.root).catch(() => undefined)
  if (!root) throw new ExtensionError("projectNotFound")
  const target = path.resolve(root, relative)

  if (!inside(root, target)) throw new ExtensionError("invalidPath")
  await assertLinkFree(root, target)
  const canonical = await realpath(target).catch(() => undefined)

  // A write may create a file that does not exist yet; its canonical parent must still be inside.
  if (canonical === undefined && operation !== "write") throw new ExtensionError("invalidPath")
  if (canonical !== undefined && !inside(root, canonical)) throw new ExtensionError("invalidPath")

  return canonical ?? target
}

/** Win32 resolves these names to devices in every directory, never to a file below it. */
const devices = /^(?:con|prn|aux|nul|com[0-9]|lpt[0-9])(?:\..*)?$/i

function relativePath(value: unknown): Relative {
  if (typeof value !== "string") throw new ExtensionError("invalidPath")
  if (value.length === 0 || value.length > 4_096 || value.includes("\0")) throw new ExtensionError("invalidPath")
  if (path.isAbsolute(value) || /^[a-zA-Z]:/.test(value) || value.startsWith("\\\\")) throw new ExtensionError("invalidPath")

  const parts = value.split(/[\\/]+/).filter((part) => part.length > 0 && part !== ".")

  // A colon names an alternate data stream, a device name reaches hardware outside the project, and
  // a trailing dot or space is stripped by Win32, so the name checked would not be the name opened.
  if (parts.some((part) => part === ".." || part.includes(":") || /[. ]$/.test(part) || devices.test(part)))
    throw new ExtensionError("invalidPath")

  return parts.join(path.sep)
}

function inside(root: string, target: string) {
  const relative = path.relative(root, target)

  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

/** Refuses a reparse point in any existing component from the root to the target. */
async function assertLinkFree(root: string, target: string) {
  const parts = path.relative(root, target).split(path.sep).filter(Boolean)
  let current = root

  for (const part of parts) {
    current = path.join(current, part)
    const stats = await lstat(current).catch(() => undefined)

    if (stats === undefined) return
    if (stats.isSymbolicLink()) throw new ExtensionError("invalidPath")
  }
}
