/**
 * The single compatibility boundary for HTTP header names an earlier OpenCode client sent.
 *
 * A released client cannot be changed, so its headers keep working for the documented compatibility
 * lifetime; nothing downstream of this module reads a legacy name. A request that sends both spellings
 * with different values is rejected instead of being resolved in the caller's favour, because choosing
 * one would let a renaming bug silently move a request to another project or bypass a PTY ticket.
 */

export const legacyHeaderNames = {
  "x-openbots-directory": "x-opencode-directory",
  "x-openbots-ticket": "x-opencode-ticket",
  "x-openbots-session": "x-opencode-session",
} as const

export type CanonicalHeader = keyof typeof legacyHeaderNames

export class HeaderConflictError extends Error {
  constructor(readonly header: CanonicalHeader) {
    super(`Conflicting "${header}" and "${legacyHeaderNames[header]}" header values`)
    this.name = "HeaderConflictError"
  }
}

/**
 * Reads one canonical header, accepting its legacy spelling. Values are compared exactly: a client
 * either sends one form or sends the same value twice.
 */
export function header(
  headers: Readonly<Record<string, string | undefined>>,
  name: CanonicalHeader,
): string | undefined {
  const canonical = headers[name]
  const legacy = headers[legacyHeaderNames[name]]
  if (canonical === undefined) return legacy
  if (legacy === undefined) return canonical
  if (canonical !== legacy) throw new HeaderConflictError(name)
  return canonical
}

/** `header` for call sites where a conflict must fail closed rather than throw. */
export function headerOrUndefined(
  headers: Readonly<Record<string, string | undefined>>,
  name: CanonicalHeader,
): string | undefined {
  try {
    return header(headers, name)
  } catch {
    return undefined
  }
}
