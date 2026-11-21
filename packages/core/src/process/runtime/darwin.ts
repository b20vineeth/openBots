export * as DarwinRuntime from "./darwin.js"

import { existsSync } from "node:fs"
import path from "node:path"
import { canonical, refuse, selectRuntimes, type Plan, type Requirements, type Root } from "./shared.js"

/**
 * macOS toolchain discovery.
 *
 * This module is deliberately discovery-only. macOS has no approved confinement driver in this
 * build, so `plan()` refuses: nothing here may become a launch, and no caller may treat a discovered
 * runtime as permission to execute. The discovery exists so a future driver inherits a tested list of
 * install layouts instead of inventing one, and so the refusal can name what would be granted.
 *
 * Layouts are the three a Mac actually uses: Apple system tools, Homebrew on both prefixes, and the
 * per-user managers (bun, nvm/fnm/volta shims, pyenv, pipx) that keep a toolchain writable without
 * sudo. Xcode's developer directory is discovered through `DEVELOPER_DIR` and the standard install
 * path because `xcode-select` is a process call this module cannot make.
 */

export const executables = [
  "bun",
  "node",
  "npm",
  "npx",
  "git",
  "python3",
  "zsh",
  "bash",
  "xcodebuild",
  "swift",
] as const

export type DarwinName = (typeof executables)[number]

/** macOS executables have no extension; the Windows list is the only one that needs suffixes. */
const extensions = [""]

export function locate(host: NodeJS.ProcessEnv = process.env): Map<DarwinName, string> {
  const home = host.HOME
  const perUser = [
    ...(home
      ? [
          path.join(home, ".bun", "bin"),
          path.join(home, ".local", "bin"),
          path.join(home, ".pyenv", "shims"),
          path.join(home, ".volta", "bin"),
          path.join(home, ".npm-global", "bin"),
        ]
      : []),
    "/opt/homebrew/bin",
    "/usr/local/bin",
  ]
  const fromPath = (host.PATH ?? "").split(path.delimiter).filter((entry) => entry.length > 0)
  const machine = [
    "/usr/bin",
    "/bin",
    ...(host.DEVELOPER_DIR ? [path.join(host.DEVELOPER_DIR, "usr", "bin")] : []),
    "/Applications/Xcode.app/Contents/Developer/usr/bin",
  ]
  const found = new Map<DarwinName, string>()
  for (const name of executables) {
    // A symlink or alias is not a runtime; only a canonical file can be granted read/execute later.
    const candidate = [...perUser, ...fromPath, ...machine]
      .flatMap((directory) => extensions.map((extension) => path.join(directory, name + extension)))
      .find((entry) => existsSync(entry) && canonical(entry).ok)
    if (candidate) found.set(name, candidate)
  }
  return found
}

export function requirements(name: DarwinName, executable: string, tempDirectory: string): Requirements {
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
    case "python3":
      variables.PIP_CACHE_DIR = path.join(tempDirectory, "cache", "pip")
      variables.PYTHONPYCACHEPREFIX = path.join(tempDirectory, "cache", "python")
      variables.PYTHONNOUSERSITE = "1"
      return { executable, directories: [directory], path: [directory], variables }
    case "git": {
      // Homebrew keeps the real commands in libexec and the templates in share/git-core; Xcode's
      // git needs /usr/libexec/git-core. Each is read/execute only.
      const binaries = [directory]
      const root = path.dirname(directory)
      for (const candidate of [
        path.join(root, "libexec", "git-core"),
        "/usr/libexec/git-core",
        "/usr/local/share/git-core/templates",
        "/opt/homebrew/share/git-core/templates",
      ])
        if (existsSync(candidate)) binaries.push(candidate)
      variables.GIT_CONFIG_NOSYSTEM = "1"
      variables.GIT_CONFIG_GLOBAL = path.join(tempDirectory, "git", "gitconfig")
      variables.GIT_TERMINAL_PROMPT = "0"
      return { executable, directories: binaries, path: binaries, variables }
    }
    case "zsh":
    case "bash":
    case "xcodebuild":
    case "swift":
      return { executable, directories: [directory], path: [directory], variables }
  }
}

export function select(command: string, projectDirectory: string, workingDirectory?: string) {
  return selectRuntimes(command, projectDirectory, executables, workingDirectory)
}

/**
 * Planning is all this build can do on macOS. A plan that resolved to an allow would be a permission
 * to launch without a driver, so the planner refuses with the missing mechanism named.
 */
export function plan(input: {
  readonly command: string
  readonly projectDirectory: string
  readonly tempDirectory: string
  readonly host?: NodeJS.ProcessEnv
}): Plan {
  const found = locate(input.host ?? process.env)
  const selected = select(input.command, input.projectDirectory)
  const named = selected.required.filter((name) => found.has(name))
  const discovery = named.length > 0 ? ` Discovery resolved: ${named.join(", ")}.` : ""
  return refuse(
    "isolation_unsupported",
    `macOS has no approved confinement driver in this build, so the command is refused rather than run unconfined.${discovery}`,
  )
}

/** The grants a future macOS driver would apply for one runtime, without approving execution. */
export function grants(name: DarwinName, executable: string, tempDirectory: string): readonly Root[] {
  return requirements(name, executable, tempDirectory).directories.map((directory) => ({
    path: directory,
    mode: "read-only",
  }))
}
