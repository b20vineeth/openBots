export * as ScriptBash from "./bash.js"

import { existsSync } from "node:fs"
import { ScriptValidate } from "./validate.js"

/**
 * The Bash adapter for `script_execute`.
 *
 * Bash is offered where the platform ships a confined one: macOS, where `/bin/bash` is part of the
 * system. On Windows a Bash comes from Git for Windows under `Program Files`, which the AppContainer
 * cannot be granted, so the adapter reports the missing runtime instead of approving a script the
 * confinement would refuse. The shell tool remains the confined way to run a POSIX command there.
 */

export const DEFAULT_TIMEOUT_MS = ScriptValidate.DEFAULT_TIMEOUT_MS
export const MAX_TIMEOUT_MS = ScriptValidate.MAX_TIMEOUT_MS

export type Resolved = { readonly executable: string; readonly version?: string }

const CANDIDATES = ["/bin/bash", "/usr/bin/bash", "/usr/local/bin/bash"]

export function resolve(host: NodeJS.ProcessEnv = process.env): Resolved | undefined {
  if (process.platform === "win32") return undefined
  const fromPath = (host.PATH ?? "")
    .split(":")
    .filter((directory) => directory.length > 0)
    .map((directory) => `${directory}/bash`)
  const executable = [...CANDIDATES, ...fromPath].find((candidate) => existsSync(candidate))
  if (executable === undefined) return undefined
  return { executable }
}

export const DIGEST_EXIT = 65
export const SYNTAX_EXIT = 66

/**
 * The execution boundary for approved bytes.
 *
 * The digest is computed by the platform's own hashing tool, which every supported host provides as
 * one of `sha256sum` or `shasum`; the script is parse-checked with `bash -n` before it runs, so a
 * syntax error is reported as a refusal rather than as the first statement failing. `exec` replaces
 * the runner, so the process the sandbox owns is the script itself and cancellation reaches it.
 */
const runner = [
  'file="$1"',
  'approved="$2"',
  "shift 2",
  'if command -v sha256sum >/dev/null 2>&1; then actual=$(sha256sum "$file" | cut -d" " -f1);',
  'else actual=$(shasum -a 256 "$file" | cut -d" " -f1); fi',
  `if [ "$actual" != "$approved" ]; then echo "[openbots] the staged script does not match the approved digest" >&2; exit ${DIGEST_EXIT}; fi`,
  `if ! bash -n "$file" 2>&1; then exit ${SYNTAX_EXIT}; fi`,
  'exec bash "$file" "$@"',
].join(" ")

export function runArgs(file: string, hash: string, args: readonly string[], dryRun: boolean) {
  return ["-c", runner, "openbots-script", file, hash, ...(dryRun ? ["--dry-run"] : []), ...args]
}

export const command = ScriptValidate.command
