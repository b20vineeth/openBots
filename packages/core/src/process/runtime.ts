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

export const executables = ["bun", "node", "npm", "npx", "git"] as const
export type Name = (typeof executables)[number]

const extensions = [".exe", ".cmd", ".bat"]

/**
 * Finds an executable the way the shell would, preferring a per-user install over a machine-wide one.
 *
 * The preference is not cosmetic. Granting the AppContainer read/execute means changing a directory's
 * ACL, and a standard user cannot change the ACL of a machine-wide install, so a runtime found there
 * can never be granted no matter how PATH is ordered. A per-user install - the layout nvm, Volta, fnm
 * and OpenBots' own runtime directory use - is owned by the user, so the grant needs no elevation.
 */
export function locate(host: NodeJS.ProcessEnv = process.env): Map<Name, string> {
  const home = host.USERPROFILE ?? host.HOME
  const local = host.LOCALAPPDATA
  const perUser = [
    ...(local
      ? [
          path.join(local, "openbots", "runtimes", "node"),
          path.join(local, "openbots", "runtimes", "git"),
          path.join(local, "nvm"),
          path.join(local, "Programs", "nodejs"),
          path.join(local, "Programs", "Git", "cmd"),
          path.join(local, "Volta", "bin"),
          path.join(local, "fnm"),
        ]
      : []),
    ...(host.APPDATA ? [path.join(host.APPDATA, "nvm", "current"), path.join(host.APPDATA, "npm")] : []),
    ...(home ? [path.join(home, ".volta", "bin"), path.join(home, ".bun", "bin")] : []),
  ]
  const fromPath = (host.PATH ?? "").split(path.delimiter).filter((entry) => entry.length > 0)
  const machine = [
    ...(host.ProgramFiles ? [path.join(host.ProgramFiles, "nodejs")] : []),
    ...(host.LOCALAPPDATA ? [path.join(host.LOCALAPPDATA, "Programs", "Git", "cmd")] : []),
    "C:\\Program Files\\nodejs",
  ]
  const found = new Map<Name, string>()
  for (const name of executables) {
    const candidate = [...perUser, ...fromPath, ...machine]
      .flatMap((directory) => extensions.map((extension) => path.join(directory, name + extension)))
      .find((entry) => existsSync(entry))
    if (candidate) found.set(name, candidate)
  }
  return found
}

/**
 * Whether an installation can be granted to the AppContainer at all. Program Files and the Windows
 * directory belong to the machine, and a standard user cannot change their ACLs, so a runtime
 * installed there is reported instead of failing part-way through a launch.
 */
export function grantable(executable: string, host: NodeJS.ProcessEnv = process.env) {
  const machine = [host.ProgramFiles, host.ProgramW6432, host["ProgramFiles(x86)"], host.SystemRoot].filter(
    (root): root is string => typeof root === "string" && root.length > 0,
  )
  return !machine.some((root) => inside(executable, root))
}

/** The per-user runtime directory a user can install into without elevation. */
export function perUserDirectory(name: string, host: NodeJS.ProcessEnv = process.env) {
  return path.join(host.LOCALAPPDATA ?? "%LOCALAPPDATA%", "openbots", "runtimes", name)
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
      // commands, bundled tools its hooks run, and the templates `git init` copies. All of it is
      // read/execute only: a toolchain must not be able to rewrite its own installation.
      const binaries = [directory]
      const root = path.dirname(directory)
      for (const candidate of [
        path.join(root, "libexec", "git-core"),
        path.join(root, "usr", "bin"),
        path.join(root, "etc"),
        path.join(root, "lib"),
        path.join(root, "share", "git-core", "templates"),
      ])
        if (existsSync(candidate)) binaries.push(candidate)
      variables.GIT_CONFIG_NOSYSTEM = "1"
      variables.GIT_CONFIG_GLOBAL = path.join(tempDirectory, "git", "gitconfig")
      variables.GIT_TERMINAL_PROMPT = "0"
      return { executable, directories: binaries, path: binaries, variables }
    }
  }
}

/**
 * Runtime names a command invokes itself, separately from the ones a project implies. Named runtimes
 * are required: if one is missing, untrusted or installed where it cannot be granted, the command is
 * refused with the reason rather than run without it. An implied runtime (`node_modules` suggests
 * node) only contributes grants when it is usable, because the command may never need it.
 */
export function select(command: string, projectDirectory: string): { readonly required: Name[]; readonly implied: Name[] } {
  const named = new Set<Name>()
  // `;`, `|`, `&` and newline are all command separators a shell may use, so `a & git init` names
  // git as surely as `a && git init` does.
  for (const part of command.split(/&&|\|\||[;|&\n]/)) {
    const token = part.trim().split(/\s+/)[0]?.toLowerCase()
    if (!token) continue
    const base = path.basename(token).replace(/\.(exe|cmd|bat)$/, "")
    const match = executables.find((name) => name === base)
    if (match) named.add(match)
  }
  const implied = new Set<Name>()
  // A project's own files say what its commands will reach for even when the command text does not
  // name the runtime (`npm test` runs node, `git commit` needs the git exec path).
  if (["bun.lock", "bun.lockb", "package.json"].some((file) => existsSync(path.join(projectDirectory, file))))
    implied.add("bun")
  if (existsSync(path.join(projectDirectory, "package-lock.json"))) implied.add("node")
  if (existsSync(path.join(projectDirectory, "node_modules"))) implied.add("node")
  if (existsSync(path.join(projectDirectory, ".git"))) implied.add("git")
  return {
    required: executables.filter((name) => named.has(name)),
    implied: executables.filter((name) => implied.has(name) && !named.has(name)),
  }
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
  const selected = select(input.command, input.projectDirectory)
  const grants = new Map<string, Root>()
  const pathDirectories = new Set<string>()
  const environment: Record<string, string> = {}
  const names: string[] = []

  for (const name of selected.required) {
    const executable = found.get(name)
    if (!executable)
      return refuse("runtime_missing", `${name} was not found, so the command is refused rather than run without it.`)
    const resolved = canonical(executable)
    if (!resolved.ok)
      return refuse("runtime_untrusted", `The ${name} installation could not be trusted (${resolved.reason}), so the command is refused rather than run without it.`)
    if (!grantable(resolved.path, host))
      return refuse(
        "runtime_install_protected",
        `${name} is installed machine-wide in ${path.dirname(resolved.path)}, where a standard user cannot grant the sandbox access. Install ${name} for the current user - OpenBots looks in ${perUserDirectory(name, host)} - and it will be used automatically.`,
      )
    add(name, resolved.path, input.tempDirectory, grants, pathDirectories, environment, names)
  }

  // Implied runtimes contribute only what they can: unusable ones are skipped, so a project that
  // merely contains `node_modules` does not refuse a command that never needs node.
  for (const name of selected.implied) {
    const executable = found.get(name)
    if (!executable) continue
    const resolved = canonical(executable)
    if (!resolved.ok || !grantable(resolved.path, host)) continue
    add(name, resolved.path, input.tempDirectory, grants, pathDirectories, environment, names)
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

function add(
  name: Name,
  executable: string,
  tempDirectory: string,
  grants: Map<string, Root>,
  pathDirectories: Set<string>,
  environment: Record<string, string>,
  names: string[],
) {
  const requirement = requirements(name, executable, tempDirectory)
  for (const directory of requirement.directories) grants.set(directory.toLowerCase(), { path: directory, mode: "read-only" })
  for (const directory of requirement.path) pathDirectories.add(directory)
  Object.assign(environment, requirement.variables)
  names.push(name)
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
