export * as ScriptPython from "./python.js"

import { Runtime } from "../process/runtime.js"
import { MAX_SOURCE_BYTES, type Language } from "./store.js"

/**
 * The Python adapter for `script_execute`.
 *
 * The interpreter comes from the same discovery the sandbox grants runtimes from, so a script can
 * only run a Python the confinement model already approved. Nothing here installs a runtime or falls
 * back to an unconfined one: a host without Python reports the missing runtime.
 */

export const language: Language = "python"
export const DEFAULT_TIMEOUT_MS = 2 * 60 * 1_000
export const MAX_TIMEOUT_MS = 10 * 60 * 1_000
export const MAX_ARGS = 64
export const MAX_ARG_CHARS = 4_096
export const MAX_PURPOSE_CHARS = 500

export type Resolved = { readonly executable: string; readonly version?: string }

export function resolve(host: NodeJS.ProcessEnv = process.env): Resolved | undefined {
  const located = Runtime.locate(host)
  const executable = located.get("python") ?? located.get("python3")
  if (executable === undefined) return undefined
  return { executable }
}

export type Static = { readonly ok: true } | { readonly ok: false; readonly message: string }

/**
 * Checks everything that can be decided without running the language: size, encoding, arguments,
 * timeout, credential references and the requested language.
 */
export const MAX_CREDENTIALS = 16

const credentialName = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/

export function validate(input: {
  readonly language: string
  readonly source: string
  readonly purpose: string
  readonly args: readonly string[]
  readonly timeoutMs: number
  readonly credentials: readonly string[]
}): Static {
  if (input.language !== language) return { ok: false, message: `Only ${language} scripts are supported in this phase.` }
  if (input.source.trim().length === 0) return { ok: false, message: "The script source is empty." }
  const bytes = Buffer.byteLength(input.source, "utf8")
  if (bytes > MAX_SOURCE_BYTES) return { ok: false, message: `The script is ${bytes} bytes; the limit is ${MAX_SOURCE_BYTES}.` }
  if (input.source.includes("\u0000")) return { ok: false, message: "The script contains a NUL byte." }
  const encoded = Buffer.from(input.source, "utf8")
  // A malformed sequence survives the round trip as U+FFFD, so re-encoding it would differ.
  if (!encoded.equals(Buffer.from(encoded.toString("utf8"), "utf8")))
    return { ok: false, message: "The script is not valid UTF-8." }
  if (input.purpose.trim().length === 0) return { ok: false, message: "A script purpose is required." }
  if (input.purpose.length > MAX_PURPOSE_CHARS)
    return { ok: false, message: `The purpose exceeds ${MAX_PURPOSE_CHARS} characters.` }
  if (input.args.length > MAX_ARGS) return { ok: false, message: `At most ${MAX_ARGS} arguments are allowed.` }
  if (input.args.some((argument) => argument.length > MAX_ARG_CHARS))
    return { ok: false, message: `An argument exceeds ${MAX_ARG_CHARS} characters.` }
  if (input.args.some((argument) => argument.includes("\u0000")))
    return { ok: false, message: "An argument contains a NUL byte." }
  if (!Number.isFinite(input.timeoutMs) || input.timeoutMs <= 0)
    return { ok: false, message: "The timeout must be a positive number of milliseconds." }
  if (input.timeoutMs > MAX_TIMEOUT_MS)
    return { ok: false, message: `The timeout exceeds the ${MAX_TIMEOUT_MS} ms maximum.` }
  if (input.credentials.length > MAX_CREDENTIALS)
    return { ok: false, message: `At most ${MAX_CREDENTIALS} credential references are allowed.` }
  const invalid = input.credentials.find((name) => !credentialName.test(name))
  if (invalid !== undefined) return { ok: false, message: `Not an OB-ENV variable name: ${invalid}` }
  return { ok: true }
}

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
export function command(executable: string, args: readonly string[]) {
  return [executable, ...args].map(quote).join(" ")
}

function quote(value: string) {
  return /^[A-Za-z0-9_./:\\-]+$/.test(value) ? value : `"${value.replace(/(["\\])/g, "\\$1")}"`
}
