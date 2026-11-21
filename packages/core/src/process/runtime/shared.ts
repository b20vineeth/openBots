export * as RuntimeShared from "./shared.js"

import { existsSync, lstatSync, realpathSync, statSync } from "node:fs"
import path from "node:path"

/**
 * Every runtime name either platform can authorize. A platform module exposes its own narrower list,
 * so a macOS-only tool cannot be selected on Windows just because the name exists in this union.
 */
export type Name =
  | "bun"
  | "node"
  | "npm"
  | "npx"
  | "git"
  | "python"
  | "python3"
  | "mvn"
  | "zsh"
  | "bash"
  | "xcodebuild"
  | "swift"

export type Root = { readonly path: string; readonly mode: "read-only" | "read-write" }

export interface Requirements {
  readonly executable: string
  readonly directories: readonly string[]
  readonly path: readonly string[]
  readonly variables: Readonly<Record<string, string>>
}

export type Plan =
  | {
      readonly effect: "allow"
      readonly grants: readonly Root[]
      readonly pathDirectories: readonly string[]
      readonly environment: Readonly<Record<string, string>>
      readonly runtimes: readonly string[]
    }
  | { readonly effect: "refuse"; readonly reason: string; readonly message: string }

export type Canonical = { readonly ok: true; readonly path: string } | { readonly ok: false; readonly reason: string }

export function refuse(reason: string, message: string): Plan {
  return { effect: "refuse", reason, message }
}

export function inside(target: string, root: string) {
  const normalize = (value: string) => path.resolve(value).replace(/[\\/]+$/, "").toLowerCase()
  const value = normalize(target)
  const boundary = normalize(root)
  return value === boundary || value.startsWith(boundary + path.sep)
}

/**
 * The canonical path of an executable, or the reason it cannot be trusted. `realpath` resolves a
 * junction or symlink; rejecting a reparse point anywhere on the way stops a granted directory from
 * being redirected after the grant was computed.
 */
export function canonical(executable: string): Canonical {
  if (!existsSync(executable)) return { ok: false, reason: "missing" }
  // Walk the path as given: realpath resolves a junction away, so inspecting the resolved path would
  // never see the link a granted directory was redirected through.
  const absolute = path.resolve(executable)
  const root = path.parse(absolute).root
  const segments = absolute
    .slice(root.length)
    .split(path.sep)
    .filter((segment) => segment.length > 0)
  let current = root
  for (const segment of segments) {
    current = path.join(current, segment)
    if (lstatSync(current).isSymbolicLink()) return { ok: false, reason: "reparse_point" }
    // A junction is a reparse point that some Node versions do not report as a symbolic link, so the
    // resolved form of every prefix is compared with the prefix itself.
    if (realpathSync.native(current).toLowerCase() !== current.toLowerCase())
      return { ok: false, reason: "reparse_point" }
  }
  const resolved = realpathSync.native(absolute)
  if (!statSync(resolved).isFile()) return { ok: false, reason: "not_a_file" }
  return { ok: true, path: resolved }
}

/**
 * Runtime names a command invokes itself, separately from the ones a project implies. Named runtimes
 * are required: if one is missing, untrusted or installed where it cannot be granted, the command is
 * refused with the reason rather than run without it. An implied runtime (`node_modules` suggests
 * node) only contributes grants when it is usable, because the command may never need it.
 */
/**
 * The executable a command segment invokes: its first word, after PowerShell's call operator and any
 * quoting. A command may spell the runtime as a bare name (`bun test`), as an absolute path the
 * generator resolved (`& 'C:\...\bun.EXE' run build`) or with a quoted path that contains spaces, so
 * the token is read as a whole instead of being split at the first space.
 */
function invoked(part: string) {
  const segment = part.trim().replace(/^&\s*/, "")
  const quoted = /^"([^"]*)"|^'([^']*)'/.exec(segment)
  return (quoted ? (quoted[1] ?? quoted[2] ?? "") : (segment.split(/\s+/)[0] ?? "")).toLowerCase()
}

export function selectRuntimes<N extends string>(
  command: string,
  projectDirectory: string,
  executables: readonly N[],
  workingDirectory?: string,
): { readonly required: N[]; readonly implied: N[] } {
  const named = new Set<N>()
  // `;`, `|`, `&` and newline are all command separators a shell may use, so `a & git init` names
  // git as surely as `a && git init` does.
  for (const part of command.split(/&&|\|\||[;|&\n]/)) {
    const token = invoked(part)
    if (!token) continue
    const base = path.basename(token).replace(/\.(exe|cmd|bat)$/, "")
    const match = executables.find((name) => name === base)
    if (match) named.add(match)
  }
  const implied = new Set<N>()
  // Manifests are read where the command runs as well as at the project root: verifying `frontend/`
  // of a repository whose root has no manifest must still grant the toolchain its own files name.
  const directories = [projectDirectory, ...(workingDirectory ? [workingDirectory] : [])]
  const near = (file: string) => directories.some((directory) => existsSync(path.join(directory, file)))
  // A project's own files say what its commands will reach for even when the command text does not
  // name the runtime (`npm test` runs node, `git commit` needs the git exec path).
  if (near("bun.lock") || near("bun.lockb") || near("package.json"))
    implied.add(executables.find((name) => name === "bun")!)
  if (near("package-lock.json")) implied.add(executables.find((name) => name === "node")!)
  if (near("node_modules")) implied.add(executables.find((name) => name === "node")!)
  if (near(".git")) implied.add(executables.find((name) => name === "git")!)
  return {
    required: executables.filter((name) => named.has(name)),
    implied: executables.filter((name) => implied.has(name) && !named.has(name)),
  }
}
