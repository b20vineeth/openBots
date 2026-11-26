export * as ApprovalAuthority from "./approval-authority"

import { createHash, createPublicKey, verify as verifySignature } from "node:crypto"
import type { ExtensionApproval } from "@openbots/schema/extension-approval"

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
 * A server without a key has nothing to verify, so it records the owner's own decision instead of
 * pretending an answer was checked: the approver is stored as `unverified:<actor>` and the audit
 * keeps that distinction. That is the mode a browser session's dev server and a hand-started sidecar
 * run in; the desktop app always provisions the key. See
 * doc/design/marketplace-catalog/EXTENSION-APPROVAL.md.
 */

export const ENV = "OPENBOTS_APPROVAL_AUTHORITY"

/** How this server can answer an approval: with a key it checks, or not at all. */
export type Mode = "signed" | "unverified"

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

export type Failure = { readonly reason: string }

const cache = new Map<string, ReturnType<typeof createPublicKey> | undefined>()

/**
 * The configured public key, or undefined when this server has none. Parsed once per value so a
 * malformed key disables approval instead of throwing on every request.
 */
export function configured(value: string | undefined = process.env[ENV]) {
  const raw = value?.trim()
  if (!raw) return undefined
  if (!cache.has(raw)) {
    try {
      cache.set(raw, createPublicKey({ key: { kty: "OKP", crv: "Ed25519", x: raw }, format: "jwk" }))
    } catch {
      // A key that does not parse is treated as absent: an unverifiable authority approves nothing.
      cache.set(raw, undefined)
    }
  }
  return cache.get(raw)
}

/**
 * Whether this server can check a signature. An unparsable key counts as absent: it verifies nothing,
 * so the server runs unverified rather than trusting an answer it cannot check.
 */
export function mode(value: string | undefined = process.env[ENV]): Mode {
  return configured(value) ? "signed" : "unverified"
}

/**
 * The approver recorded when there was no key: the owner's identity, marked so the durable record
 * never claims a signature it did not receive.
 */
export const unverified = (actor: string) => `unverified:${actor}`

/** A stable, credential-free name for the approving surface, recorded on the decision and the audit. */
export function signer(value?: string) {
  const raw = (value ?? process.env[ENV])?.trim()
  if (!raw) return undefined
  return `human:${createHash("sha256").update(raw).digest("hex").slice(0, 16)}`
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
  const raw = process.env[ENV]?.trim()
  if (!raw) return { reason: `This server has no approval authority configured (${ENV}). Approve extension changes from the OpenBots desktop app.` }
  const key = configured(raw)
  if (!key) return { reason: `The approval authority configured in ${ENV} is not a valid Ed25519 public key.` }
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
