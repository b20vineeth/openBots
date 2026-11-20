export * as SecretScrub from "./secret-scrub.js"

import { redact } from "@openbots/schema/task"

export const MARKER = "[REDACTED]"

/**
 * Names whose value is a credential wherever they appear: JSON fields, headers, query parameters.
 * The list is deliberately about meaning, not shape, so `accessToken` and `access_token` both match.
 */
const SENSITIVE = /(^|[._-])(api[._-]?key|key|token|secret|password|passwd|credential|authorization|cookie|signature|refresh|assertion|private[._-]?key)($|[._-])/i

const SENSITIVE_HEADERS = new Set([
  "authorization",
  "proxy-authorization",
  "cookie",
  "set-cookie",
  "x-api-key",
  "x-auth-token",
  "x-goog-api-key",
  "x-amz-security-token",
  "x-openai-api-key",
])

const SENSITIVE_QUERY = new Set([
  "token",
  "access_token",
  "refresh_token",
  "id_token",
  "api_key",
  "apikey",
  "key",
  "secret",
  "password",
  "signature",
  "sig",
  "code",
  "client_secret",
])

/**
 * Replaces known secret values and recognised secret shapes in text that is about to be displayed,
 * logged, or persisted. Registered values are matched exactly and first, because a token that does
 * not look like a token is the case pattern matching misses.
 */
export function text(input: string, secrets: Iterable<string> = []) {
  if (!input) return input
  let output = input
  for (const secret of secrets) {
    if (secret.length < 8) continue
    output = output.split(secret).join(MARKER)
  }
  return LABELLED(output)
}

/**
 * Labels the shared scrubber covers only in compound form (`access_token`, `auth_token`). A bare
 * `token=`, `credential:` or `passwd=` is how many tools actually print one, so it is redacted here.
 * The value has to be at least twelve characters, which keeps ordinary prose and short numbers intact.
 */
const LABELLED = (input: string) =>
  signedHeader(signedParam(labelledValue(redact(input))))

const labelledValue = (input: string) =>
  input.replace(
    // The label may be bare (`token=`), quoted (`"token":`), or mixed case; `(?<!\w)` keeps it from
    // matching the tail of a longer name such as `mytoken=`.
    /((?<!\w)["']?(?:token|credential|passwd)["']?\s*[=:]\s*["']?)[A-Za-z0-9_\-.+/]{12,}/gi,
    `$1${MARKER}`,
  )

/**
 * `signature` is deliberately absent from the labels above: it names a method shape, a document
 * signature block, and most signing diagnostics, so treating it as a credential would redact ordinary
 * text. It is a credential only where it signs a request, which is the two shapes below.
 */
const signedParam = (input: string) =>
  input.replace(/([?&;](?:x-amz-signature|x-goog-signature|signature|sig)=)[^&\s"'#]{12,}/gi, `$1${MARKER}`)

const signedHeader = (input: string) =>
  input.replace(/(\bx-[a-z0-9-]*signature["']?\s*[:=]\s*["']?)[A-Za-z0-9_\-.+/=]{12,}/gi, `$1${MARKER}`)

export function header(name: string, value: string | undefined) {
  if (value === undefined) return undefined
  return SENSITIVE_HEADERS.has(name.toLowerCase()) ? MARKER : text(value)
}

export function headers(input: Readonly<Record<string, string | undefined>>) {
  return Object.fromEntries(Object.entries(input).map(([name, value]) => [name, header(name, value)]))
}

/** Redacts the userinfo of a URL, keeping the scheme, host, and path readable. */
export function url(input: string) {
  if (!URL.canParse(input)) return text(input)
  const parsed = new URL(input)
  if (parsed.username || parsed.password) {
    parsed.username = MARKER
    parsed.password = ""
  }
  for (const name of [...parsed.searchParams.keys()]) {
    if (SENSITIVE_QUERY.has(name.toLowerCase())) parsed.searchParams.set(name, MARKER)
  }
  return parsed.toString()
}

/** True when a name carries a secret, used for environment filtering and structured payloads. */
export function sensitive(name: string) {
  return SENSITIVE_HEADERS.has(name.toLowerCase()) || SENSITIVE_QUERY.has(name.toLowerCase()) || SENSITIVE.test(name)
}

/**
 * Deep-redacts a structured value by field name. Arrays and nesting are preserved so a sanitized
 * payload still reads like the original, minus the values that would leak a credential.
 */
export function value(input: unknown, seen = new WeakSet<object>()): unknown {
  if (typeof input === "string") return text(input)
  if (input === null || typeof input !== "object") return input
  if (seen.has(input)) return "[circular]"
  seen.add(input)
  if (Array.isArray(input)) return input.map((item) => value(item, seen))
  return Object.fromEntries(
    Object.entries(input).map(([name, entry]) => [name, sensitive(name) ? MARKER : value(entry, seen)]),
  )
}

/**
 * Drops host credentials from an environment before a subprocess inherits it. Runtime variables and
 * toolchain paths are kept; anything named like a secret is removed rather than blanked, so a tool
 * that checks for presence cannot mistake it for a configured value.
 */
export function environment(input: Readonly<Record<string, string | undefined>>) {
  return Object.fromEntries(
    Object.entries(input).filter(
      (entry): entry is [string, string] => entry[1] !== undefined && !sensitive(entry[0]),
    ),
  )
}
