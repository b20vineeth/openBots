export * as WindowsRuntime from "./windows.js"

import { existsSync, readdirSync, readFileSync, statSync } from "node:fs"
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

export const executables = ["bun", "node", "npm", "npx", "git", "python", "python3", "mvn"] as const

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
    // A Maven installation named by the environment wins over PATH order, which is how a project
    // selects the version it was built against.
    ...(host.MAVEN_HOME ? [path.join(host.MAVEN_HOME, "bin")] : []),
    ...(host.M2_HOME ? [path.join(host.M2_HOME, "bin")] : []),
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
      // A directory named `python.exe` is not an interpreter; a Store alias that is a reparse
      // point does not canonicalize, which is also a refusal.
      .find((entry) => isFile(entry) && canonical(entry).ok)
    if (candidate) found.set(name, candidate)
  }
  return found
}

/**
 * Whether an installation can be granted to the AppContainer at all. Program Files and the Windows
 * directory belong to the machine, and a standard user cannot change their ACLs, so a runtime
 * installed there is reported instead of failing part-way through a launch.
 */
function isFile(entry: string) {
  try {
    return statSync(entry).isFile()
  } catch {
    return false
  }
}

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

/**
 * Whether a command starts Node's test runner.
 *
 * The command may name its executable by full path and in quotes (`"C:\\Program Files\\nodejs\\node.exe"`),
 * so it is matched by word and base name rather than by a pattern over the raw text.
 */
function runsNodeTests(command: string) {
  const words = command.split(/\s+/).map((word) => word.replace(/^["']+|["']+$/g, ""))
  return words.some((word, index) => {
    const name = word.split(/[\\/]/).pop()?.toLowerCase() ?? ""
    const rest = words.slice(index + 1)
    if (nodeRunners.includes(name)) return rest.some((argument) => argument === "--test" || argument.startsWith("--test="))
    if (!npmRunners.includes(name)) return false
    // `npm test`, `npm run test`, and their scoped variants (`test:unit`) all start the script.
    return rest.slice(0, 2).some((argument) => argument === "test" || argument.startsWith("test:"))
  })
}

function npmCaches(variables: Record<string, string>, tempDirectory: string) {
  variables.npm_config_cache = path.join(tempDirectory, "cache", "npm")
  variables.npm_config_update_notifier = "false"
  variables.npm_config_fund = "false"
}

export function requirements(name: WindowsName, executable: string, tempDirectory: string): Requirements {
  const directory = path.dirname(executable)
  const variables: Record<string, string> = {}
  switch (name) {
    case "bun":
      variables.BUN_INSTALL_CACHE_DIR = path.join(tempDirectory, "cache", "bun")
      return { executable, directories: [directory], path: [directory], variables }
    case "node":
      npmCaches(variables, tempDirectory)
      // A script run through `node` keeps the resolution its own project expects; the npm launcher
      // sets what its Node child needs, so this executable is not given a resolution override.
      return { executable, directories: [directory], path: [directory], variables }
    case "npm":
    case "npx":
      npmCaches(variables, tempDirectory)
      // Two independent confinement constraints, both measured against the packaged launcher:
      //
      // 1. Node canonicalises a module path from the volume root, and an AppContainer has no access
      //    control entry on that root, so any Node entry point dies with `EPERM lstat 'C:\'` before
      //    its own code runs. Preserving symlinks keeps resolution inside the granted tree, and the
      //    npm launcher's Node child inherits the option from here.
      // 2. `node --test` isolates each test file in a child process, and that child never completes
      //    inside the container (`spawnSync` of a Node child deadlocks; asynchronous spawn works).
      //    Running the runner in-process lets a project's own `node --test` finish unchanged.
      //
      // Neither changes confinement: the operating system still checks every path the process opens,
      // and the network stays denied. The test-runner workaround is not part of this requirement: it
      // applies only to a command that starts Node's test runner and is added by `plan`, because
      // every other Node process would inherit a flag that has nothing to do with it.
      variables.NODE_OPTIONS = NODE_SYMLINK_OPTIONS
      return { executable, directories: [directory], path: [directory], variables }
    case "python":
    case "python3":
      // Both caches are redirected rather than granted, and the per-user site directory is not on the
      // path, so a package installed outside the project cannot be imported by a sandboxed command.
      variables.PIP_CACHE_DIR = path.join(tempDirectory, "cache", "pip")
      variables.PYTHONPYCACHEPREFIX = path.join(tempDirectory, "cache", "python")
      variables.PYTHONNOUSERSITE = "1"
      return { executable, directories: [directory], path: [directory], variables }
    case "mvn": {
      // Maven's launcher reads its own boot and lib directories, its logging configuration and its
      // bundled JVM arguments, so the whole installation is a read-only grant. The JVM it runs on is
      // resolved and granted separately, because a machine-wide JDK cannot be granted at all.
      const install = path.dirname(directory)
      const directories = [directory, install]
      for (const candidate of [path.join(install, "boot"), path.join(install, "conf"), path.join(install, "lib")])
        if (existsSync(candidate)) directories.push(candidate)
      return { executable, directories, path: [directory], variables: {} }
    }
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

export function select(command: string, projectDirectory: string, workingDirectory?: string) {
  return selectRuntimes(command, projectDirectory, executables, workingDirectory)
}

/**
 * The JDK a Maven build runs on: the one JAVA_HOME names, otherwise the one on PATH.
 *
 * Maven does not embed a JVM - its launcher executes `java` from JAVA_HOME, or from PATH when that is
 * unset - so the JDK is as much a runtime requirement as the launcher itself.
 */
export function javaHome(host: NodeJS.ProcessEnv = process.env): string | undefined {
  const configured = host.JAVA_HOME
  if (configured && existsSync(path.join(configured, "bin", "java.exe"))) return configured
  const directory = (host.PATH ?? "")
    .split(path.delimiter)
    .filter((entry) => entry.length > 0)
    .find((entry) => existsSync(path.join(entry, "java.exe")))
  return directory === undefined ? undefined : path.dirname(directory)
}

/**
 * Builds the grants, PATH, and environment for one sandboxed command. A command that names an
 * executable outside the project and outside every approved runtime is refused here, before spawn,
 * so the refusal has a reason instead of an opaque access-denied from the child.
 */
/** The module-resolution workaround for the container's lack of access to the volume root. */
const NODE_SYMLINK_OPTIONS = "--preserve-symlinks-main --preserve-symlinks"
const NODE_TEST_ISOLATION = "--test-isolation=none"
const nodeRunners = ["node", "node.exe"]
const npmRunners = ["npm", "npm.cmd", "npx", "npx.cmd"]

/**
 * Options that load code into the process. A confined run approved the command and its files, not a
 * module named in the environment, so the option is dropped rather than letting the command fail on a
 * path the container cannot read.
 */
const NODE_CODE_LOADING = /^(?:-r|--require|--import|--loader|--experimental-loader|--env-file)(?:=|$)/

/**
 * The Node options one command runs with.
 *
 * The user's own options are preserved, so a project's heap or source-map settings still apply. The
 * exception is an option that loads code, which the confinement never approved. The test-runner
 * workaround is scoped to a command that actually starts Node's runner: it changes how test files are
 * isolated, so it must not ride along on every Node process a build happens to start.
 */
export function nodeOptions(input: { readonly host?: string; readonly required?: string; readonly command: string }) {
  const host = (input.host ?? "").split(/\s+/).filter((token) => token.length > 0)
  const tokens: string[] = []
  for (let index = 0; index < host.length; index++) {
    const token = host[index]
    if (token === undefined) continue
    if (!NODE_CODE_LOADING.test(token)) {
      tokens.push(token)
      continue
    }
    // A loader option names the module it loads as the next word unless it used `--flag=value`.
    if (!token.includes("=")) index++
  }
  const add = (value: string | undefined) => {
    for (const token of (value ?? "").split(/\s+/))
      if (token.length > 0 && !tokens.includes(token)) tokens.push(token)
  }
  add(input.required)
  if (runsNodeTests(input.command)) add(`${NODE_SYMLINK_OPTIONS} ${NODE_TEST_ISOLATION}`)
  return tokens.length === 0 ? undefined : tokens.join(" ")
}

export function plan(input: {
  readonly command: string
  readonly projectDirectory: string
  /** Where the command runs; manifests there count as well as the project root's. */
  readonly workingDirectory?: string
  readonly tempDirectory: string
  readonly host?: NodeJS.ProcessEnv
}): Plan {
  const host = input.host ?? process.env
  const found = locate(host)
  const selected = select(input.command, input.projectDirectory, input.workingDirectory)
  const projectVenv =
    selected.required.some((name) => isPython(name))
      ? (pythonVenv(input.projectDirectory) ??
        (input.workingDirectory === undefined ? undefined : pythonVenv(input.workingDirectory)))
      : undefined
  const grants = new Map<string, Root>()
  const pathDirectories = new Set<string>()
  const environment: Record<string, string> = {}
  const names: string[] = []

  // A program the command names by absolute path must be one the allowlist knows, even when the
  // runtime lookup cannot find it: reporting "not found" for a binary that exists but is not approved
  // hides an authorization decision behind a discovery detail. The approved set here is the runtimes
  // this host located plus the project itself, so no grant is implied by naming a path.
  const unapproved = externalExecutable(input.command, input.projectDirectory, [
    ...found.values(),
    ...pythonCandidates(host),
  ])
  if (unapproved)
    return refuse(
      "runtime_not_allowed",
      `${path.basename(unapproved)} is not an approved runtime, so the command is refused.`,
    )

  for (const name of selected.required) {
    // A project that ships its own environment runs that interpreter: it is the version the project
    // chose, and its base installation supplies the DLLs and standard library it borrows.
    if (projectVenv && isPython(name)) {
      const refusal = planVenv(projectVenv, host, input.tempDirectory, grants, pathDirectories, environment)
      if (refusal) return { effect: "refuse", ...refusal }
      names.push(name)
      continue
    }
    // Python is versioned, so its own installations are ordered newest first; the interpreter
    // `locate` discovered is the same choice PATH and the per-user runtime directory produce, and
    // dropping it here made a PATH-installed interpreter read as "not found" after being found.
    const candidates = isPython(name)
      ? [...new Map(
          [...pythonCandidates(host), ...(found.get(name) === undefined ? [] : [found.get(name)!])].map(
            (candidate) => [candidate.toLowerCase(), candidate] as const,
          ),
        ).values()]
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

  // A user's Node options are kept unless they can load code the containment never approved. The
  // workaround for the test runner is added only to a command that runs it.
  const options = nodeOptions({ host: host.NODE_OPTIONS, required: environment.NODE_OPTIONS, command: input.command })
  if (options === undefined) delete environment.NODE_OPTIONS
  if (options !== undefined) environment.NODE_OPTIONS = options

  if (names.includes("mvn")) {
    const home = javaHome(host)
    if (!home)
      return refuse(
        "runtime_missing",
        "Maven needs a JDK, and neither JAVA_HOME nor PATH names one, so the command is refused rather than run without it.",
      )
    const jdk = canonical(path.join(home, "bin", "java.exe"))
    if (!jdk.ok || !grantable(jdk.path, host))
      return refuse(
        "runtime_install_protected",
        `Maven runs on the JDK in ${home}, where a standard user cannot grant the sandbox access. Install a JDK for the current user - for example under ${perUserDirectory("java", host)} - point JAVA_HOME at it, and it will be used automatically.`,
      )
    grants.set(home.toLowerCase(), { path: home, mode: "read-only" })
    environment.JAVA_HOME = home
    // An already populated local repository is the only way a confined build resolves dependencies:
    // it is granted read-only, so a build can use it but cannot extend it.
    const repository = host.USERPROFILE ? path.join(host.USERPROFILE, ".m2", "repository") : undefined
    if (repository !== undefined && existsSync(repository))
      grants.set(repository.toLowerCase(), { path: repository, mode: "read-only" })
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
    // A program the planner resolved is quoted when its path contains spaces (`& 'C:\Program
    // Files\nodejs\npm.CMD'`), so the token is read whole; splitting at the first space would see
    // `'C:\Program` and let an ungranted executable through the allowlist.
    const segment = part.trim().replace(/^&\s*/, "")
    const quoted = /^"([^"]*)"|^'([^']*)'/.exec(segment)
    const token = quoted ? (quoted[1] ?? quoted[2] ?? "") : (segment.split(/\s+/)[0]?.replace(/^["']|["']$/g, "") ?? "")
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
