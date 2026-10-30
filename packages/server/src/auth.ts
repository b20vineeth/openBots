export * as ServerAuth from "./auth"

import { Context, Layer, Option, Redacted, Schema } from "effect"
import { createHmac, timingSafeEqual } from "node:crypto"

export type DecodedCredentials = {
  readonly username: string
  readonly password: Redacted.Redacted
}

export type Info = {
  readonly password: Option.Option<string>
  readonly username: string
}

export const SESSION_TTL_SECONDS = 30 * 24 * 60 * 60

/** Version carried in the signed prefix. A two-part token is version 1, which never carried a scope. */
const VERSION = "v2"
/** Domain separator for the credential key, so a version 1 signature can never verify as version 2 or the reverse. */
const KEY_DOMAIN = "opencode-session-v2"
const OWNER_CREDENTIAL_ID = "owner"

/**
 * Who the credential proves the caller is. The owner is one install-wide principal; a paired device is a distinct
 * credential limited to the projects its signed claim names.
 */
export type Principal =
  | { readonly kind: "local-owner"; readonly credentialId: string }
  | {
      readonly kind: "paired-device"
      readonly credentialId: string
      readonly allowedProjectIds: ReadonlySet<string>
      readonly expiresAt: number
    }

/** What a verified credential establishes. Built from the credential alone, never from the request. */
export type AuthorizationContext = { readonly principal: Principal }

/**
 * The verified caller of the current request. The authorization middleware provides it per request; nothing may read a
 * principal from a header, a query parameter, a cookie body or a session row.
 */
export class RequestAuthorization extends Context.Service<RequestAuthorization, AuthorizationContext>()(
  "@opencode/ServerAuthRequestAuthorization",
) {}

export class Config extends Context.Service<Config, Info>()("@opencode/ServerAuthConfig") {
  static configLayer(input: Pick<Info, "password">) {
    return Layer.succeed(this, this.of({ ...input, username: "opencode" }))
  }

  static get layer() {
    return this.configLayer({ password: Option.none() })
  }
}

export function required(config: Info) {
  return Option.isSome(config.password) && config.password.value !== ""
}

/**
 * The projects this caller may read, or `undefined` when it may read every project. The owner is one
 * install-wide principal and an absent context is the open local server this codebase already supports,
 * so both stay unrestricted; a paired device is limited to the project its signed claim names.
 *
 * Enumeration surfaces filter on this, so "may read every project" has to stay distinguishable from
 * "may read no project" — an empty set is a real, empty scope, never a wildcard.
 */
export function readableProjects(
  authorization: AuthorizationContext | undefined,
): ReadonlySet<string> | undefined {
  if (authorization === undefined) return undefined
  if (authorization.principal.kind === "local-owner") return undefined
  return authorization.principal.allowedProjectIds
}

/**
 * Whether this caller may act on the named project. The owner is one install-wide principal, so it may;
 * a paired device may only act on the project its signed claim names, and on nothing when the resource
 * belongs to no project at all — an unverifiable scope must not be treated as an unrestricted one.
 */
export function allowsProject(authorization: AuthorizationContext | undefined, projectID: string | undefined) {
  const readable = readableProjects(authorization)
  return readable === undefined || (projectID !== undefined && readable.has(projectID))
}

/**
 * Resolve a caller from Basic credentials. The server password is the owner secret, so it authenticates the owner;
 * every other secret must be a signed credential whose claim decides its scope.
 */
export function authenticate(credentials: DecodedCredentials, config: Info, now = Date.now()) {
  if (Option.isNone(config.password) || credentials.username !== config.username) return Option.none()
  return authenticateSecret(Redacted.value(credentials.password), config, now)
}

/** The cookie transport carries no username, so the same decision is made from the secret alone. */
export function authenticateSecret(
  secret: string,
  config: Info,
  now = Date.now(),
): Option.Option<AuthorizationContext> {
  if (Option.isNone(config.password)) return Option.none()
  if (secret === config.password.value) return Option.some(owner())
  return verify(secret, config, now)
}

export type IssueInput = {
  readonly scope:
    | { readonly type: "owner" }
    | { readonly type: "project"; readonly projectID: string; readonly credentialId: string }
  readonly ttlSeconds?: number
}

export function issue(input: IssueInput, config: Info, now = Date.now()) {
  if (Option.isNone(config.password)) return
  const exp = Math.floor(now / 1000) + (input.ttlSeconds ?? SESSION_TTL_SECONDS)
  const claim =
    input.scope.type === "owner"
      ? { exp, scp: "owner" as const, cid: OWNER_CREDENTIAL_ID }
      : { exp, scp: "project" as const, prj: input.scope.projectID, cid: input.scope.credentialId }
  return signPayload(Buffer.from(JSON.stringify(claim)).toString("base64url"), config)
}

/**
 * Sign an encoded claim. Issuance and verification share this so the encoding cannot drift, and a caller that does not
 * already hold the password cannot produce a signature with it.
 */
export function signPayload(payload: string, config: Info) {
  if (Option.isNone(config.password)) return
  return `${VERSION}.${payload}.${mac(config.password.value, `${VERSION}.${payload}`)}`
}

/**
 * Refuses anything that is not a signed version 2 credential: a version 1 token has no scope, so accepting it would
 * grant whatever it is assumed to be rather than what it states.
 */
export function verify(token: string, config: Info, now = Date.now()): Option.Option<AuthorizationContext> {
  if (Option.isNone(config.password)) return Option.none()
  const parts = token.split(".")
  if (parts.length !== 3 || parts[0] !== VERSION) return Option.none()
  const expected = Buffer.from(mac(config.password.value, `${VERSION}.${parts[1]}`))
  const actual = Buffer.from(parts[2])
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return Option.none()
  const claim = decodeClaim(parts[1])
  if (claim === undefined || claim.exp * 1000 <= now) return Option.none()
  if (claim.scp === "owner") return Option.some(owner())
  return Option.some({
    principal: {
      kind: "paired-device",
      credentialId: claim.cid,
      allowedProjectIds: new Set([claim.prj]),
      expiresAt: claim.exp * 1000,
    },
  })
}

// Browsers share cookies across ports on the same host, so the name carries the port to keep local servers apart.
export function sessionCookieName(host: string | undefined) {
  const port = URL.parse(`http://${host ?? ""}`)?.port
  return port ? `opencode_session_${port}` : "opencode_session"
}

type Claim =
  | { readonly exp: number; readonly scp: "owner"; readonly cid: string }
  | { readonly exp: number; readonly scp: "project"; readonly prj: string; readonly cid: string }

const parseJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

/**
 * A claim must be the canonical encoding of its own fields: re-serialising the parsed value has to reproduce the
 * payload exactly. That rejects duplicate keys, stray whitespace and reordered fields, so one signed text can never be
 * read two ways.
 */
function decodeClaim(payload: string): Claim | undefined {
  if (!/^[A-Za-z0-9_-]+$/.test(payload)) return
  const text = Buffer.from(payload, "base64url").toString("utf8")
  const parsed = parseJson(text)
  if (Option.isNone(parsed) || typeof parsed.value !== "object" || parsed.value === null) return
  if (Array.isArray(parsed.value) || JSON.stringify(parsed.value) !== text) return
  const claim = parsed.value as Record<string, unknown>
  if (Object.keys(claim).some((key) => key !== "exp" && key !== "scp" && key !== "prj" && key !== "cid")) return
  if (typeof claim.exp !== "number" || !Number.isSafeInteger(claim.exp)) return
  if (typeof claim.cid !== "string" || claim.cid === "") return
  // A project claim names exactly one project; an owner claim with one is mis-issued, so it is refused rather than
  // ignored.
  if (claim.scp === "owner") return claim.prj === undefined ? { exp: claim.exp, scp: "owner", cid: claim.cid } : undefined
  if (claim.scp !== "project" || typeof claim.prj !== "string" || claim.prj === "") return
  return { exp: claim.exp, scp: "project", prj: claim.prj, cid: claim.cid }
}

function owner(): AuthorizationContext {
  return { principal: { kind: "local-owner", credentialId: OWNER_CREDENTIAL_ID } }
}

// The key is derived from the server password, so rotating the password revokes every credential.
function mac(password: string, payload: string) {
  const key = createHmac("sha256", password).update(KEY_DOMAIN).digest()
  return createHmac("sha256", key).update(payload).digest("base64url")
}
