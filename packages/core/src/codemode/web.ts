export * as CodeModeWeb from "./web.js"

import { Extension } from "@openbots/codemode"
import { isRecord } from "@openbots/ai/utils/record"
import { NetworkPolicy } from "../network/policy.js"
import { NetworkTransport } from "../network/transport.js"

const TIMEOUT_MS = 30_000
const MAX_BYTES = 10 * 1024 * 1024
const CLOCK = { 200: "OK", 201: "Created", 202: "Accepted", 204: "No Content", 301: "Moved Permanently", 302: "Found", 303: "See Other", 304: "Not Modified", 307: "Temporary Redirect", 308: "Permanent Redirect", 400: "Bad Request", 401: "Unauthorized", 403: "Forbidden", 404: "Not Found", 405: "Method Not Allowed", 409: "Conflict", 422: "Unprocessable Content", 429: "Too Many Requests", 500: "Internal Server Error", 502: "Bad Gateway", 503: "Service Unavailable", 504: "Gateway Timeout" }

type Init = {
  readonly method?: string
  readonly headers?: Record<string, string> | Array<[string, string]>
  readonly body?: string | Uint8Array<ArrayBuffer> | URLSearchParams
}

const headersOf = (init: Init): Record<string, string> =>
  Array.isArray(init.headers) ? Object.fromEntries(init.headers) : { ...init.headers }

const bodyOf = (init: Init) => {
  if (init.body === undefined) return undefined
  if (init.body instanceof URLSearchParams) return new TextEncoder().encode(init.body.toString())
  if (typeof init.body === "string") return new TextEncoder().encode(init.body)
  return new Uint8Array(init.body)
}

/**
 * The Code Mode `fetch` global. Scripts run model-authored code, so their requests go through the
 * validated transport: the connection is bound to the address the policy checked, and each redirect
 * hop is validated again. The default project policy allows public HTTPS destinations only.
 */
const fetch = async (input: string | URL, init: Init = {}) => {
  const url = URL.parse(String(input))
  if (url?.protocol === "file:") throw new Error("fetch cannot be used for filesystem access.")
  if (!url) throw new Error("fetch requires an absolute http:// or https:// URL.")
  const headers = headersOf(init)
  const response = await NetworkTransport.request({
    url,
    method: init.method,
    headers: init.body instanceof URLSearchParams && !headers["content-type"] && !headers["Content-Type"] ? { ...headers, "content-type": "application/x-www-form-urlencoded" } : headers,
    body: bodyOf(init),
    settings: NetworkPolicy.DEFAULT,
    maxBytes: MAX_BYTES,
    timeoutMs: TIMEOUT_MS,
  })
  const text = () => new TextDecoder().decode(response.body)
  return {
    url: response.url,
    status: response.status,
    statusText: CLOCK[response.status as keyof typeof CLOCK] ?? "",
    ok: response.status >= 200 && response.status < 300,
    redirected: response.url !== url.href,
    headers: {
      get: (name: string) => response.headers[name.toLowerCase()] ?? null,
      has: (name: string) => name.toLowerCase() in response.headers,
      entries: () => Object.entries(response.headers),
    },
    text: async () => text(),
    json: async () => JSON.parse(text()),
    bytes: async () => response.body,
  }
}

export const extension = Extension.make({ name: "web", globals: { fetch } })

/** What to show for a fetch call: its method and URL. */
export const display = (args: ReadonlyArray<unknown>) => {
  const [input, init] = args
  const method = isRecord(init) && typeof init.method === "string" ? init.method.toUpperCase() : "GET"
  return { method, url: String(input) }
}
