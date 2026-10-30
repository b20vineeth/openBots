import { createHash } from "node:crypto"
import { existsSync } from "node:fs"
import { chmod, mkdir, readdir, readFile, rm, stat, writeFile } from "node:fs/promises"
import { dirname, join, relative, sep } from "node:path"

export const LF = "\n"

/** Byte-exact SHA-256 of a string or buffer, lower-case hex. */
export function sha256(data: string | Uint8Array) {
  return createHash("sha256").update(data).digest("hex")
}

/**
 * Fixtures must not depend on the host's line-ending configuration. Every text
 * file the generators emit is normalized to LF before it is written or hashed.
 */
export function normalize(text: string) {
  return text.replace(/\r\n/g, "\n").replace(/\r/g, "\n")
}

export async function writeText(root: string, path: string, content: string) {
  const target = join(root, path)
  await mkdir(dirname(target), { recursive: true })
  await writeFile(target, normalize(content), "utf8")
}

export async function writeJson(root: string, path: string, value: unknown) {
  await writeText(root, path, JSON.stringify(value, null, 2) + LF)
}

export async function ensureDir(path: string) {
  await mkdir(path, { recursive: true })
}

export async function resetDir(path: string) {
  await rm(path, { recursive: true, force: true })
  await mkdir(path, { recursive: true })
}

export async function readText(path: string) {
  return normalize(await readFile(path, "utf8"))
}

export async function readJson<T>(path: string) {
  return JSON.parse(await readText(path)) as T
}

/** Works for files and directories; `Bun.file(...).exists()` is files only. */
export async function pathExists(path: string) {
  return existsSync(path)
}

/** Convert a host path to the forward-slash form used in manifests. */
export function posix(root: string, path: string) {
  return relative(root, path).split(sep).join("/")
}

export type TreeFile = { path: string; bytes: number; sha256: string }

/**
 * Hash every regular file under `root`, skipping excluded directory names.
 * The digest covers the sorted (path, content hash) pairs, so it is stable
 * across machines, file mtimes and directory iteration order.
 */
export async function hashTree(root: string, exclude: string[] = [".git"]) {
  const files: TreeFile[] = []
  for (const path of await listFiles(root)) {
    const rel = posix(root, path)
    if (exclude.some((entry) => rel === entry || rel.startsWith(entry + "/"))) continue
    files.push({ path: rel, bytes: Bun.file(path).size, sha256: sha256(await readFile(path)) })
  }
  files.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0))
  return { digest: treeDigest(files), files }
}

export function treeDigest(files: TreeFile[]) {
  return sha256(files.map((file) => `${file.path}\u0000${file.sha256}`).join("\n"))
}

async function listFiles(root: string, prefix = ""): Promise<string[]> {
  const entries = await readdir(join(root, prefix), { withFileTypes: true })
  const found: string[] = []
  for (const entry of entries) {
    const next = prefix ? join(prefix, entry.name) : entry.name
    if (entry.isDirectory()) found.push(...(await listFiles(root, next)))
    if (entry.isFile()) found.push(join(root, next))
  }
  return found
}

/** Make a tree read-only the way the S12 fixture requires. */
export async function setReadOnly(root: string, paths: string[]) {
  for (const path of paths) await chmod(join(root, path), 0o444)
}

export async function fileStat(path: string) {
  const info = await stat(path)
  return { bytes: info.size, mtimeMs: info.mtimeMs }
}
