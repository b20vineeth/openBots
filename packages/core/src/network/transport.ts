export * as NetworkTransport from "./transport.js"

import { lookup } from "node:dns/promises"
import type { LookupFunction } from "node:net"
import { NetworkPolicy } from "./policy.js"

export interface ResolvedAddress {
  readonly address: string
  readonly family: number
}

/** Injected in tests so a resolution can be made to change between checks. */
export type Resolver = (hostname: string) => Promise<ReadonlyArray<ResolvedAddress>>

export interface RequestInput {
  readonly url: URL
  readonly method?: string
  readonly headers?: Readonly<Record<string, string>>
  readonly body?: Uint8Array
  readonly settings: NetworkPolicy.Settings
  readonly maxBytes: number
  readonly timeoutMs: number
  readonly maxRedirects?: number
  readonly resolve?: Resolver
}

export interface Response {
  readonly url: string
  readonly status: number
  readonly headers: Readonly<Record<string, string | undefined>>
  readonly body: Uint8Array
}

export class Blocked extends Error {
  readonly _tag = "NetworkBlocked"
  constructor(
    readonly reason: NetworkPolicy.ReasonCode,
    readonly destination: string,
    detail: string,
  ) {
    super(`network request blocked (${reason}): ${destination} — ${detail}`)
    this.name = "NetworkBlocked"
  }
}

const defaultResolve: Resolver = async (hostname) => lookup(hostname, { all: true, verbatim: true })

/** Credentials must not follow a redirect to a different origin. */
const CROSS_ORIGIN_HEADERS = new Set(["authorization", "cookie", "proxy-authorization"])

/**
 * Performs one request through a connection whose destination is the address this function
 * validated.
 *
 * The validation happens inside the socket's own `lookup`, so the address that was checked is the
 * address connected to: a name that resolves differently a moment later cannot move the connection,
 * because no second resolution is used. `fetch(url)` after a separate DNS check cannot make that
 * promise, which is why this does not use it.
 */
export async function request(input: RequestInput): Promise<Response> {
  const resolve = input.resolve ?? defaultResolve
  const maxRedirects = input.maxRedirects ?? 5
  let url = input.url
  let headers: Record<string, string> = { ...input.headers }
  let body = input.body
  let method = input.method ?? (body ? "POST" : "GET")

  for (let hop = 0; ; hop++) {
    const origin = url.origin
    const checked = NetworkPolicy.checkDestination({ url, settings: input.settings })
    if (checked?.effect === "deny") throw new Blocked(checked.reason, hostOf(url), checked.message)

    const response = await connect({
      url,
      method,
      headers,
      body,
      settings: input.settings,
      maxBytes: input.maxBytes,
      timeoutMs: input.timeoutMs,
      resolve,
    })

    const location = response.headers.location
    if (response.status < 300 || response.status >= 400 || !location) return response
    if (hop >= maxRedirects) throw new Blocked("unresolvable", url.hostname, "too many redirects")
    const next = new URL(location, url)
    // Downgrading the transport would carry a destination's trust into a weaker connection.
    if (url.protocol === "https:" && next.protocol !== "https:")
      throw new Blocked("unsupported_scheme", hostOf(next), "redirect downgraded to an insecure scheme")
    if (next.origin !== origin) {
      headers = Object.fromEntries(Object.entries(headers).filter(([name]) => !CROSS_ORIGIN_HEADERS.has(name.toLowerCase())))
    }
    // 303 and 302 turn a body POST into a GET; 307 and 308 keep the method but the body is gone.
    if (response.status === 303 || response.status === 302) {
      method = method === "HEAD" ? "HEAD" : "GET"
      body = undefined
    }
    url = next
  }
}

/** The URL host without IPv6 brackets, which is what resolution and address classification take. */
const hostOf = (url: URL) => url.hostname.replace(/^\[|\]$/g, "")

const connect = async (input: {
  url: URL
  method: string
  headers: Record<string, string>
  body?: Uint8Array
  settings: NetworkPolicy.Settings
  maxBytes: number
  timeoutMs: number
  resolve: Resolver
}) => {
  const host = hostOf(input.url)
  // Resolve and validate before the socket exists. Node skips the custom `lookup` for IP literals,
  // so an unchecked literal would otherwise reach the network without passing this boundary.
  const addresses = await validate(host, input.settings, input.resolve)
  // Imported at the point of use so the two modules' identically named `request` never collide.
  const nodeRequest = input.url.protocol === "https:" ? (await import("node:https")).request : (await import("node:http")).request
  return new Promise<Response>((resolve, reject) => {
    const boundLookup = ((_hostname: string, options: { all?: boolean }, callback: (...args: unknown[]) => void) => {
      if (options.all) return callback(null, addresses)
      callback(null, addresses[0]!.address, addresses[0]!.family)
    }) as unknown as LookupFunction

    const req = nodeRequest(
      {
        protocol: input.url.protocol,
        hostname: host,
        port: input.url.port || (input.url.protocol === "https:" ? 443 : 80),
        path: `${input.url.pathname}${input.url.search}`,
        method: input.method,
        headers: input.headers,
        lookup: boundLookup,
        // A pooled socket is keyed by host, not by the address that was validated for this request.
        agent: false,
      },
      (response) => {
        const headers: Record<string, string | undefined> = {}
        for (const [name, value] of Object.entries(response.headers)) {
          headers[name] = Array.isArray(value) ? value.join(", ") : value
        }
        const chunks: Buffer[] = []
        let size = 0
        let failure: Blocked | undefined
        response.on("data", (chunk: Buffer) => {
          size += chunk.byteLength
          if (size > input.maxBytes && !failure) {
            failure = new Blocked("unresolvable", host, "response exceeded the size limit")
            req.destroy(failure)
            return
          }
          if (!failure) chunks.push(chunk)
        })
        response.on("end", () => {
          if (failure) return reject(failure)
          resolve({
            url: input.url.href,
            status: response.statusCode ?? 0,
            headers,
            body: new Uint8Array(Buffer.concat(chunks)),
          })
        })
        response.on("error", reject)
      },
    )

    req.setTimeout(input.timeoutMs, () => req.destroy(new Error("request timed out")))
    req.on("error", (error) => reject(error))
    if (input.body) req.write(Buffer.from(input.body))
    req.end()
  })
}

/**
 * Resolves a name and refuses when any address is one the project may not reach. The returned
 * addresses are what the socket connects to.
 */
async function validate(hostname: string, settings: NetworkPolicy.Settings, resolve: Resolver) {
  const addresses = await resolve(hostname).catch(() => [])
  const decision = NetworkPolicy.checkAddresses({
    hostname,
    addresses: addresses.map((entry) => entry.address),
    settings,
  })
  if (decision.effect === "deny") throw new Blocked(decision.reason, hostname, decision.message)
  return addresses
}
