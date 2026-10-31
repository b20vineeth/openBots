export * as CliEnvironment from "./cli-environment.js"

/**
 * What an external CLI is allowed to see of the server process.
 *
 * A provider CLI only needs enough of the host environment to start: where `PATH` points, where
 * the user's home and temporary directories are, and the locale. Everything else the server
 * carries — provider API keys, cloud credentials, OpenBots internals, Node/Bun loader hooks — is
 * dropped, so a CLI cannot read a credential that belongs to a different provider just because the
 * server had it in its environment.
 *
 * This is not a sandbox. A child process still runs with the user's own filesystem permissions and
 * can read anything that user can read, so a CLI that is not trusted must not be approved in the
 * first place (see `Cli.executionPolicy`). Constraining the environment and the working directory
 * removes accidental access; it does not contain a program that actively probes the machine.
 */

/** Names every platform needs to start a process and find the executable again. */
const shared = ["PATH"] as const

/** Resolution and shell defaults Windows programs read before they draw anything. */
const windows = [
  "SystemRoot",
  "SystemDrive",
  "windir",
  "ComSpec",
  "PATHEXT",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "ProgramData",
  "ProgramFiles",
  "ProgramFiles(x86)",
  "COMMONPROGRAMFILES",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "OS",
] as const

/**
 * POSIX resolution, locale, and the per-user config directories CLIs keep their own login in.
 * `HOME` is what lets Codex, Claude Code, and Gemini CLI find the session they were signed into;
 * dropping it would break every built-in provider.
 */
const posix = [
  "HOME",
  "SHELL",
  "USER",
  "LOGNAME",
  "TMPDIR",
  "TMP",
  "TEMP",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TERM",
  "XDG_CONFIG_HOME",
  "XDG_CACHE_HOME",
  "XDG_DATA_HOME",
  "XDG_STATE_HOME",
] as const

/**
 * Variables that change how a process is loaded rather than what it is. Even an explicit credential
 * request may not name them: forwarding one would let host configuration inject code into the CLI.
 */
const loaders = /^(LD_|DYLD_|BUN_OPTIONS$|NODE_OPTIONS$|ELECTRON_|NPM_CONFIG_)/u

/** Platform-specific names an adapter may rely on. Kept separate so tests can assert both sets. */
export function allowlist(platform: NodeJS.Platform = process.platform): readonly string[] {
  return platform === "win32" ? [...shared, ...windows] : [...shared, ...posix]
}

/**
 * Builds the child environment. Only allowlisted names and the provider's own declared credentials
 * are copied, and a declared credential is copied only when the host actually has a value for it.
 */
export function environment(input: {
  platform?: NodeJS.Platform
  host?: NodeJS.ProcessEnv
  credentials?: readonly string[]
}): Record<string, string> {
  const platform = input.platform ?? process.platform
  const host = input.host ?? process.env
  const names = new Set(allowlist(platform))
  for (const name of input.credentials ?? []) {
    // A declared credential already looks like a secret; a loader variable disguised as one does not
    // belong in a child regardless of who declared it.
    if (!loaders.test(name)) names.add(name)
  }

  const env: Record<string, string> = {}
  for (const name of names) {
    const value = host[name]
    if (value === undefined || value === "" || value.includes("\0")) continue
    env[name] = value
  }
  return env
}

/**
 * The names handed to a child, sorted for a stable audit record. Values never leave this module
 * except as the spawned environment itself.
 */
export function environmentNames(env: Record<string, string>) {
  return Object.keys(env).sort()
}

/**
 * One audit line per external execution. It records what ran and which credentials it could see,
 * never their values, so a log reader can tell an approved provider apart from a misconfigured one
 * without the log becoming a secret store.
 */
export function audit(input: {
  provider: string
  executable: string
  args: readonly string[]
  cwd: string
  env: Record<string, string>
  custom: boolean
  approved: boolean
}) {
  return {
    provider: input.provider,
    executable: input.executable,
    args: input.args,
    cwd: input.cwd,
    custom: input.custom,
    approved: input.approved,
    environment: environmentNames(input.env),
  }
}
