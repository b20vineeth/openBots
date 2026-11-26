import { generateKeyPairSync, sign as signMessage } from "node:crypto"
import { Effect } from "effect"
import { HttpServer } from "effect/http"
import { ServerProcess } from "../../src/process"

/** Matches `packages/server/src/approval-authority.ts`; a test signs the same canonical message. */
const VERSION = "openbots-approval-v1"

export type ProofInput = {
  readonly approvalID: string
  readonly decision: "approve" | "deny"
  readonly fingerprint: string
  readonly signedAt?: number
}

/**
 * A test server is its own approval surface: it generates a keypair, hands the server the public key
 * and keeps the private key so a test can answer an approval the way the desktop shell does.
 */
export const startServer = Effect.fnUntraced(function* (directory: string) {
  const pair = generateKeyPairSync("ed25519")
  const jwk = pair.publicKey.export({ format: "jwk" })

  if (jwk.kty !== "OKP" || typeof jwk.x !== "string") throw new Error("unexpected test authority key")
  process.env.OPENBOTS_APPROVAL_AUTHORITY = jwk.x

  const server = yield* ServerProcess.start<never, never>({
    hostname: "127.0.0.1",
    port: 0,
    password: "secret",
    app: { version: "test-version" },
    database: { path: ":memory:" },
    config: { directory },
    fs: { filewatcher: false },
    models: { fetch: false },
  })
  return {
    base: HttpServer.formatAddress(server.address),
    headers: { authorization: `Basic ${btoa("openbots:secret")}` },
    authority: jwk.x,
    proof: (input: ProofInput) => {
      const signedAt = input.signedAt ?? Date.now()
      const message = [VERSION, input.approvalID, input.decision, input.fingerprint, String(signedAt)].join("\n")
      return { signature: signMessage(null, Buffer.from(message, "utf8"), pair.privateKey).toString("base64url"), signedAt }
    },
  }
})
