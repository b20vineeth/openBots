import { generateKeyPairSync, sign as signMessage } from "node:crypto"
import { Effect } from "effect"
import { HttpServer } from "effect/http"
import { ServerProcess } from "../../src/process"

/** Matches `packages/server/src/approval-authority.ts`; a test signs the same canonical message. */
const VERSION = "openbots-approval-v1"

/**
 * A stand-in for the desktop's loopback surface: it holds the private key the server was given and
 * answers the confirmation request, or refuses it the way a person dismissing the dialog would.
 */
export function startSurface(
  proof: (input: ProofInput) => { signature: string; signedAt: number },
  behavior: "sign" | "cancel" | "bogus" = "sign",
) {
  const server = Bun.serve({
    hostname: "127.0.0.1",
    port: 0,
    fetch: async (request) => {
      if (request.headers.get("authorization") !== "Bearer test-token")
        return Response.json({ message: "Unauthorized." }, { status: 401 })
      if (behavior === "cancel")
        return Response.json({ code: "cancelled", message: "The operation was not approved." }, { status: 403 })
      if (behavior === "bogus") return Response.json({ signature: "AAAA", signedAt: Date.now() })

      return Response.json(proof((await request.json()) as ProofInput))
    },
  })
  process.env.OPENBOTS_APPROVAL_SURFACE = `http://127.0.0.1:${server.port}`
  process.env.OPENBOTS_APPROVAL_SURFACE_TOKEN = "test-token"

  return server
}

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
/** Which authority this server starts with, so a test can prove the refused configurations. */
export type Authority = "generated" | "missing" | "invalid"

export const startServer = Effect.fnUntraced(function* (directory: string, authority: Authority = "generated") {
  const pair = generateKeyPairSync("ed25519")
  const jwk = pair.publicKey.export({ format: "jwk" })

  if (jwk.kty !== "OKP" || typeof jwk.x !== "string") throw new Error("unexpected test authority key")
  // The server seals whichever of these it starts with; a later change cannot reach it.
  if (authority === "missing") delete process.env.OPENBOTS_APPROVAL_AUTHORITY
  else process.env.OPENBOTS_APPROVAL_AUTHORITY = authority === "invalid" ? "not-a-public-key" : jwk.x
  delete process.env.OPENBOTS_APPROVAL_SURFACE
  delete process.env.OPENBOTS_APPROVAL_SURFACE_TOKEN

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
