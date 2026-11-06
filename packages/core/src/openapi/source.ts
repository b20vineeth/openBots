export * as OpenApiSource from "./source.js"

import { createHash } from "crypto"
import { lookup } from "node:dns/promises"
import { isIP } from "node:net"
import path from "node:path"
import { Effect, Schema } from "effect"
import type { OpenApi } from "@openbots/schema/openapi"

const DEFAULT_MAX_BYTES = 5 * 1024 * 1024
const DEFAULT_TIMEOUT_MS = 10_000
const MAX_REDIRECTS = 3
const MAX_NODES = 200_000

/** A specification that could not be loaded. The reason is safe to show: it never carries a URL, header or secret. */
export class LoadError extends Schema.TaggedError<LoadError>()("OpenApi.LoadError", {
  reason: Schema.String,
}) {
  override get message() {
    return this.reason
  }
}

export type Policy = {
  /** Trusts loopback only, for local development and tests. Private networks stay blocked. */
  readonly allowLoopback?: boolean
  readonly maxBytes?: number
  readonly timeoutMs?: number
}

export type Loaded = {
  readonly document: Record<string, unknown>
  readonly revision: string
}

/**
 * Loads a JSON or YAML document with the shared network guards but without assuming its protocol.
 * UTCP manuals and OpenAPI specifications both use it; each validates its own document shape.
 */
export const fetchDocument = (source: OpenApi.Source, policy: Policy = {}): Effect.Effect<Loaded, LoadError> =>
  Effect.tryPromise({
    try: () => readDocument(source, policy, false),
    catch: (cause) => new LoadError({ reason: describe(cause) }),
  })

export const load = (source: OpenApi.Source, policy: Policy = {}): Effect.Effect<Loaded, LoadError> =>
  Effect.tryPromise({
    try: () => readDocument(source, policy, true),
    catch: (cause) => new LoadError({ reason: describe(cause) }),
  })

/** Validates one destination the way discovery does, so a tool call cannot reach a blocked address. */
export const checkUrl = (raw: string, policy: Policy = {}): Effect.Effect<URL, LoadError> =>
  Effect.tryPromise({
    try: async () => {
      const url = parseUrl(raw)
      await assertAllowed(url, policy)
      return url
    },
    catch: (cause) => new LoadError({ reason: describe(cause) }),
  })

async function readDocument(source: OpenApi.Source, policy: Policy, openapi: boolean): Promise<Loaded> {
  const text = source.type === "file" ? await readFileText(source.path, policy) : await fetchText(source.url, policy)
  const document = parseDocument(text)
  if (openapi) assertDocument(document)
  return { document, revision: `sha256:${createHash("sha256").update(text).digest("hex")}` }
}

async function readFileText(specPath: string, policy: Policy): Promise<string> {
  if (!path.isAbsolute(specPath)) throw new Error("Specification path must be absolute.")
  if (specPath.includes("\0")) throw new Error("Specification path is not valid.")
  if (specPath.split(/[\\/]+/).includes("..")) {
    throw new Error("Specification path must not contain parent-directory segments.")
  }
  const file = Bun.file(specPath)
  if (!(await file.exists())) throw new Error("Specification file does not exist.")
  const limit = policy.maxBytes ?? DEFAULT_MAX_BYTES
  if (file.size > limit) throw new Error(`Specification exceeds ${limit} bytes.`)
  return file.text()
}

async function fetchText(raw: string, policy: Policy): Promise<string> {
  let url = parseUrl(raw)
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    await assertAllowed(url, policy)
    const response = await request(url, policy)
    if (REDIRECTS.has(response.status)) {
      const location = response.headers.get("location")
      if (location === null || location === "") throw new Error("Specification redirect is missing a location.")
      if (hop === MAX_REDIRECTS) throw new Error("Specification redirected too many times.")
      // Every hop is validated again, so a public URL cannot redirect into a blocked destination.
      url = parseUrl(new URL(location, url).toString())
      continue
    }
    if (!response.ok) throw new Error(`Specification request failed with HTTP ${response.status}.`)
    const media = (response.headers.get("content-type") ?? "").split(";")[0]?.trim().toLowerCase() ?? ""
    if (!allowedType(media)) throw new Error(`Unsupported specification content type '${media.slice(0, 64)}'.`)
    return readLimited(response, policy)
  }
  throw new Error("Specification redirected too many times.")
}

const REDIRECTS = new Set([301, 302, 303, 307, 308])

async function request(url: URL, policy: Policy) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), policy.timeoutMs ?? DEFAULT_TIMEOUT_MS)
  try {
    return await fetch(url, {
      redirect: "manual",
      signal: controller.signal,
      headers: { accept: "application/json, application/yaml, text/yaml, text/plain" },
    })
  } catch (cause) {
    if (controller.signal.aborted) throw new Error("Specification request timed out.")
    throw new Error("Specification could not be fetched.")
  } finally {
    clearTimeout(timer)
  }
}

export async function readLimited(response: Response, policy: Policy, subject = "Specification") {
  const limit = policy.maxBytes ?? DEFAULT_MAX_BYTES
  const declared = Number.parseInt(response.headers.get("content-length") ?? "", 10)
  if (Number.isSafeInteger(declared) && declared > limit) throw new Error(`${subject} exceeds ${limit} bytes.`)
  if (response.body === null) throw new Error(`${subject} response was empty.`)
  const reader = response.body.getReader()
  const chunks: Array<Uint8Array> = []
  let size = 0
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    size += value.byteLength
    if (size > limit) {
      await reader.cancel()
      throw new Error(`${subject} exceeds ${limit} bytes.`)
    }
    chunks.push(value)
  }
  return new TextDecoder().decode(Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))))
}

function parseUrl(raw: string): URL {
  let url: URL
  try {
    url = new URL(raw)
  } catch {
    throw new Error("Specification URL is not valid.")
  }
  if (url.username !== "" || url.password !== "") throw new Error("Specification URLs must not embed credentials.")
  return url
}

async function assertAllowed(url: URL, policy: Policy) {
  const loopback = policy.allowLoopback === true && url.protocol === "http:" && isLoopbackName(url.hostname)
  if (url.protocol !== "https:" && !loopback) throw new Error("Specification URLs must use https.")
  const host = url.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.$/, "")
  if (host === "") throw new Error("Specification URL has no host.")
  if (blockedName(host)) throw new Error("Specification URL targets a blocked network destination.")
  const addresses = isIP(host) === 0 ? await resolve(host) : [host]
  if (addresses.length === 0) throw new Error("Specification host did not resolve.")
  // Every resolved address is checked, so a hostname cannot answer with one public and one private address.
  for (const address of addresses) {
    if (blocked(address, policy)) throw new Error("Specification URL targets a blocked network destination.")
  }
}

async function resolve(host: string) {
  try {
    return (await lookup(host, { all: true, verbatim: true })).map((record) => record.address)
  } catch {
    throw new Error("Specification host could not be resolved.")
  }
}

function blockedName(host: string) {
  return (
    host === "localhost" ||
    host.endsWith(".localhost") ||
    host.endsWith(".local") ||
    host.endsWith(".internal") ||
    host.endsWith(".home.arpa")
  )
}

function isLoopbackName(hostname: string) {
  const host = hostname.replace(/^\[|\]$/g, "").toLowerCase()
  return host === "localhost" || host === "127.0.0.1" || host === "::1"
}

function blocked(address: string, policy: Policy): boolean {
  const family = isIP(address)
  if (family === 4) {
    const [a, b] = address.split(".").map(Number)
    if (a === undefined || b === undefined) return true
    if (a === 0 || a === 10) return true
    if (a === 127) return policy.allowLoopback !== true
    if (a === 100 && b >= 64 && b <= 127) return true
    if (a === 169 && b === 254) return true
    if (a === 172 && b >= 16 && b <= 31) return true
    if (a === 192 && b === 168) return true
    // Multicast, reserved and broadcast space.
    return a >= 224
  }
  if (family === 6) {
    const normalized = address.toLowerCase()
    if (normalized === "::1") return policy.allowLoopback !== true
    if (normalized === "::") return true
    const mapped = /^::ffff:(\d+\.\d+\.\d+\.\d+)$/.exec(normalized)
    if (mapped?.[1] !== undefined) return blocked(mapped[1], policy)
    if (normalized.startsWith("fc") || normalized.startsWith("fd")) return true
    if (/^fe[89ab]/.test(normalized)) return true
    return normalized.startsWith("ff")
  }
  return true
}

function allowedType(media: string) {
  if (media === "") return true
  return (
    media === "application/json" ||
    media === "application/yaml" ||
    media === "application/x-yaml" ||
    media === "text/yaml" ||
    media === "text/x-yaml" ||
    media === "text/plain" ||
    media === "application/octet-stream" ||
    media.endsWith("+json") ||
    media.endsWith("+yaml")
  )
}

function parseDocument(text: string): Record<string, unknown> {
  const trimmed = text.trim()
  if (trimmed === "") throw new Error("Specification document is empty.")
  let document: unknown
  if (trimmed.startsWith("{")) {
    try {
      document = JSON.parse(trimmed)
    } catch {
      throw new Error("Specification is not valid JSON.")
    }
  } else {
    document = parseYaml(text)
  }
  if (!isRecord(document)) throw new Error("Specification must be a JSON or YAML object.")
  return document
}

type YamlParser = { readonly parse: (text: string) => unknown }

function parseYaml(text: string) {
  // SAFETY: the runtime object is inspected once for the YAML parser Bun exposes; no other shape is trusted.
  const yaml = (globalThis as { Bun?: { YAML?: YamlParser } }).Bun?.YAML
  if (yaml === undefined) throw new Error("YAML specifications need a YAML parser, which this runtime does not provide.")
  try {
    return yaml.parse(text)
  } catch {
    throw new Error("Specification is not valid YAML.")
  }
}

function assertDocument(value: unknown): asserts value is Record<string, unknown> {
  if (!isRecord(value)) throw new Error("Specification must be a JSON or YAML object.")
  const version = typeof value.openapi === "string" ? value.openapi : undefined
  if (version === undefined)
    throw new Error("Specification has no 'openapi' version; only OpenAPI 3.0 and 3.1 documents are supported.")
  if (!/^3\.[01](\.|$)/.test(version))
    throw new Error(`Unsupported OpenAPI version '${version.slice(0, 12)}'; only 3.0 and 3.1 are supported.`)
  if (!isRecord(value.paths)) throw new Error("Specification has no 'paths' object.")
  assertReferences(value)
}

// The adapter resolves local pointers only, so an external reference would silently change the
// document's meaning or reach the network. Reject it before anything is registered.
function assertReferences(document: Record<string, unknown>) {
  const stack: Array<unknown> = [document]
  let nodes = 0
  while (stack.length > 0) {
    const current = stack.pop()
    nodes++
    if (nodes > MAX_NODES) throw new Error("Specification is too large to load safely.")
    if (Array.isArray(current)) {
      for (const item of current) stack.push(item)
      continue
    }
    if (!isRecord(current)) continue
    for (const [key, value] of Object.entries(current)) {
      if (key === "$ref" && typeof value === "string" && !value.startsWith("#/"))
        throw new Error("External $ref targets are not supported; bundle the specification into one document.")
      if (value !== null && typeof value === "object") stack.push(value)
    }
  }
}

export function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value)
}

function describe(cause: unknown) {
  if (cause instanceof LoadError) return cause.reason
  if (cause instanceof Error && cause.message !== "") return cause.message
  return "Specification could not be loaded."
}
