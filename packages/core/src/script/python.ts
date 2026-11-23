export * as ScriptPython from "./python.js"

import { Runtime } from "../process/runtime.js"
import type { Language } from "./store.js"
import { ScriptValidate } from "./validate.js"

/**
 * The Python adapter for `script_execute`.
 *
 * The interpreter comes from the same discovery the sandbox grants runtimes from, so a script can
 * only run a Python the confinement model already approved. Nothing here installs a runtime or falls
 * back to an unconfined one: a host without Python reports the missing runtime.
 */

export const language: Language = "python"
export const DEFAULT_TIMEOUT_MS = ScriptValidate.DEFAULT_TIMEOUT_MS
export const MAX_TIMEOUT_MS = ScriptValidate.MAX_TIMEOUT_MS
export const MAX_ARGS = ScriptValidate.MAX_ARGS
export const MAX_ARG_CHARS = ScriptValidate.MAX_ARG_CHARS
export const MAX_PURPOSE_CHARS = ScriptValidate.MAX_PURPOSE_CHARS
export const MAX_CREDENTIALS = ScriptValidate.MAX_CREDENTIALS

export type Resolved = { readonly executable: string; readonly version?: string }

export function resolve(host: NodeJS.ProcessEnv = process.env): Resolved | undefined {
  const located = Runtime.locate(host)
  const executable = located.get("python") ?? located.get("python3")
  if (executable === undefined) return undefined
  return { executable }
}

export type Static = { readonly ok: true } | { readonly ok: false; readonly message: string }

/**
 * The checks every language shares. Python adds nothing a sandboxed interpreter must decide itself:
 * its syntax and its digest are both checked inside the runner, on the exact bytes it executes.
 */
export const validate = (input: Omit<ScriptValidate.Input, "language">): Static =>
  ScriptValidate.check({ ...input, language }, [language])

/** The runner refuses a changed file and reports a syntax error before executing a statement. */
export const DIGEST_EXIT = 65
export const SYNTAX_EXIT = 66

/**
 * The execution boundary for approved bytes.
 *
 * The runner reads the staged file once, checks that those exact bytes hash to the approved digest,
 * compiles them and executes the in-memory code. Replacing the file after approval cannot change
 * what runs: the read, the digest check, the compile and the executed code all see one byte string,
 * which removes the time-of-check/time-of-use window between the host's last validation and the
 * process's first statement. The two reserved exit codes let the tool tell a refused script apart
 * from a script that ran and failed.
 */
const runner = [
  "import hashlib, sys, traceback",
  "path, approved = sys.argv[1], sys.argv[2]",
  "data = open(path, 'rb').read()",
  "if hashlib.sha256(data).hexdigest() != approved:",
  "    print('[openbots] the staged script does not match the approved digest', file=sys.stderr)",
  `    sys.exit(${DIGEST_EXIT})`,
  "try:",
  "    code = compile(data, path, 'exec')",
  "except SyntaxError:",
  "    traceback.print_exc()",
  `    sys.exit(${SYNTAX_EXIT})`,
  "sys.argv = [path] + sys.argv[3:]",
  "namespace = {'__name__': '__main__', '__file__': path, '__builtins__': __builtins__, '__doc__': None, '__package__': None, '__spec__': None, '__loader__': None}",
  "exec(code, namespace)",
].join("\n")

/** The argv a script process receives: executable, runner, approved digest, script argv. */
export function runArgs(file: string, hash: string, args: readonly string[], dryRun: boolean) {
  return ["-B", "-c", runner, file, hash, ...(dryRun ? ["--dry-run"] : []), ...args]
}

/**
 * A display-only command line for planning, evidence and the shell record. Runtime discovery reads
 * this text to decide which runtimes the confinement may grant. It is never executed by a shell.
 */
export const command = ScriptValidate.command
