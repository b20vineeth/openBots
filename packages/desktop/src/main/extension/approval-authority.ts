export * as ExtensionApprovalAuthority from "./approval-authority"

import { app, safeStorage } from "electron"
import { createHash, createPrivateKey, generateKeyPairSync, sign as signMessage, type KeyObject } from "node:crypto"
import { existsSync, readFileSync, writeFileSync } from "node:fs"
import path from "node:path"

/**
 * The human approval surface's signing key.
 *
 * Extension approvals are answered with a signature, not with a flag or a header, and this module is
 * where the only copy of the private key lives: in the Electron main process. The sidecar (and every
 * tool, plugin and shell command it hosts) receives only the matching public key, so nothing running
 * there can mint an answer. The key never reaches the renderer, the agent or a log line.
 *
 * The key is stored encrypted through the OS credential store (`safeStorage`). Where the platform
 * cannot encrypt, this session generates a key and does not persist it: approvals still work for the
 * running app, and a restart asks the person to approve again rather than writing a readable key.
 */

export const ENV = "OPENBOTS_APPROVAL_AUTHORITY"

/** Bumped when the signed message changes; the server refuses anything it does not know. */
const VERSION = "openbots-approval-v1"

export type Answer = {
  readonly approvalID: string
  readonly decision: "approve" | "deny"
  /** The fingerprint the person was shown; the server compares it with the record it holds. */
  readonly fingerprint: string
  readonly signedAt: number
}

export type Authority = {
  /** A credential-free name the server records as the approver. */
  readonly signer: string
  /** Base64url raw Ed25519 public key; provisioning this into the sidecar is safe. */
  readonly publicKey: string
  sign(answer: Answer): string
}

let authority: Authority | undefined

let warning: string | undefined

/** The exact bytes an answer covers, matching `packages/server/src/approval-authority.ts`. */
export function message(answer: Answer) {
  return [VERSION, answer.approvalID, answer.decision, answer.fingerprint, String(answer.signedAt)].join("\n")
}

/** The key this app signs with; created on first use and reused afterwards. */
export function ensure(): Authority {
  if (authority) return authority

  const stored = read()
  const pem = stored ?? create()

  if (!stored) write(pem)
  authority = build(pem)

  return authority
}

/** Everything the sidecar is allowed to know about the authority: its public key. */
export function publicKey() {
  return ensure().publicKey
}

/**
 * Why this app cannot persist its key, when it cannot. The caller logs it once; it is not a secret
 * and it does not disable approvals for the running session.
 */
export function persistenceWarning() {
  ensure()

  return warning
}

function build(pem: string): Authority {
  const privateKey: KeyObject = createPrivateKey(pem)
  const jwk = privateKey.export({ format: "jwk" })

  if (jwk.kty !== "OKP" || jwk.x === undefined) throw new Error("The approval authority key is not an Ed25519 key")

  return {
    signer: `human:${createHash("sha256").update(jwk.x).digest("hex").slice(0, 16)}`,
    publicKey: jwk.x,
    sign: (answer) => signMessage(null, Buffer.from(message(answer), "utf8"), privateKey).toString("base64url"),
  }
}

function create() {
  const pair = generateKeyPairSync("ed25519")

  return pair.privateKey.export({ type: "pkcs8", format: "pem" }).toString()
}

function file() {
  return path.join(app.getPath("userData"), "approval-authority.key")
}

function read() {
  const target = file()

  if (!existsSync(target)) return undefined

  try {
    const stored = readFileSync(target, "utf8").trim()

    if (!stored) return undefined

    const bytes = Buffer.from(stored, "base64")

    // A key written on another platform, or after the credential store was reset, is replaced rather
    // than treated as fatal: the person approves again and the app keeps working.
    return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(bytes) : undefined
  } catch {
    return undefined
  }
}

function write(pem: string) {
  if (!safeStorage.isEncryptionAvailable()) {
    warning =
      "This system cannot encrypt the approval authority key, so extension approvals will not survive a restart. Approve again after restarting."

    return
  }

  try {
    writeFileSync(file(), safeStorage.encryptString(pem).toString("base64"), { mode: 0o600 })
  } catch (error) {
    warning = `The approval authority key could not be stored: ${error instanceof Error ? error.message : String(error)}`
  }
}
