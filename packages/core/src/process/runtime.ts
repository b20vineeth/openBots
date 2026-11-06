export * as Runtime from "./runtime.js"

import { existsSync, lstatSync, realpathSync, statSync } from "node:fs"
import path from "node:path"

/**
 * Which host toolchains a sandboxed command may use, and what each one needs from the host.
 *
 * The AppContainer grants read/execute on a directory, and Windows has no separate "this file may
 * run" switch, so the executable policy *is* the set of directories granted read/execute plus the
 * PATH the launcher builds from them. A binary in a directory that was not granted cannot be read,
 * let alone executed, so an unknown runtime is denied by the operating system rather than by a
 * string check. Directories are resolved through `realpath` and every component is checked for a
 * reparse point, so a junction cannot point a granted directory at something else.
 */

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

const executables = ["bun", "node", "npm", "npx", "git"] as const
type Name = (typeof executables)[number]

const extensions = [".exe", ".cmd", ".bat"]

/**
 * Finds an executable the way the shell would, in PATH order, then in the few layouts a Windows
 * install uses. Nothing is assumed to be in a fixed directory: a runtime that is not found is simply
 * absent from the plan, and a command that needs it then fails with the OS denial instead of being
 * given a grant it never proved it needed.
 */
export function locate(host: NodeJS.ProcessEnv = process.env): Map<Name, string> {
  const found = new Map<Name, string>()
  const directories = (host.PATH ?? "").split(path.delimiter).filter((entry) => entry.length > 0)
  const home = host.USERPROFILE ?? host.HOME
  const hints = [
    ...(home ? [path.join(home, ".bun", "bin"), path.join(home, "AppData", "Roaming", "npm")] : []),
    ...(host.ProgramFiles ? [path.join(host.ProgramFiles, "nodejs")] : []),
    ...(host.LOCALAPPDATA ? [path.join(host.LOCALAPPDATA, "Programs", "Git", "cmd")] : []),
    "C:\\Program Files\\Git\\cmd",
  ]
  for (const name of executables) {
    const candidate = [...directories, ...hints]
      .flatMap((directory) => extensions.map((extension) => path.join(directory, name + extension)))
      .find((entry) => existsSync(entry))
    if (candidate) found.set(name, candidate)
  }
  return found
}

/**
 * The canonical path of an executable, or the reason it cannot be trusted. `realpath` resolves a
 * junction or symlink; rejecting a reparse point anywhere on the way stops a granted directory from
 * being redirected after the grant was computed.
 */
export function canonical(executable: string): { readonly ok: true; readonly path: string } | { readonly ok: false; readonly reason: string } {
  if (!existsSync(executable)) return { ok: false, reason: "missing" }
  // Walk the path as given: realpath resolves a junction away, so inspecting the resolved path would
  // never see the link a granted directory was redirected through.
  const absolute = path.resolve(executable)
  const root = path.parse(absolute).root
  const segments = absolute.slice(root.length).split(path.sep).filter((segment) => segment.length > 0)
  let current = root
  for (const segment of segments) {
    current = path.join(current, segment)
    if (lstatSync(current).isSymbolicLink()) return { ok: false, reason: "reparse_point" }
    // A junction is a reparse point that some Node versions do not report as a symbolic link, so the
    // resolved form of every prefix is compared with the prefix itself.
    if (realpathSync.native(current).toLowerCase() !== current.toLowerCase()) return { ok: false, reason: "reparse_point" }
  }
  const resolved = realpathSync.native(absolute)
  if (!statSync(resolved).isFile()) return { ok: false, reason: "not_a_file" }
  return { ok: true, path: resolved }
}

export function requirements(name: Name, executable: string, tempDirectory: string): Requirements {
  const directory = path.dirname(executable)
  const variables: Record<string, string> = {}
  switch (name) {
    case "bun":
      variables.BUN_INSTALL_CACHE_DIR = path.join(tempDirectory, "cache", "bun")
      return { executable, directories: [directory], path: [directory], variables }
    case "node":
    case "npm":
    case "npx":
      variables.npm_config_cache = path.join(tempDirectory, "cache", "npm")
      variables.npm_config_update_notifier = "false"
      variables.npm_config_fund = "false"
      return { executable, directories: [directory], path: [directory], variables }
    case "git": {
      // Git for Windows installs a bin directory plus a libexec directory that holds the real
      // commands, and hooks run through its bundled shell. All of it is read/execute.
      const binaries = [directory]
      const root = path.dirname(directory)
      for (const candidate of [
        path.join(root, "libexec", "git-core"),
        path.join(root, "usr", "bin"),
        path.join(root, "etc"),
        path.join(root, "lib"),
      ])
        if (existsSync(candidate)) binaries.push(candidate)
      variables.GIT_CONFIG_NOSYSTEM = "1"
      variables.GIT_CONFIG_GLOBAL = path.join(tempDirectory, "git", "gitconfig")
      variables.GIT_TERMINAL_PROMPT = "0"
      return { executable, directories: binaries, path: binaries, variables }
    }
  }
}

/** Runtime names a command invokes directly, plus the ones the project itself declares. */
export function select(command: string, projectDirectory: string, host: NodeJS.ProcessEnv = process.env): Name[] {
  const names = new Set<Name>()
  for (const part of command.split(/&&|\|\||[;|\n]/)) {
    const token = part.trim().split(/\s+/)[0]?.toLowerCase()
    if (!token) continue
    const base = path.basename(token).replace(/\.(exe|cmd|bat)$/, "")
    const match = executables.find((name) => name === base)
    if (match) names.add(match)
  }
  // A project's own files say what its commands will reach for even when the command text does not
  // name the runtime (`npm test` runs node, `git commit` needs the git exec path).
  if (["bun.lock", "bun.lockb", "package.json"].some((file) => existsSync(path.join(projectDirectory, file))))
    names.add("bun")
  if (existsSync(path.join(projectDirectory, "package-lock.json"))) names.add("node")
  if (existsSync(path.join(projectDirectory, "node_modules"))) names.add("node")
  if (existsSync(path.join(projectDirectory, ".git"))) names.add("git")
  return executables.filter((name) => names.has(name))
}

/**
 * Builds the grants, PATH, and environment for one sandboxed command. A command that names an
 * executable outside the project and outside every approved runtime is refused here, before spawn,
 * so the refusal has a reason instead of an opaque access-denied from the child.
 */
export function plan(input: {
  readonly command: string
  readonly projectDirectory: string
  readonly tempDirectory: string
  readonly host?: NodeJS.ProcessEnv
}): Plan {
  const host = input.host ?? process.env
  const found = locate(host)
  const selected = select(input.command, input.projectDirectory, host)
  const grants = new Map<string, Root>()
  const pathDirectories = new Set<string>()
  const environment: Record<string, string> = {}
  const names: string[] = []

  for (const name of selected) {
    const executable = found.get(name)
    if (!executable) continue
    const resolved = canonical(executable)
    if (!resolved.ok)
      return refuse("runtime_untrusted", `The ${name} installation could not be trusted (${resolved.reason}), so the command is refused rather than run without it.`)
    const requirement = requirements(name, resolved.path, input.tempDirectory)
    for (const directory of requirement.directories) grants.set(directory.toLowerCase(), { path: directory, mode: "read-only" })
    for (const directory of requirement.path) pathDirectories.add(directory)
    Object.assign(environment, requirement.variables)
    names.push(name)
  }

  const outside = externalExecutable(input.command, input.projectDirectory, [...grants.values()].map((grant) => grant.path))
  if (outside) return refuse("runtime_not_allowed", `${path.basename(outside)} is not an approved runtime, so the command is refused.`)

  return {
    effect: "allow",
    grants: [...grants.values()],
    pathDirectories: [...pathDirectories],
    environment,
    runtimes: names,
  }
}

/**
 * Whether an executable may run under the allowlist: inside the project (a project-local tool in
 * `node_modules/.bin`) or inside an approved runtime directory. Exported so a caller can check a
 * resolved path without probing the plan again.
 */
export function allows(executable: string, projectDirectory: string, runtimeDirectories: readonly string[]) {
  const resolved = canonical(executable)
  if (!resolved.ok) return false
  if (inside(resolved.path, projectDirectory)) return true
  return runtimeDirectories.some((directory) => inside(resolved.path, directory))
}

function externalExecutable(command: string, projectDirectory: string, runtimeDirectories: readonly string[]) {
  for (const part of command.split(/&&|\|\||[;|\n]/)) {
    const token = part.trim().split(/\s+/)[0]?.replace(/^["']|["']$/g, "")
    if (!token) continue
    if (!path.isAbsolute(token)) continue
    const resolved = canonical(token)
    if (!resolved.ok) continue
    if (inside(resolved.path, projectDirectory)) continue
    if (runtimeDirectories.some((directory) => inside(resolved.path, directory))) continue
    return resolved.path
  }
  return undefined
}

function inside(target: string, root: string) {
  const normalize = (value: string) => path.resolve(value).replace(/[\\/]+$/, "").toLowerCase()
  const value = normalize(target)
  const boundary = normalize(root)
  return value === boundary || value.startsWith(boundary + path.sep)
}

function refuse(reason: string, message: string): Plan {
  return { effect: "refuse", reason, message }
}
