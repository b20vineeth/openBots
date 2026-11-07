import { expect, test } from "bun:test"
import { ServerAuth } from "@openbots/server/auth"
import { Option, Redacted } from "effect"

const config = { password: Option.some("secret"), username: "openbots" }
const now = 1_700_000_000_000
const basic = (secret: string) => ({ username: "openbots", password: Redacted.make(secret) })
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url")

function principal(context: Option.Option<ServerAuth.AuthorizationContext>) {
  if (Option.isNone(context)) throw new Error("expected an authorization context")
  return context.value.principal
}

function issueProject(overrides: { ttlSeconds?: number; projectID?: string; credentialId?: string } = {}) {
  const token = ServerAuth.issue(
    {
      scope: {
        type: "project",
        projectID: overrides.projectID ?? "prj_alpha",
        credentialId: overrides.credentialId ?? "cred_alpha",
      },
      ttlSeconds: overrides.ttlSeconds,
    },
    config,
    now,
  )
  if (token === undefined) throw new Error("expected a credential")
  return token
}

test("the server password authenticates the owner and nothing else", () => {
  expect(principal(ServerAuth.authenticate(basic("secret"), config, now))).toEqual({
    kind: "local-owner",
    credentialId: "owner",
  })
  expect(Option.isNone(ServerAuth.authenticate(basic("wrong"), config, now))).toBe(true)
  // The username is part of the credential, so a token presented under another username is not a caller.
  expect(Option.isNone(ServerAuth.authenticate({ ...basic("secret"), username: "custom" }, config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.authenticate(basic(""), config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.authenticate(basic("secret"), { ...config, password: Option.none() }, now))).toBe(true)
})

test("a signed owner credential verifies, expires, and is revoked by rotating the password", () => {
  const token = ServerAuth.issue({ scope: { type: "owner" } }, config, now)
  if (token === undefined) throw new Error("expected a credential")
  expect(principal(ServerAuth.verify(token, config, now))).toEqual({ kind: "local-owner", credentialId: "owner" })
  expect(Option.isNone(ServerAuth.verify(token, config, now + ServerAuth.SESSION_TTL_SECONDS * 1000))).toBe(true)
  expect(Option.isNone(ServerAuth.verify(token, { ...config, password: Option.some("rotated") }, now))).toBe(true)
  expect(Option.isNone(ServerAuth.verify(`${token}x`, config, now))).toBe(true)
  // A signed credential is not the owner secret, but it does authenticate its own scope through Basic.
  expect(principal(ServerAuth.authenticate(basic(token), config, now))).toEqual({
    kind: "local-owner",
    credentialId: "owner",
  })
  expect(ServerAuth.issue({ scope: { type: "owner" } }, { ...config, password: Option.none() }, now)).toBeUndefined()
})

test("a project credential carries exactly its project, its identity and its expiry", () => {
  const token = issueProject()
  const result = principal(ServerAuth.verify(token, config, now))
  expect(result.kind).toBe("paired-device")
  if (result.kind !== "paired-device") throw new Error("expected a paired-device principal")
  expect([...result.allowedProjectIds]).toEqual(["prj_alpha"])
  expect(result.credentialId).toBe("cred_alpha")
  expect(result.expiresAt).toBe(Math.floor(now / 1000 + ServerAuth.SESSION_TTL_SECONDS) * 1000)
  expect(Option.isNone(ServerAuth.verify(token, config, result.expiresAt))).toBe(true)
  expect(Option.isNone(ServerAuth.verify(issueProject({ ttlSeconds: 1 }), config, now + 2000))).toBe(true)
  // Two devices are two identities even on the same project.
  expect(principal(ServerAuth.verify(issueProject({ credentialId: "cred_beta" }), config, now)).credentialId).toBe(
    "cred_beta",
  )
})

test("version 1 tokens are refused rather than being assumed to be the owner", () => {
  // A version 1 token is two dot-separated parts: an expiry and a signature. Every shape of it is refused.
  const legacy = ServerAuth.issue({ scope: { type: "owner" } }, config, now)
  if (legacy === undefined) throw new Error("expected a credential")
  const stripped = legacy.split(".").slice(1).join(".")
  expect(stripped.split(".")).toHaveLength(2)
  expect(Option.isNone(ServerAuth.verify(stripped, config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.verify(`${Math.floor(now / 1000) + 60}.${"a".repeat(43)}`, config, now))).toBe(true)
  // Presented as a password it is still a version 1 token, so it authenticates nobody.
  expect(Option.isNone(ServerAuth.authenticate(basic(stripped), config, now))).toBe(true)
})

test("unknown versions, malformed structures and non-credential text are refused", () => {
  const token = issueProject()
  const [, payload, mac] = token.split(".")
  expect(Option.isNone(ServerAuth.verify(`v3.${payload}.${mac}`, config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.verify(`v2.${payload}.${mac}.extra`, config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.verify(`v2..${mac}`, config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.verify("", config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.verify("not-a-token", config, now))).toBe(true)
  // A correctly signed payload that is not JSON cannot become a claim.
  const notJson = ServerAuth.signPayload("bm90LWpzb24", config)
  if (notJson === undefined) throw new Error("expected a signed payload")
  expect(Option.isNone(ServerAuth.verify(notJson, config, now))).toBe(true)
  const signedArray = ServerAuth.signPayload(encode([1, 2]), config)
  if (signedArray === undefined) throw new Error("expected a signed payload")
  expect(Option.isNone(ServerAuth.verify(signedArray, config, now))).toBe(true)
})

test("claims cannot be widened without the signing key", () => {
  const token = issueProject()
  const [, payload, mac] = token.split(".")
  const claim = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"))
  // Editing the claim keeps the old signature.
  expect(
    Option.isNone(ServerAuth.verify(`v2.${encode({ ...claim, prj: "prj_beta" })}.${mac}`, config, now)),
  ).toBe(true)
  // Forging owner scope over a project credential is a payload edit, so it fails the same way.
  expect(
    Option.isNone(
      ServerAuth.verify(`v2.${encode({ exp: claim.exp, scp: "owner", cid: "owner" })}.${mac}`, config, now),
    ),
  ).toBe(true)
  // Extending the expiry under the same signature is refused too.
  expect(
    Option.isNone(ServerAuth.verify(`v2.${encode({ ...claim, exp: claim.exp + 86_400 })}.${mac}`, config, now)),
  ).toBe(true)
})

test("a claim must round-trip through its own canonical JSON", () => {
  const signed = (text: string) => {
    const token = ServerAuth.signPayload(Buffer.from(text).toString("base64url"), config)
    if (token === undefined) throw new Error("expected a signed payload")
    return token
  }
  const exp = Math.floor(now / 1000) + 60
  // Duplicate keys: one signed text must not be readable as two different claims.
  expect(
    Option.isNone(
      ServerAuth.verify(signed(`{"exp":${exp},"scp":"project","scp":"owner","prj":"prj_alpha","cid":"c"}`), config, now),
    ),
  ).toBe(true)
  // An owner claim must not carry a project, and no claim may carry unknown fields.
  expect(Option.isNone(ServerAuth.verify(signed(`{"exp":${exp},"scp":"owner","prj":"prj_alpha","cid":"c"}`), config, now))).toBe(
    true,
  )
  expect(Option.isNone(ServerAuth.verify(signed(`{"exp":${exp},"scp":"owner","cid":"c","admin":true}`), config, now))).toBe(
    true,
  )
  // Unknown scope values are refused rather than defaulting to anything.
  expect(Option.isNone(ServerAuth.verify(signed(`{"exp":${exp},"scp":"session","cid":"c"}`), config, now))).toBe(true)
  // Stray whitespace is not the canonical form, so one claim has exactly one accepted encoding.
  expect(Option.isNone(ServerAuth.verify(signed(`{ "exp": ${exp}, "scp": "owner", "cid": "c" }`), config, now))).toBe(
    true,
  )
  // Missing, empty or non-integer fields are refused.
  expect(Option.isNone(ServerAuth.verify(signed(`{"exp":${exp},"scp":"owner"}`), config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.verify(signed(`{"exp":${exp},"scp":"owner","cid":""}`), config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.verify(signed(`{"exp":1.5,"scp":"owner","cid":"c"}`), config, now))).toBe(true)
  expect(Option.isNone(ServerAuth.verify(signed(`{"exp":${exp},"scp":"project","cid":"c"}`), config, now))).toBe(true)
})
