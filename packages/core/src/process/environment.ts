export * as ProcessEnvironment from "./environment.js"

/**
 * The environment a child process receives. Host inheritance is an allowlist of variables a runtime
 * needs to start at all, not a copy of the user's shell: an agent-started process must not receive
 * provider keys, cloud credentials, or tokens merely because OpenBots was launched from a terminal
 * that had them.
 */
const runtime = [
  "PATH",
  "Path",
  "PATHEXT",
  "HOME",
  "USERPROFILE",
  "HOMEDRIVE",
  "HOMEPATH",
  "APPDATA",
  "LOCALAPPDATA",
  "PROGRAMDATA",
  "PROGRAMFILES",
  "PROGRAMFILES(X86)",
  "COMMONPROGRAMFILES",
  "SYSTEMROOT",
  "SystemRoot",
  "WINDIR",
  "windir",
  "COMSPEC",
  "ComSpec",
  "TEMP",
  "TMP",
  "TMPDIR",
  "LANG",
  "LC_ALL",
  "LC_CTYPE",
  "TERM",
  "SHELL",
  "USER",
  "USERNAME",
  "LOGNAME",
  "PWD",
  "NUMBER_OF_PROCESSORS",
  "PROCESSOR_ARCHITECTURE",
  "OS",
  "TZ",
  "XDG_CONFIG_HOME",
  "XDG_CACHE_HOME",
  "XDG_DATA_HOME",
] as const

/** A name that would carry a credential rather than runtime configuration. */
const SECRET_NAME = /(api[_-]?key|token|secret|passw|credential|auth|private[_-]?key|session[_-]?key|access[_-]?key)/i

/** Values that look like a credential, so a vaguely named variable cannot smuggle one through. */
const SECRET_VALUE = /^(?:sk-|ghp_|gho_|github_pat_|xox[baprs]-|AKIA[0-9A-Z]{16}|eyJ[a-zA-Z0-9_-]{10,}\.)/

export function isSecretName(name: string) {
  return SECRET_NAME.test(name)
}

export function looksSecret(value: string) {
  return SECRET_VALUE.test(value)
}

/**
 * Builds the environment for one child process: the runtime allowlist from the host, then the
 * caller's explicit values, then anything the user approved by name. Explicit values are included
 * even when their name looks sensitive, because that is the project or tool configuration the
 * caller deliberately passed; inherited values never are.
 */
export function forChild(
  explicit: Readonly<Record<string, string | undefined>> | undefined,
  input: { readonly approved?: ReadonlyArray<string>; readonly host?: NodeJS.ProcessEnv } = {},
) {
  const host = input.host ?? process.env
  const env: Record<string, string> = {}
  for (const name of runtime) {
    const value = host[name]
    if (value !== undefined) env[name] = value
  }
  for (const name of input.approved ?? []) {
    const value = host[name]
    if (value === undefined || looksSecret(value)) continue
    env[name] = value
  }
  for (const [name, value] of Object.entries(explicit ?? {})) {
    if (value !== undefined) env[name] = value
  }
  return env
}

/** Names present in the host environment that this boundary deliberately withholds. */
export function withheld(host: NodeJS.ProcessEnv = process.env) {
  return Object.entries(host).flatMap(([name, value]) =>
    value === undefined || name in runtimeSet ? [] : isSecretName(name) || looksSecret(value) ? [name] : [],
  )
}

const runtimeSet = new Set<string>(runtime)
