export * as ExtensionApprovalSurface from "./approval-surface"

import { app } from "electron"
import { ExtensionApproval } from "@openbots/schema/extension-approval"
import { Schema } from "effect"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { createServer } from "node:http"
import { Option } from "effect"
import { ExtensionApprovalConfirmation } from "./approval-confirmation"
import { ExtensionApprovalQueue } from "./approval-queue"

/**
 * The approval surface the server can reach on loopback.
 *
 * A browser session, the CLI and the TUI cannot receive the renderer's IPC, so the server asks here
 * instead of deciding their answer itself. The person still reads the native confirmation and signs
 * it in this process; the token only lets a caller ask for that dialog, and every answer is verified
 * against the record the server issued. With no surface the server refuses the change.
 *
 * The surface is one dialog at a time with a bounded queue, refuses a request whose record does not
 * match its fingerprint, and stops answering as soon as the app is closing, so a caller cannot flood
 * the screen or obtain an answer from a surface that is going away.
 */

export const SURFACE_ENV = "OPENBOTS_APPROVAL_SURFACE"

export const TOKEN_ENV = "OPENBOTS_APPROVAL_SURFACE_TOKEN"

/** A request body larger than this is not a confirmation request. */
const bodyLimit = 8 * 1024

/** How long a client may take to send its request before the connection is dropped. */
const requestTimeout = 15_000

/** How long a client may take to send its headers, so a stalled socket cannot hold a slot. */
const headersTimeout = 10_000

const Request = Schema.Struct({
  approvalID: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  decision: Schema.Literals(["approve", "deny"]),
  fingerprint: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  request: ExtensionApproval.Request,
})

const decodeRequest = Schema.decodeUnknownOption(Request)

/** The only shape `server.address()` is useful in: a bound loopback socket. */
const Bound = Schema.Struct({ port: Schema.Finite })

const decodeBound = Schema.decodeUnknownOption(Bound)

/** A reply to a caller: a signed answer, or a refusal it can read. */
type Reply =
  | { readonly signature: string; readonly signedAt: number }
  | { readonly code?: string; readonly message: string }

export type Surface = {
  readonly url: string
  readonly token: string
  /** Why the surface is not listening, when it could not start. */
  readonly reason?: string
}

let surface: Surface | undefined

/** The surface for this app process, started on first use and reused afterwards. */
export async function ensure(): Promise<Surface> {
  if (surface) return surface

  const token = randomBytes(32).toString("base64url")
  const queue = ExtensionApprovalQueue.create<Shown>()
  let closed = false
  const server = createServer((request, response) => void handle(request, response, { token, queue, closing: () => closed }))
  server.headersTimeout = headersTimeout
  server.requestTimeout = requestTimeout

  const started = await new Promise<Surface>((resolve) => {
    server.once("error", (error: Error) =>
      resolve({ url: "", token: "", reason: `The approval surface could not listen: ${error.message}` }),
    )
    server.listen(0, "127.0.0.1", () => {
      const bound = decodeBound(server.address())

      if (Option.isNone(bound))
        return resolve({ url: "", token: "", reason: "The approval surface has no loopback address." })
      resolve({ url: `http://127.0.0.1:${bound.value.port}`, token })
    })
  })

  if (!started.url) return started

  surface = started
  app.once("will-quit", () => {
    // Nothing may be approved while the app is going away: a pending caller is answered with a
    // refusal, and a request that arrives afterwards is refused rather than left hanging.
    closed = true
    server.closeAllConnections()
    server.close()
  })

  return surface
}

/** What one confirmation produced: a signature, a dismissal, or a refusal to show it at all. */
type Shown = ExtensionApprovalConfirmation.Outcome | { readonly refused: string }

type Guard = {
  readonly token: string
  readonly queue: ReturnType<typeof ExtensionApprovalQueue.create<Shown>>
  readonly closing: () => boolean
}

async function handle(
  request: import("node:http").IncomingMessage,
  response: import("node:http").ServerResponse,
  guard: Guard,
) {
  if (!loopback(request)) return send(response, 403, { message: "Unauthorized." })

  if (request.method !== "POST" || request.url !== "/approve") return send(response, 404, { message: "Not found." })

  if (!authorized(request, guard.token)) return send(response, 401, { message: "Unauthorized." })

  if (guard.closing()) return send(response, 503, { code: "unavailable", message: "The OpenBots app is closing." })

  request.setTimeout(requestTimeout, () => request.destroy())
  const body = await read(request)
  const decoded = decodeRequest(body)

  if (Option.isNone(decoded)) return send(response, 400, { message: "That confirmation request is not valid." })

  const queued = await guard.queue.ask(decoded.value.approvalID, async () => {
    if (guard.closing()) return { refused: "The OpenBots app is closing, so nothing was approved." }

    // A record that does not match its fingerprint, or a dialog that cannot be shown, is a refusal:
    // the person is never asked to approve something the signature would not cover.
    return await ExtensionApprovalConfirmation.confirm(decoded.value).catch((error: Error) => ({
      refused: error.message || "This app could not show the confirmation.",
    }))
  })

  if (queued.kind === "limited") return send(response, 429, { code: "limited", message: queued.reason })

  const outcome = queued.value

  if ("refused" in outcome) return send(response, 409, { code: "refused", message: outcome.refused })

  if ("cancelled" in outcome) return send(response, 403, { code: "cancelled", message: "The operation was not approved." })

  return send(response, 200, outcome.answer)
}

/** Only a process on this machine may ask; the token alone is not enough if the socket is remote. */
function loopback(request: import("node:http").IncomingMessage) {
  const address = request.socket.remoteAddress

  return address === "127.0.0.1" || address === "::1" || address === "::ffff:127.0.0.1"
}

/** The token authorizes asking for the dialog; it is never enough to produce an answer. */
function authorized(request: import("node:http").IncomingMessage, token: string) {
  const header = request.headers.authorization
  const provided = Buffer.from(header?.startsWith("Bearer ") ? header.slice("Bearer ".length) : "")
  const expected = Buffer.from(token)

  return provided.length === expected.length && timingSafeEqual(provided, expected)
}

async function read(request: import("node:http").IncomingMessage) {
  return await new Promise<unknown>((resolve) => {
    const chunks: Buffer[] = []
    let size = 0
    request.on("data", (chunk: Buffer) => {
      size += chunk.byteLength

      if (size > bodyLimit) {
        request.destroy()

        return resolve(undefined)
      }

      chunks.push(chunk)
    })
    request.on("error", () => resolve(undefined))
    request.on("end", () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")))
      } catch {
        resolve(undefined)
      }
    })
  })
}

function send(response: import("node:http").ServerResponse, status: number, body: Reply) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
  response.end(JSON.stringify(body))
}
