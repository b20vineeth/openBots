export * as WindowsRuntime from "./windows.js"

import { existsSync, readdirSync, readFileSync } from "node:fs"
import path from "node:path"
import {
  canonical,
  inside,
  refuse,
  selectRuntimes,
  type Plan,
  type Requirements,
  type Root,
} from "./shared.js"

/**
 * Which host toolchains a Windows sandboxed command may use, and what each one needs from the host.
 *
 * The AppContainer grants read/execute on a directory, and Windows has no separate "this file may
 * run" switch, so the executable policy *is* the set of directories granted read/execute plus the
 * PATH the launcher builds from them. A binary in a directory that was not granted cannot be read,
 * let alone executed, so an unknown runtime is denied by the operating system rather than by a
 * string check. Directories are resolved through `realpath` and every component is checked for a
 * reparse point, so a junction cannot point a granted directory at something else.
 *
 * `cmd.exe` and Windows PowerShell are not listed: they live in `System32`, which the launcher grants
 * as its baseline. `pwsh` is not listed either, because PowerShell 7 installs under `Program Files`
 * and a standard user cannot grant that directory; a command naming it fails with the launcher's
 * named grant error rather than being silently omitted.
 */

export const executables = ["bun", "node", "npm", "npx", "git", "python", "python3"] as const

export type WindowsName = (typeof executables)[number]

const extensions = [".exe", ".cmd", ".bat"]

/**
 * Finds an executable the way the shell would, preferring a per-user install over a machine-wide one.
 *
 * The preference is not cosmetic. Granting the AppContainer read/execute means changing a directory's
 * ACL, and a standard user cannot change the ACL of a machine-wide install, so a runtime found there
 * can never be granted no matter how PATH is ordered. A per-user install - the layout nvm, Volta, fnm
 * and OpenBots' own runtime directory use - is owned by the user, so the grant needs no elevation.
 */
export function locate(host: NodeJS.ProcessEnv = process.env): Map<WindowsName, string> {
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
          path.join(local, "Programs", "Python"),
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
  const found = new Map<WindowsName, string>()
  for (const name of executables) {
    // A candidate that cannot be canonicalised is not a runtime: the Microsoft Store creates a
    // `python3.exe` alias as a zero-byte reparse point, and discovery must not surface it as one.
    const directories = isPython(name)
      ? [...pythonCandidates(host).map((entry) => path.dirname(entry)), ...perUser, ...fromPath, ...machine]
      : [...perUser, ...fromPath, ...machine]
    const candidate = directories
      .flatMap((directory) => extensions.map((extension) => path.join(directory, name + extension)))
      .find((entry) => existsSync(entry) && canonical(entry).ok)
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
  if (machine.some((root) => inside(executable, root))) return false
  // A toolchain installed directly under a volume root (`C:Python314`) was placed there by a
  // machine-wide installer, so its directory belongs to an administrator even though it is not under
  // Program Files. The AppContainer grant rewrites that directory's DACL, which a standard user
  // cannot do, and the launcher skips a grant it may not write - leaving a child that starts and then
  // cannot load its own libraries. Refusing here names the cause instead of failing at run time.
  const directory = path.dirname(executable)
  const relative = path.relative(path.parse(directory).root, directory)
  return relative.length === 0 || relative.includes(path.sep)
}

/**
 * Python installations this user can grant to the AppContainer, newest first.
 *
 * Python is versioned in a way the other runtimes are not: a project pins a minor version, several
 * may be installed side by side, and only a per-user installation can be granted. Discovery reads
 * them instead of assuming one directory, and a directory without \`python.exe\` is not an install.
 * The version is parsed from the directory name (\`python3.13\`, \`Python313\`), so the newest
 * grantable installation wins rather than whichever PATH happened to list first.
 */
export function pythonCandidates(host: NodeJS.ProcessEnv = process.env): string[] {
  const local = host.LOCALAPPDATA
  if (!local) return []
  return [path.join(local, "openbots", "runtimes"), path.join(local, "Programs", "Python")]
    .flatMap((root) =>
      existsSync(root)
        ? readdirSync(root, { withFileTypes: true })
            .filter((entry) => entry.isDirectory() && /^python/i.test(entry.name))
            .map((entry) => path.join(root, entry.name))
        : [],
    )
    .filter((directory) => existsSync(path.join(directory, "python.exe")))
    .sort((left, right) => version(right) - version(left))
    .map((directory) => path.join(directory, "python.exe"))
}

/** A project virtual environment, and the interpreter whose libraries it borrows. */
export interface PythonVenv {
  readonly directory: string
  readonly executable: string
  /** The base installation recorded in \`pyvenv.cfg\`; its DLLs and standard library are borrowed. */
  readonly home: string | undefined
}

/**
 * Finds a project virtual environment. A venv's \`python.exe\` is a small launcher that loads the base
 * installation's interpreter DLL and standard library, so the environment alone is not enough to run
 * anything - \`pyvenv.cfg\` names the install the libraries come from, and that directory is what a
 * grant has to include.
 */
export function pythonVenv(projectDirectory: string): PythonVenv | undefined {
  for (const name of [".venv", "venv", "env"]) {
    const directory = path.join(projectDirectory, name)
    const executable = path.join(directory, "Scripts", "python.exe")
    if (!existsSync(executable)) continue
    return { directory, executable, home: venvHome(path.join(directory, "pyvenv.cfg")) }
  }
  return undefined
}

/** The \`home\` value of a \`pyvenv.cfg\`, or undefined when the file does not record one. */
export function venvHome(configuration: string): string | undefined {
  if (!existsSync(configuration)) return undefined
  for (const line of readFileSync(configuration, "utf8").split(/\r?\n/)) {
    const match = /^\s*home\s*=\s*(.+?)\s*$/.exec(line)
    if (match?.[1]) return match[1]
  }
  return undefined
}

function version(directory: string) {
  const match = /(\d+)(?:\.(\d+))?/.exec(path.basename(directory))
  if (!match?.[1]) return 0
  return Number(match[1]) * 1000 + Number(match[2] ?? 0)
}

function isPython(name: string): name is "python" | "python3" {
  return name === "python" || name === "python3"
}

/** The per-user runtime directory a user can install into without elevation. */
export function perUserDirectory(name: string, host: NodeJS.ProcessEnv = process.env) {
  return path.join(host.LOCALAPPDATA ?? "%LOCALAPPDATA%", "openbots", "runtimes", name)
}

export function requirements(name: WindowsName, executable: string, tempDirectory: string): Requirements {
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
      // Node resolves an absolute module path by canonicalising it from the volume root, and an
      // AppContainer has no access control entry on that root, so npm dies with EPERM lstat on it
      // before its own code runs. Preserving symlinks keeps resolution inside the tree that was
      // granted instead of canonicalising every ancestor. This changes module resolution only;
      // filesystem and network confinement are unchanged, because the operating system still
      // checks every path the process opens. It is set for npm and npx, never for a bare node.
      if (name !== "node") variables.NODE_OPTIONS = "--preserve-symlinks-main --preserve-symlinks"
      return { executable, directories: [directory], path: [directory], variables }
    case "python":
    case "python3":
      // Both caches are redirected rather than granted, and the per-user site directory is not on the
      // path, so a package installed outside the project cannot be imported by a sandboxed command.
      variables.PIP_CACHE_DIR = path.join(tempDirectory, "cache", "pip")
      variables.PYTHONPYCACHEPREFIX = path.join(tempDirectory, "cache", "python")
      variables.PYTHONNOUSERSITE = "1"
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

export function select(command: string, projectDirectory: string) {
  return selectRuntimes(command, projectDirectory, executables)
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
  const projectVenv =
    selected.required.some((name) => isPython(name)) ? pythonVenv(input.projectDirectory) : undefined
  const grants = new Map<string, Root>()
  const pathDirectories = new Set<string>()
  const environment: Record<string, string> = {}
  const names: string[] = []

  for (const name of selected.required) {
    // A project that ships its own environment runs that interpreter: it is the version the project
    // chose, and its base installation supplies the DLLs and standard library it borrows.
    if (projectVenv && isPython(name)) {
      const refusal = planVenv(projectVenv, host, input.tempDirectory, grants, pathDirectories, environment)
      if (refusal) return { effect: "refuse", ...refusal }
      names.push(name)
      continue
    }
    const candidates = isPython(name)
      ? pythonCandidates(host)
      : [found.get(name)].filter((entry): entry is string => entry !== undefined)
    const trusted = candidates
      .map((candidate) => canonical(candidate))
      .flatMap((entry) => (entry.ok ? [entry.path] : []))
    const first = trusted[0]
    if (!first)
      return refuse("runtime_missing", `${name} was not found, so the command is refused rather than run without it.`)
    // Newest first: an installation this user cannot grant is skipped rather than used and failing.
    const chosen = trusted.find((candidate) => grantable(candidate, host))
    if (!chosen)
      return refuse(
        "runtime_install_protected",
        `${name} is installed machine-wide in ${path.dirname(first)}, where a standard user cannot grant the sandbox access. Install ${name} for the current user - OpenBots looks in ${perUserDirectory(name, host)} - and it will be used automatically.`,
      )
    add(name, chosen, input.tempDirectory, grants, pathDirectories, environment, names)
  }

  // Implied runtimes contribute only what they can: unusable ones are skipped, so a project that
  // merely contains `node_modules` does not refuse a command that never needs node.
  for (const name of selected.implied) {
    if (projectVenv && isPython(name)) continue
    const executable = found.get(name)
    if (!executable) continue
    const resolved = canonical(executable)
    if (!resolved.ok || !grantable(resolved.path, host)) continue
    add(name, resolved.path, input.tempDirectory, grants, pathDirectories, environment, names)
  }

  const outside = externalExecutable(
    input.command,
    input.projectDirectory,
    [...grants.values()].map((grant) => grant.path),
  )
  if (outside)
    return refuse("runtime_not_allowed", `${path.basename(outside)} is not an approved runtime, so the command is refused.`)

  return {
    effect: "allow",
    grants: [...grants.values()],
    pathDirectories: [...pathDirectories],
    environment,
    runtimes: names,
  }
}

/**
 * Plans the grants a project virtual environment needs, or names why it cannot run. The environment's
 * own directory is inside the project and already granted, so the only additional root is the base
 * installation: its interpreter DLL, its standard library, and the \`DLLs\` directory Python loads
 * extension modules from. A base installation the user cannot grant makes the venv unusable, and that
 * is refused by name rather than failing later inside the child.
 */
function planVenv(
  venv: PythonVenv,
  host: NodeJS.ProcessEnv,
  tempDirectory: string,
  grants: Map<string, Root>,
  pathDirectories: Set<string>,
  environment: Record<string, string>,
): { readonly reason: string; readonly message: string } | undefined {
  const resolved = canonical(venv.executable)
  if (!resolved.ok)
    return {
      reason: "runtime_untrusted",
      message: `The project virtual environment interpreter could not be trusted (${resolved.reason}), so the command is refused.`,
    }
  if (!venv.home)
    return {
      reason: "venv_invalid",
      message:
        "The project virtual environment does not record the interpreter it was created from, so its base libraries cannot be granted and the command is refused.",
    }
  if (!existsSync(path.join(venv.home, "python.exe")))
    return {
      reason: "venv_invalid",
      message: `The interpreter recorded by the project virtual environment no longer exists (${venv.home}), so the command is refused.`,
    }
  if (!grantable(path.join(venv.home, "python.exe"), host))
    return {
      reason: "venv_base_protected",
      message: `The project virtual environment was created from ${venv.home}, which a standard user cannot grant the sandbox. Recreate it with a Python installed under ${perUserDirectory("python", host)}.`,
    }
  grants.set(venv.home.toLowerCase(), { path: venv.home, mode: "read-only" })
  pathDirectories.add(path.join(venv.directory, "Scripts"))
  environment.VIRTUAL_ENV = venv.directory
  environment.PIP_CACHE_DIR = path.join(tempDirectory, "cache", "pip")
  environment.PYTHONPYCACHEPREFIX = path.join(tempDirectory, "cache", "python")
  environment.PYTHONNOUSERSITE = "1"
  return undefined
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

function add(
  name: WindowsName,
  executable: string,
  tempDirectory: string,
  grants: Map<string, Root>,
  pathDirectories: Set<string>,
  environment: Record<string, string>,
  names: string[],
) {
  const requirement = requirements(name, executable, tempDirectory)
  for (const directory of requirement.directories)
    grants.set(directory.toLowerCase(), { path: directory, mode: "read-only" })
  for (const directory of requirement.path) pathDirectories.add(directory)
  Object.assign(environment, requirement.variables)
  names.push(name)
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
