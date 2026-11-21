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

export function resolve(): Resolved | undefined {
  const located = Runtime.locate()
  const executable = located.get("python") ?? located.get("python3")
  if (executable === undefined) return undefined
  return { executable }
}

export type Static = { readonly ok: true } | { readonly ok: false; readonly message: string }

/**
 * Checks everything that can be decided without running the language: size, encoding, arguments,
 * timeout and the requested language. Syntax is checked separately by `compileArgs`.
 */
export function validate(input: {
  readonly language: string
  readonly source: string
  readonly purpose: string
  readonly args: readonly string[]
  readonly timeoutMs: number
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
  return { ok: true }
}

/**
 * A compile check that parses and compiles the file without running a single statement. It is a
 * diagnostic, not a security boundary: every execution still runs inside the sandbox.
 */
export function compileArgs(file: string) {
  return [
    "-I",
    "-B",
    "-c",
    "import sys; compile(open(sys.argv[1], 'rb').read(), sys.argv[1], 'exec')",
    file,
  ] as const
}

/** The argv the script itself receives. No shell ever parses this list. */
export function scriptArgs(file: string, args: readonly string[], dryRun: boolean) {
  return [file, ...(dryRun ? ["--dry-run"] : []), ...args]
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
