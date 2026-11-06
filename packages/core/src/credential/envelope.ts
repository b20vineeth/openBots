export * as CredentialEnvelope from "./envelope.js"

import { createCipheriv, createDecipheriv, createHash, randomBytes, timingSafeEqual } from "node:crypto"
import { Schema } from "effect"

/** Bumping this makes every existing envelope unreadable, so old rows must be re-encrypted before it changes. */
const VERSION = 1
const ALGORITHM = "aes-256-gcm"
const NONCE_BYTES = 12
const TAG_BYTES = 16
export const KEY_BYTES = 32

/**
 * What a `credential.value` column holds once it is encrypted. It keeps the `encrypted` tag so a row
 * written by this version is distinguishable from a legacy plaintext value without a second column.
 */
export class Envelope extends Schema.Class<Envelope>("Credential.Envelope")({
  type: Schema.Literal("encrypted"),
  version: Schema.Literal(1),
  algorithm: Schema.Literal("aes-256-gcm"),
  keyId: Schema.String,
  nonce: Schema.String,
  ciphertext: Schema.String,
  tag: Schema.String,
}) {}

export type DecryptFailure =
  | "unsupported_version"
  | "key_identity_mismatch"
  | "authentication_failed"
  | "malformed_envelope"

/** A secret value could not be opened. The message names the failure, never any part of the value. */
export class DecryptError extends Error {
  readonly _tag = "CredentialDecryptError"
  constructor(readonly reason: DecryptFailure) {
    super(`credential decryption failed: ${reason}`)
    this.name = "CredentialDecryptError"
  }
}

/** A short, stable fingerprint of the key, so an envelope names the key it was sealed with. */
export function identify(key: Uint8Array) {
  return createHash("sha256").update(key).digest("hex").slice(0, 16)
}

export function is(input: unknown): input is Envelope {
  // Not `Schema.is`: that checks the class instance a decoded value would have, and a value read
  // back from a JSON column is always a plain object. Structural decoding is the question here.
  return parse(input) !== undefined
}

/** The envelope when `input` is one, otherwise undefined, so a legacy plaintext value passes through. */
export function parse(input: unknown): Envelope | undefined {
  const decoded = Schema.decodeUnknownOption(Envelope)(input)
  return decoded._tag === "Some" ? decoded.value : undefined
}

/**
 * The identity a ciphertext is bound to. Changing either part means the envelope fails
 * authentication, which is what stops a sealed value from being replayed under another credential.
 */
export function aad(identity: { id: string; integrationID: string }) {
  return `${identity.id}|${identity.integrationID}|v${VERSION}`
}

/**
 * Seals one credential value. The associated data carries the row's identity, so a ciphertext moved
 * to another credential or another integration fails authentication instead of decrypting.
 */
export function seal(input: { key: Uint8Array; keyId: string; plaintext: string; aad: string }): Envelope {
  const nonce = randomBytes(NONCE_BYTES)
  const cipher = createCipheriv(ALGORITHM, input.key, nonce, { authTagLength: TAG_BYTES })
  cipher.setAAD(Buffer.from(input.aad, "utf8"))
  const ciphertext = Buffer.concat([cipher.update(input.plaintext, "utf8"), cipher.final()])
  // A plain object, not a `Schema.Class` instance: the column is JSON, and the instance's fields are
  // not own enumerable properties, so serializing one would persist an empty object.
  return {
    type: "encrypted",
    version: VERSION,
    algorithm: ALGORITHM,
    keyId: input.keyId,
    nonce: nonce.toString("base64"),
    ciphertext: ciphertext.toString("base64"),
    tag: cipher.getAuthTag().toString("base64"),
  } satisfies Envelope
}

export function open(input: { key: Uint8Array; keyId: string; envelope: Envelope; aad: string }): string {
  if (input.envelope.version !== VERSION) throw new DecryptError("unsupported_version")
  if (!sameKey(input.envelope.keyId, input.keyId)) throw new DecryptError("key_identity_mismatch")
  const nonce = Buffer.from(input.envelope.nonce, "base64")
  const tag = Buffer.from(input.envelope.tag, "base64")
  if (nonce.length !== NONCE_BYTES || tag.length !== TAG_BYTES) throw new DecryptError("malformed_envelope")
  const decipher = createDecipheriv(ALGORITHM, input.key, nonce, { authTagLength: TAG_BYTES })
  decipher.setAAD(Buffer.from(input.aad, "utf8"))
  decipher.setAuthTag(tag)
  try {
    return Buffer.concat([decipher.update(Buffer.from(input.envelope.ciphertext, "base64")), decipher.final()]).toString(
      "utf8",
    )
  } catch {
    throw new DecryptError("authentication_failed")
  }
}

function sameKey(left: string, right: string) {
  const a = Buffer.from(left, "utf8")
  const b = Buffer.from(right, "utf8")
  return a.length === b.length && timingSafeEqual(a, b)
}
