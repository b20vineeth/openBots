export * as SandboxChannel from "./channel.js"

import { Schema } from "effect"
import type { SandboxStream } from "../process/sandbox-stream.js"

/**
 * The typed request/response channel between the trusted host and an isolated worker process.
 *
 * The transport is the confined child's stdout and stdin, which carry no framing or authority of
 * their own: everything a worker sends is untrusted bytes. This module therefore decodes every reply
 * with a schema, correlates replies by request id, and bounds the message size, the number of
 * outstanding requests and each request's lifetime. A reply it cannot read is a protocol violation,
 * not something to skip: the channel fails every pending request and asks the session to stop.
 *
 * It deliberately exposes no host service. A worker can only answer the request types the caller
 * itself issued, so privileged application APIs are never reachable from the worker (the capability
 * broker that would mediate them is MP-WP05B).
 */

export const MAX_MESSAGE_BYTES = 64 * 1024
export const DEFAULT_TIMEOUT_MS = 10_000
export const MAX_CONCURRENT_REQUESTS = 16

/** What a worker may answer. `id` is the request it answers; nothing else is trusted. */
export const Reply = Schema.Union([
  Schema.Struct({ id: Schema.String, ok: Schema.Literal(true), result: Schema.optional(Schema.Unknown) }),
  Schema.Struct({
    id: Schema.String,
    ok: Schema.Literal(false),
    error: Schema.Struct({ code: Schema.String, message: Schema.String }),
  }),
])
export type Reply = typeof Reply.Type

const decodeReply = Schema.decodeUnknownOption(Reply)

export type Failure =
  | { readonly reason: "timeout"; readonly message: string }
  | { readonly reason: "malformed"; readonly message: string }
  | { readonly reason: "disconnected"; readonly message: string }
  | { readonly reason: "busy"; readonly message: string }
  | { readonly reason: "oversized"; readonly message: string }
  | { readonly reason: "remote"; readonly code: string; readonly message: string }

export type Result =
  | { readonly ok: true; readonly result: unknown }
  | { readonly ok: false; readonly error: Failure }

export interface Channel {
  readonly request: (
    type: string,
    payload?: unknown,
    options?: { readonly timeoutMs?: number },
  ) => Promise<Result>
  readonly pending: () => number
  readonly close: () => void
}

export function make(
  session: SandboxStream.Session,
  options: {
    readonly timeoutMs?: number
    readonly maxConcurrentRequests?: number
    readonly maxMessageBytes?: number
  } = {},
): Channel {
  const defaultTimeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
  const maxPending = options.maxConcurrentRequests ?? MAX_CONCURRENT_REQUESTS
  const maxMessageBytes = options.maxMessageBytes ?? MAX_MESSAGE_BYTES
  const inFlight = new Map<
    string,
    { readonly resolve: (result: Result) => void; readonly timer: ReturnType<typeof setTimeout> }
  >()
  let buffer = Buffer.alloc(0)
  let closed = false

  const failAll = (error: Failure) => {
    for (const [, entry] of inFlight) {
      clearTimeout(entry.timer)
      entry.resolve({ ok: false, error })
    }
    inFlight.clear()
  }

  const unsubscribe = session.subscribe((channel, data) => {
    if (channel !== "stdout" || closed) return
    buffer = Buffer.concat([buffer, Buffer.from(data)])
    while (true) {
      const index = buffer.indexOf(10)
      if (index === -1) break
      const text = buffer.subarray(0, index).toString("utf8").trim()
      buffer = buffer.subarray(index + 1)
      if (text.length === 0) continue
      receive(text)
    }
    if (buffer.length > maxMessageBytes) {
      // An unterminated reply larger than the contract allows: stop instead of buffering it.
      violate("A worker reply exceeded the channel's message size.")
    }
  })

  const violate = (message: string) => {
    if (closed) return
    closed = true
    unsubscribe()
    failAll({ reason: "malformed", message })
    session.cancel("CHANNEL_PROTOCOL_VIOLATION")
  }

  function receive(text: string) {
    const parsed = parse(text)
    if (parsed === undefined) {
      violate("A worker reply was not valid JSON.")
      return
    }
    const decoded = decodeReply(parsed)
    if (decoded._tag === "None") {
      violate("A worker reply did not match the channel schema.")
      return
    }
    const reply = decoded.value
    const entry = inFlight.get(reply.id)
    // An unmatched id is a reply to a request this channel never issued (or already settled). It is
    // dropped rather than routed anywhere: the id is the only correlation the wire has.
    if (!entry) return
    inFlight.delete(reply.id)
    clearTimeout(entry.timer)
    entry.resolve(
      reply.ok
        ? { ok: true, result: reply.result }
        : { ok: false, error: { reason: "remote", code: reply.error.code, message: reply.error.message } },
    )
  }

  void session.exited.then((exit) => {
    if (closed) return
    closed = true
    unsubscribe()
    failAll({ reason: "disconnected", message: `The worker exited (${exit.status}).` })
  })

  return {
    request: async (type, payload, requestOptions) => {
      if (closed) return { ok: false, error: { reason: "disconnected", message: "The channel is closed." } }
      if (type.trim().length === 0)
        return { ok: false, error: { reason: "malformed", message: "A request needs a type." } }
      if (inFlight.size >= maxPending)
        return {
          ok: false,
          error: { reason: "busy", message: `At most ${maxPending} requests may be outstanding.` },
        }
      const id = crypto.randomUUID()
      const encoded = JSON.stringify({ id, type, ...(payload === undefined ? {} : { payload }) })
      if (Buffer.byteLength(encoded, "utf8") > maxMessageBytes)
        return {
          ok: false,
          error: { reason: "oversized", message: `A request may not exceed ${maxMessageBytes} bytes.` },
        }
      const timeoutMs = requestOptions?.timeoutMs ?? defaultTimeoutMs
      return new Promise<Result>((resolve) => {
        const timer = setTimeout(() => {
          inFlight.delete(id)
          resolve({ ok: false, error: { reason: "timeout", message: `${type} timed out after ${timeoutMs}ms.` } })
        }, timeoutMs)
        inFlight.set(id, { resolve, timer })
        if (!session.write(Buffer.from(encoded + "\n", "utf8"))) {
          inFlight.delete(id)
          clearTimeout(timer)
          resolve({ ok: false, error: { reason: "disconnected", message: "The worker is not accepting input." } })
        }
      })
    },
    pending: () => inFlight.size,
    close: () => {
      if (closed) return
      closed = true
      unsubscribe()
      failAll({ reason: "disconnected", message: "The channel was closed." })
      session.cancel("CHANNEL_CLOSED")
    },
  }
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return undefined
  }
}
