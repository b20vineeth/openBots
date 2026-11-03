export * as MarketplaceTypes from "./types.js"

import { Schema } from "effect"
import type { Marketplace } from "@openbots/schema/marketplace"

/**
 * Marketplace adapters never install anything: they read a registry, normalize what it publishes, and
 * say plainly when a field is missing. Installation stays disabled behind the permission gate, so a
 * registry's word is never enough to run a command.
 */

export type FetchResult = {
  readonly status: number
  readonly json?: unknown
  readonly text?: string
}

export type Fetcher = (input: {
  readonly url: string
  readonly headers?: Readonly<Record<string, string>>
  readonly signal?: AbortSignal
}) => Promise<FetchResult>

export type SearchInput = {
  readonly text?: string
  readonly limit?: number
  readonly cursor?: string
}

export type AdapterResult = {
  readonly entries: Marketplace.Entry[]
  readonly nextCursor?: string
}

export type Adapter = {
  readonly id: Marketplace.SourceKind
  readonly name: string
  readonly capabilities: Marketplace.Capabilities
  readonly search: (input: SearchInput, options: { readonly fetcher: Fetcher; readonly signal?: AbortSignal }) => Promise<AdapterResult>
  readonly detail?: (id: string, options: { readonly fetcher: Fetcher; readonly signal?: AbortSignal }) => Promise<Marketplace.Entry | undefined>
}

export type SourceErrorCode = Marketplace.SourceErrorCode

export class SourceError extends Error {
  constructor(
    readonly code: SourceErrorCode,
    message: string,
  ) {
    super(message)
    this.name = "SourceError"
  }
}

const defaultTimeout = 20_000

/** A bounded HTTP fetch: registries are untrusted input, so a response is size-limited and timed. */
export const httpFetcher: Fetcher = async (input) => {
  const response = await fetch(input.url, {
    headers: { accept: "application/json", ...input.headers },
    signal: input.signal ?? AbortSignal.timeout(defaultTimeout),
  })
  const text = await response.text()
  const json = text.length <= 4_000_000 ? parse(text) : undefined
  return { status: response.status, json, text }
}

export function requireOk(result: FetchResult, source: string) {
  if (result.status === 401 || result.status === 403)
    throw new SourceError("AUTHENTICATION_REQUIRED", `${source} requires an API key.`)
  if (result.status === 429) throw new SourceError("RATE_LIMITED", `${source} is rate limiting requests.`)
  if (result.status === 404) throw new SourceError("UNSUPPORTED", `${source} does not publish this endpoint.`)
  if (result.status >= 500) throw new SourceError("UNAVAILABLE", `${source} is unavailable (${result.status}).`)
  if (result.status < 200 || result.status >= 300) throw new SourceError("UNAVAILABLE", `${source} returned ${result.status}.`)
  if (result.json === undefined) throw new SourceError("INVALID_METADATA", `${source} returned a body that is not JSON.`)
}

/** Reads a JSON object at a dotted path; missing or wrongly shaped values are undefined, never guessed. */
export function at(value: unknown, path: string): unknown {
  return path.split(".").reduce<unknown>((current, key) => record(current)?.[key], value)
}

export function record(value: unknown): Record<string, unknown> | undefined {
  if (typeof value !== "object" || value === null || Array.isArray(value)) return undefined
  return value as Record<string, unknown>
}

export function list(value: unknown): unknown[] {
  return Array.isArray(value) ? value : []
}

export function string(value: unknown) {
  return typeof value === "string" && value.trim() ? value.trim() : undefined
}

/** A registry must be HTTPS; loopback and plain HTTP are refused unless explicitly allowed. */
export function sourceUrl(value: string, allowLocalNetwork = false) {
  const url = new URL(value)
  const local = url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]"
  if (url.username || url.password) throw new SourceError("UNSUPPORTED", "A registry URL must not contain credentials.")
  if (url.protocol !== "https:" && !(allowLocalNetwork && local && url.protocol === "http:"))
    throw new SourceError("UNSUPPORTED", "A registry URL must use HTTPS.")
  if (!allowLocalNetwork && local) throw new SourceError("UNSUPPORTED", "A registry URL must not target the local machine.")
  return url
}

const decodeJson = Schema.decodeUnknownOption(Schema.fromJsonString(Schema.Unknown))

function parse(text: string) {
  const decoded = decodeJson(text)
  return decoded._tag === "Some" ? decoded.value : undefined
}
