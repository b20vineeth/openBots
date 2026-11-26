export * as ApprovalAuthority from "./approval-authority"

import { createHash, createPublicKey, verify as verifySignature, type KeyObject } from "node:crypto"
import type { ExtensionApproval } from "@openbots/schema/extension-approval"
import { Schema } from "effect"

/**
 * Who may answer an extension approval.
 *
 * The decision is a signature, not an assertion. The private key belongs to the protected surface
 * that shows the confirmation (the desktop shell, in its main process), and only the matching public
 * key reaches this process, through `OPENBOTS_APPROVAL_AUTHORITY`. A public key is not a credential:
 * it lets the server check an answer and cannot produce one. Any caller that holds the owner password
 * - an agent session, a plugin, a shell command - can therefore request an approval but can never
 * mint the proof that answers it.
 *
 * A client that cannot receive the renderer's confirmation (a browser session, the CLI, the TUI) has
 * no proof of its own. It sends the decision unsigned and this server asks the local approval surface
 * for one: the desktop process shows the same native dialog and returns a signature. With no surface
 * configured the request is refused, never decided by the caller. See
 * doc/design/marketplace-catalog/EXTENSION-APPROVAL.md.
 */

export const ENV = "OPENBOTS_APPROVAL_AUTHORITY"

/** Where a local approval surface listens; the desktop shell sets it before starting this process. */
export const SURFACE_ENV = "OPENBOTS_APPROVAL_SURFACE"

/** The token that surface issued. It authorizes asking for an answer, never signing one. */
export const SURFACE_TOKEN_ENV = "OPENBOTS_APPROVAL_SURFACE_TOKEN"

/** How long a person has to answer before the request is abandoned instead of left hanging. */
export const surfaceWindow = 90_000

/** How long an answer stays valid, so a signature captured from a log cannot be replayed later. */
export const freshness = 2 * 60 * 1_000

/** Bumped when the signed message changes; an older signature never verifies against a newer scheme. */
const VERSION = "openbots-approval-v1"

export type Proof = ExtensionApproval.Proof

export type Answer = {
  readonly approvalID: string
  readonly decision: ExtensionApproval.Decision
  /** The fingerprint the approval had when the person was shown it. */
  readonly fingerprint: string
}

export type Failure = {
  readonly reason: string
  /** The person dismissed the confirmation, so the record is withdrawn rather than left pending. */
  readonly cancelled?: boolean
}

/** How this server can answer an approval: with a key it checks, or not at all. */
export type Mode = "signed" | "disabled"

/** The authority this process started with, and why it has none. */
type Sealed = {
  readonly key: KeyObject | undefined
  readonly signer: string | undefined
  readonly reason: string | undefined
}

const cache = new Map<string, KeyObject | undefined>()

/**
 * The configured public key, or undefined when this server has none. Parsed once per value so a
 * malformed key is a refusal rather than a throw on every request.
 */
export function configured(value: string | undefined) {
  const raw = value?.trim()
  if (!raw) return undefined
  if (!cache.has(raw)) {
    try {
      cache.set(raw, createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: raw }, format: "jwk" }))
    } catch {
      // A key that does not parse verifies nothing: the server stays refused until it is corrected.
      cache.set(raw, undefined)
    }
  }
  return cache.get(raw)
}

let sealed: Sealed | undefined

/**
 * Reads the authority once, when the server starts, and keeps that decision.
 *
 * Code running inside this process - a plugin, an integration - can assign to `process.env` at any
 * time. Reading the key per request would let it swap in a key it holds or delete the check; after
 * sealing, a later change cannot reach the verifier.
 */
export function seal() {
  sealed = read()
}

/** The authority this process was started with, read once if the entry point did not seal it. */
function authority() {
  sealed ??= read()
  return sealed
}

function read(): Sealed {
  const raw = process.env[ENV]?.trim()
  const key = configured(raw)
  if (!key)
    return {
      key: undefined,
      signer: undefined,
      reason: raw
        ? `The approval authority configured in ${ENV} is not a valid Ed25519 public key, so extension changes are refused until it is corrected.`
        : `This server has no approval authority configured (${ENV}), so an extension change must be approved in the OpenBots desktop app.`,
    }
  return {
    key,
    signer: `human:${createHash("sha256").update(raw!).digest("hex").slice(0, 16)}`,
    reason: undefined,
  }
}

/** Whether this server can check a signature. An unparsable key is a refusal, never a downgrade. */
export function mode(): Mode {
  return authority().key ? "signed" : "disabled"
}

/** Why this server cannot answer, for the person reading the refusal. */
export function disabledReason() {
  return authority().reason ?? `${ENV} is not configured.`
}

/** A stable, credential-free name for the approving surface, recorded on the decision and the audit. */
export function signer() {
  return authority().signer
}

/** The exact bytes a person's answer covers: the record, the decision, and what was approved. */
export function message(input: Answer & { readonly signedAt: number }) {
  return [VERSION, input.approvalID, input.decision, input.fingerprint, String(input.signedAt)].join("\n")
}

/**
 * Whether this proof answers exactly this approval, and was made recently. Every refusal is a reason
 * the caller can be told without revealing anything about the key.
 */
export function verify(input: Answer & { readonly proof: Proof | undefined; readonly now?: number }): Failure | undefined {
  const key = authority().key
  if (!key) return { reason: disabledReason() }
  if (!input.proof) return { reason: "A person must approve this from the protected approval surface." }
  const at = input.now ?? Date.now()
  if (!Number.isFinite(input.proof.signedAt) || Math.abs(at - input.proof.signedAt) > freshness)
    return { reason: "This approval answer has expired. Approve the operation again." }
  let signature: Buffer
  try {
    signature = Buffer.from(input.proof.signature, "base64url")
  } catch {
    return { reason: "This approval answer is not a valid signature." }
  }
  if (signature.length === 0) return { reason: "This approval answer is not a valid signature." }
  const signed = message({ ...input, signedAt: input.proof.signedAt })
  return verifySignature(null, Buffer.from(signed, "utf8"), key, signature)
    ? undefined
    : { reason: "This approval answer does not cover the operation being performed." }
}

export type Ask = Answer & {
  /** The record the approval is bound to; the surface shows it only if its hash matches. */
  readonly request: ExtensionApproval.Request
}

const AnswerBody = Schema.Struct({ signature: Schema.String, signedAt: Schema.Finite })
const RefusalBody = Schema.Struct({ message: Schema.optional(Schema.String), code: Schema.optional(Schema.String) })
const decodeAnswer = Schema.decodeUnknownOption(AnswerBody)
const decodeRefusal = Schema.decodeUnknownOption(RefusalBody)

/**
 * Ask the local approval surface to show this record to a person and answer it.
 *
 * The surface holds the private key, so this process can only ask; the answer it returns is verified
 * exactly like one a client carried. No surface is a refusal, not a fallback: an extension change is
 * never decided by a caller that cannot reach a person.
 */
export async function reach(input: Ask): Promise<Proof | Failure> {
  const base = process.env[SURFACE_ENV]?.trim()
  const token = process.env[SURFACE_TOKEN_ENV]?.trim()

  if (!base || !token) return { reason: unconfigured() }

  const response = await fetch(`${base}/approve`, {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify(input),
    signal: AbortSignal.timeout(surfaceWindow),
  }).catch(() => undefined)

  if (!response) return { reason: "The approval surface is not reachable. Open the OpenBots desktop app and try again." }

  const body: unknown = await response.json().catch(() => undefined)
  const answer = decodeAnswer(body)
  if (response.ok && answer._tag === "Some") return answer.value
  const refusal = decodeRefusal(body)
  const message = refusal._tag === "Some" ? refusal.value.message : undefined

  return {
    reason: message ?? "The approval surface could not answer this change.",
    ...(refusal._tag === "Some" && refusal.value.code === "cancelled" ? { cancelled: true } : {}),
  }
}

/** Why a server with no surface refuses, and where the answer has to come from. */
export function unconfigured() {
  return `This server has no approval surface configured (${SURFACE_ENV}), so an extension change must be approved in the OpenBots desktop app.`
}
