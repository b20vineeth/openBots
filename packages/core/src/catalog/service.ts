export * as CatalogService from "./service.js"

import { createHash, randomUUID } from "node:crypto"
import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises"
import path from "node:path"
import { Context, Effect, Layer, Option, Schema } from "effect"
import { Catalog } from "@openbots/schema/catalog"
import { Global } from "@openbots/util/global"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { SourceError, sourceUrl } from "../marketplace/types.js"
import { evaluate } from "./compatibility.js"

/**
 * A catalog is untrusted external data: it is fetched, schema-checked and stored, never cloned,
 * installed or executed. Nothing here talks to an extension repository.
 */

export const official = {
  id: "openbots-marketplace",
  name: "OpenBots Marketplace",
  url: "https://raw.githubusercontent.com/b20vineeth/openbots-marketplace/main/catalog.json",
} as const

const defaults = {
  timeoutMs: 20_000,
  maxBytes: 4_000_000,
  staleAfterMs: 24 * 60 * 60 * 1_000,
  snapshot: "catalog.json",
} as const

export class Failure extends Schema.TaggedError<Failure>()("Catalog.Failure", {
  code: Catalog.ErrorCode,
  message: Schema.String,
  detail: Schema.optional(Schema.String),
}) {}

export type FetchResponse = {
  readonly status: number
  readonly text?: string
  readonly etag?: string
}

/** Kept injectable so tests never reach the network and can express timeouts and 304s exactly. */
export type Fetch = (input: { readonly url: string; readonly etag?: string }) => Promise<FetchResponse>

export type Source = { readonly id: string; readonly name: string; readonly url: string }

export type Options = {
  readonly directory: string
  readonly source?: Source
  readonly fetch?: Fetch
  readonly now?: () => number
  readonly timeoutMs?: number
  readonly maxBytes?: number
  readonly staleAfterMs?: number
}

export type Input = {
  /** The running OpenBots version. Without it, compatibility is reported as unknown. */
  readonly version?: string
  readonly platform?: string
}

export interface Interface {
  readonly read: (input?: Input) => Effect.Effect<Catalog.View>
  /** A failed attempt is reported in `state.error`; the previous snapshot is still returned. */
  readonly refresh: (input?: Input) => Effect.Effect<Catalog.View>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/Catalog") {}

type Snapshot = {
  readonly source: Source
  readonly etag?: string
  readonly digest: string
  readonly fetchedAt: number
  readonly lastAttempt: number
  readonly document: Catalog.Document
}

const SnapshotDocument = Schema.Struct({
  source: Schema.Struct({ id: Schema.String, name: Schema.String, url: Schema.String }),
  etag: Schema.String.pipe(Schema.optional),
  digest: Schema.String,
  fetchedAt: Schema.Number,
  lastAttempt: Schema.Number,
  document: Catalog.Document,
})

const decodeSnapshot = Schema.decodeUnknownOption(Schema.fromJsonString(SnapshotDocument), {
  onExcessProperty: "error",
})
// The marketplace validator rejects undeclared properties, so a client that ignored them would
// accept documents the catalog itself calls invalid.
const decodeDocument = Schema.decodeUnknownOption(Schema.fromJsonString(Catalog.Document), {
  onExcessProperty: "error",
})

const failure = (code: Catalog.ErrorCode, message: string, detail?: string) =>
  new Failure({ code, message, ...(detail === undefined ? {} : { detail }) })

export function createCatalog(options: Options): Interface {
  const source = options.source ?? official
  const now = options.now ?? Date.now
  const timeoutMs = options.timeoutMs ?? defaults.timeoutMs
  const maxBytes = options.maxBytes ?? defaults.maxBytes
  const staleAfterMs = options.staleAfterMs ?? defaults.staleAfterMs
  const file = path.join(options.directory, defaults.snapshot)
  const fetcher = options.fetch ?? httpFetch({ timeoutMs, maxBytes })
  const inflight = new Map<string, Promise<Catalog.View>>()

  const read = (input: Input = {}): Effect.Effect<Catalog.View> =>
    Effect.promise(async () => {
      const loaded = await load(file, source)
      return view(loaded.snapshot, {
        source,
        validation: loaded.validation,
        input,
        now: now(),
        staleAfterMs,
      })
    })

  const refresh = (input: Input = {}): Effect.Effect<Catalog.View> =>
    Effect.promise(async () => {
      // Concurrent refreshes share one request, so a badge and a button cannot fetch twice.
      const running = inflight.get(source.url)
      if (running) return await running
      const started = perform(input).finally(() => inflight.delete(source.url))
      inflight.set(source.url, started)
      return await started
    })

  const perform = async (input: Input): Promise<Catalog.View> => {
    const loaded = await load(file, source)
    const previous = loaded.snapshot
    const attemptedAt = now()

    try {
      const checked = validateSource(source.url)
      const response = await fetcher({ url: checked, ...(previous?.etag ? { etag: previous.etag } : {}) })

      if (response.status === 304) {
        // Nothing changed upstream: the stored document stays authoritative.
        const unchanged = previous
          ? { ...previous, lastAttempt: attemptedAt, ...(response.etag ? { etag: response.etag } : {}) }
          : undefined
        if (unchanged) await save(file, unchanged)
        return view(unchanged, {
          source,
          validation: unchanged ? "valid" : "absent",
          input,
          now: attemptedAt,
          staleAfterMs,
        })
      }

      if (response.status < 200 || response.status >= 300) throw statusFailure(response.status)

      const text = response.text ?? ""
      if (Buffer.byteLength(text) > maxBytes) {
        throw failure("RESPONSE_TOO_LARGE", `The catalog is larger than ${maxBytes} bytes.`)
      }

      const document = decode(text)
      const snapshot: Snapshot = {
        source,
        ...(response.etag ? { etag: response.etag } : {}),
        digest: digest(document),
        fetchedAt: attemptedAt,
        lastAttempt: attemptedAt,
        document,
      }
      // Only a fully validated document replaces the stored one, and only by an atomic rename.
      await save(file, snapshot)
      return view(snapshot, { source, validation: "valid", input, now: attemptedAt, staleAfterMs })
    } catch (error) {
      const reported = toFailure(error)
      // The previous valid snapshot is retained; only its attempt time is refreshed.
      const retained = previous ? { ...previous, lastAttempt: attemptedAt } : undefined
      if (retained) await save(file, retained).catch(() => undefined)
      return view(retained, {
        source,
        validation: previous ? "valid" : loaded.validation,
        input,
        now: attemptedAt,
        staleAfterMs,
        error: reported,
        failed: true,
        attemptAt: attemptedAt,
      })
    }
  }

  return { read, refresh }
}

async function load(file: string, source: Source): Promise<{
  readonly snapshot?: Snapshot
  readonly validation: Catalog.Validation
  readonly detail?: string
}> {
  const text = await readFile(file, "utf8").catch(() => undefined)
  if (text === undefined) return { validation: "absent" }
  const decoded = decodeSnapshot(text)
  if (Option.isNone(decoded)) return { validation: "invalid", detail: "The stored catalog snapshot is unreadable." }
  // A snapshot from another source must not be shown as this source's catalog.
  if (decoded.value.source.url !== source.url) {
    return { validation: "invalid", detail: "The stored catalog snapshot belongs to another source." }
  }
  return { validation: "valid", snapshot: decoded.value }
}

async function save(file: string, snapshot: Snapshot) {
  await mkdir(path.dirname(file), { recursive: true })
  const temporary = `${file}.${randomUUID()}.tmp`
  try {
    await writeFile(temporary, JSON.stringify(snapshot, null, 2))
    await rename(temporary, file)
  } catch (error) {
    await rm(temporary, { force: true }).catch(() => undefined)
    throw error
  }
}

function view(
  snapshot: Snapshot | undefined,
  input: {
    readonly source: Source
    readonly validation: Catalog.Validation
    readonly error?: Failure
    readonly failed?: boolean
    readonly attemptAt?: number
    readonly input: Input
    readonly now: number
    readonly staleAfterMs: number
  },
): Catalog.View {
  const state: Catalog.State = {
    present: snapshot !== undefined,
    stale: snapshot ? input.now - snapshot.fetchedAt > input.staleAfterMs : false,
    offline: snapshot !== undefined && input.failed === true,
    validation: input.validation,
    ...(snapshot ? { lastSuccessfulRefresh: snapshot.fetchedAt, lastAttempt: snapshot.lastAttempt } : {}),
    ...(snapshot?.etag ? { etag: snapshot.etag } : {}),
    ...(snapshot ? { contentDigest: snapshot.digest } : {}),
    ...(input.error
      ? {
          error: {
            code: input.error.code,
            message: input.error.message,
            ...(input.error.detail ? { detail: input.error.detail } : {}),
          },
        }
      : {}),
    ...(snapshot || input.attemptAt === undefined ? {} : { lastAttempt: input.attemptAt }),
  }
  return {
    source: { ...input.source, official: input.source.url === official.url },
    ...(snapshot
      ? {
          schemaVersion: snapshot.document.schemaVersion,
          catalogVersion: snapshot.document.catalogVersion,
          generatedAt: snapshot.document.generatedAt,
        }
      : {}),
    entries: (snapshot?.document.extensions ?? []).map((entry) => ({
      entry,
      ...evaluate(entry, { ...(input.input.version ? { version: input.input.version } : {}), ...(input.input.platform ? { platform: input.input.platform } : {}) }),
    })),
    state,
    trust: "schema-only",
  }
}

function decode(text: string): Catalog.Document {
  const decoded = decodeDocument(text)
  if (Option.isNone(decoded)) {
    throw failure("INVALID_CATALOG", "The catalog does not match the published catalog schema.")
  }
  const ids = new Set<string>()
  for (const extension of decoded.value.extensions) {
    if (ids.has(extension.id)) throw failure("DUPLICATE_IDENTITY", `The catalog lists ${extension.id} more than once.`)
    ids.add(extension.id)
  }
  return decoded.value
}

function validateSource(url: string) {
  try {
    return sourceUrl(url).href
  } catch (error) {
    throw failure("INVALID_SOURCE", error instanceof Error ? error.message : "The catalog source is not a valid HTTPS URL.")
  }
}

function statusFailure(status: number) {
  if (status === 401 || status === 403) return failure("HTTP_ERROR", "The catalog source refused the request.")
  if (status === 404) return failure("HTTP_ERROR", "The catalog was not found at the configured source.")
  if (status >= 500) return failure("UNAVAILABLE", `The catalog source is unavailable (${status}).`)
  return failure("HTTP_ERROR", `The catalog source returned ${status}.`)
}

function toFailure(error: unknown): Failure {
  if (error instanceof Failure) return error
  if (error instanceof SourceError) {
    const codes: Record<string, Catalog.ErrorCode> = {
      INVALID_METADATA: "INVALID_CATALOG",
      RATE_LIMITED: "UNAVAILABLE",
      UNAVAILABLE: "UNAVAILABLE",
      UNSUPPORTED: "INVALID_SOURCE",
      AUTHENTICATION_REQUIRED: "HTTP_ERROR",
      CANCELLED: "UNAVAILABLE",
    }
    return failure(codes[error.code] ?? "UNAVAILABLE", error.message)
  }
  if (error instanceof Error && (error.name === "TimeoutError" || error.name === "AbortError")) {
    return failure("TIMEOUT", "The catalog source did not answer in time.")
  }
  return failure("UNAVAILABLE", "The catalog could not be refreshed.")
}

function digest(document: Catalog.Document) {
  return `sha256:${createHash("sha256").update(canonical(document)).digest("hex")}`
}

/** Stable key order, so the digest identifies the content rather than the serialization. */
function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(",")}]`
  if (value && typeof value === "object") {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([left], [right]) => left.localeCompare(right))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonical(item)}`)
    return `{${entries.join(",")}}`
  }
  return JSON.stringify(value)
}

/** Bounded, time-limited fetch: a redirect may not leave the validated origin. */
export function httpFetch(input: { readonly timeoutMs: number; readonly maxBytes: number }): Fetch {
  return async (request) => {
    const response = await fetch(request.url, {
      headers: { accept: "application/json", ...(request.etag ? { "if-none-match": request.etag } : {}) },
      redirect: "follow",
      signal: AbortSignal.timeout(input.timeoutMs),
    })
    const resolved = new URL(response.url || request.url)
    if (resolved.origin !== new URL(request.url).origin) {
      throw failure("INVALID_SOURCE", "The catalog source redirected to another origin.")
    }
    if (response.status === 304) return { status: 304, ...(response.headers.get("etag") ? { etag: response.headers.get("etag")! } : {}) }
    return {
      status: response.status,
      text: await boundedText(response, input.maxBytes),
      ...(response.headers.get("etag") ? { etag: response.headers.get("etag")! } : {}),
    }
  }
}

async function boundedText(response: Response, maxBytes: number) {
  if (!response.body) return ""
  const reader = response.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  for (;;) {
    const { done, value } = await reader.read()
    if (done) break
    total += value.byteLength
    if (total > maxBytes) {
      await reader.cancel().catch(() => undefined)
      throw failure("RESPONSE_TOO_LARGE", `The catalog is larger than ${maxBytes} bytes.`)
    }
    chunks.push(value)
  }
  return Buffer.concat(chunks.map((chunk) => Buffer.from(chunk))).toString("utf8")
}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const global = yield* Global.Service
    const configured = process.env.OPENBOTS_MARKETPLACE_CATALOG_URL
    const catalog = createCatalog({
      directory: path.join(global.data, "marketplace"),
      ...(configured ? { source: { ...official, url: configured } } : {}),
    })
    return Service.of(catalog)
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Global.node] })
