export * as ExtensionApprovalSurface from "./approval-surface"

import { app } from "electron"
import { Schema } from "effect"
import { randomBytes, timingSafeEqual } from "node:crypto"
import { createServer } from "node:http"
import { ExtensionApprovalConfirmation } from "./approval-confirmation"

/**
 * The approval surface the server can reach on loopback.
 *
 * A browser session, the CLI and the TUI cannot receive the renderer's IPC, so the server asks here
 * instead of deciding their answer itself. The person still reads the native confirmation and signs
 * it in this process; the token only lets a caller ask for that dialog, and every answer is verified
 * against the record the server issued. With no surface the server refuses the change.
 */

export const SURFACE_ENV = "OPENBOTS_APPROVAL_SURFACE"

export const TOKEN_ENV = "OPENBOTS_APPROVAL_SURFACE_TOKEN"

/** A request body larger than this is not a confirmation request. */
const bodyLimit = 8 * 1024

const Request = Schema.Struct({
  approvalID: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  decision: Schema.Literals(["approve", "deny"]),
  fingerprint: Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(256)),
  target: Schema.String.check(Schema.isMaxLength(2_000)),
})

const decodeRequest = Schema.decodeUnknownOption(Request)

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
  const server = createServer((request, response) => void handle(request, response, token))

  const started = await new Promise<Surface>((resolve) => {
    server.once("error", (error: Error) =>
      resolve({ url: "", token: "", reason: `The approval surface could not listen: ${error.message}` }),
    )
    server.listen(0, "127.0.0.1", () => {
      const address = server.address()

      if (address === null || typeof address === "string")
        return resolve({ url: "", token: "", reason: "The approval surface has no loopback address." })
      resolve({ url: `http://127.0.0.1:${address.port}`, token })
    })
  })

  if (!started.url) return started

  surface = started
  app.once("will-quit", () => {
    server.closeAllConnections()
    server.close()
  })

  return surface
}

async function handle(request: import("node:http").IncomingMessage, response: import("node:http").ServerResponse, token: string) {
  if (request.method !== "POST" || request.url !== "/approve") return send(response, 404, { message: "Not found." })

  if (!authorized(request, token)) return send(response, 401, { message: "Unauthorized." })
  const body = await read(request)
  const decoded = decodeRequest(body)

  if (decoded._tag === "None") return send(response, 400, { message: "That confirmation request is not valid." })

  const outcome = await ExtensionApprovalConfirmation.confirm(decoded.value).catch(() => undefined)

  if (outcome === undefined) return send(response, 503, { code: "unavailable", message: "This app could not show the confirmation." })

  if ("cancelled" in outcome) return send(response, 403, { code: "cancelled", message: "The operation was not approved." })

  return send(response, 200, outcome.answer)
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
        resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")) as unknown)
      } catch {
        resolve(undefined)
      }
    })
  })
}

function send(response: import("node:http").ServerResponse, status: number, body: unknown) {
  response.writeHead(status, { "content-type": "application/json", "cache-control": "no-store" })
  response.end(JSON.stringify(body))
}
