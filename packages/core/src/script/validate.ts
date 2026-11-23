export * as ScriptValidate from "./validate.js"

import { MAX_SOURCE_BYTES } from "./store.js"

/**
 * Everything a staged script is checked for before it can be approved.
 *
 * The checks are language-independent on purpose: every adapter executes the same artifact through
 * the same store, approval and confinement path, so a limit that applied to one language and not
 * another would be a way around it. The adapter only adds what an interpreter can decide itself.
 */

export const DEFAULT_TIMEOUT_MS = 2 * 60 * 1_000
export const MAX_TIMEOUT_MS = 10 * 60 * 1_000
export const MAX_ARGS = 64
export const MAX_ARG_CHARS = 4_096
export const MAX_PURPOSE_CHARS = 500
export const MAX_CREDENTIALS = 16

const credentialName = /^[A-Za-z_][A-Za-z0-9_]{0,127}$/

export type Input = {
  readonly language: string
  readonly source: string
  readonly purpose: string
  readonly args: readonly string[]
  readonly timeoutMs: number
  readonly credentials: readonly string[]
}

export type Result = { readonly ok: true } | { readonly ok: false; readonly message: string }

export function check(input: Input, supported: readonly string[]): Result {
  if (!supported.includes(input.language))
    return { ok: false, message: `Unsupported script language: ${input.language}. Supported: ${supported.join(", ")}.` }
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

/** Quotes one value for a display-only command line. Never executed by a shell. */
export function quote(value: string) {
  return /^[A-Za-z0-9_./:\\-]+$/.test(value) ? value : `"${value.replace(/(["\\])/g, "\\$1")}"`
}

export function command(executable: string, args: readonly string[]) {
  return [executable, ...args].map(quote).join(" ")
}
