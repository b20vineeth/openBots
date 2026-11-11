export * as ProviderHealth from "./provider-health.js"

import { ProviderHealth as Contract } from "@openbots/schema/provider-health"
import { Credential } from "@openbots/schema/credential"
import { Model } from "@openbots/schema/model"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Clock, Context, Duration, Effect, Layer, Option } from "effect"
import { Cli } from "./cli.js"
import { CliAgent } from "./cli-agent.js"
import { Integration } from "./integration.js"
import { ModelRouting } from "./model-routing.js"
import { Provider } from "./provider.js"

export const Status = Contract.Status
export type Status = Contract.Status
export const Info = Contract.Info
export type Info = Contract.Info

export const DEFAULT_TIMEOUT_MS = 4_000
export const DEFAULT_RETRIES = 1
export const DEFAULT_CACHE_TTL_MS = 60_000

type Fetcher = (input: string | URL | Request, init?: RequestInit) => Promise<Response>

type Probe = {
  readonly url: string
  readonly headers: Readonly<Record<string, string>>
}

type ProbeResolution =
  | { readonly type: "probe"; readonly probe: Probe }
  | { readonly type: "authentication"; readonly message: string }
  | { readonly type: "unsupported"; readonly message: string }

type Options = {
  readonly fetcher?: Fetcher
  readonly timeoutMs?: number
  readonly retries?: number
  readonly cacheTtlMs?: number
}

type CacheEntry = {
  readonly signature: string
  readonly checkedAt: number
  readonly info: Info
}

const defaults: Readonly<Record<string, string>> = {
  openai: "https://api.openai.com/v1",
  anthropic: "https://api.anthropic.com/v1",
  google: "https://generativelanguage.googleapis.com/v1beta",
  openrouter: "https://openrouter.ai/api/v1",
  ollama: "http://127.0.0.1:11434",
  lmstudio: "http://127.0.0.1:1234/v1",
  "lm-studio": "http://127.0.0.1:1234/v1",
  mistral: "https://api.mistral.ai/v1",
  groq: "https://api.groq.com/openai/v1",
  xai: "https://api.x.ai/v1",
  deepseek: "https://api.deepseek.com",
  together: "https://api.together.xyz/v1",
  togetherai: "https://api.together.xyz/v1",
  cerebras: "https://api.cerebras.ai/v1",
  fireworks: "https://api.fireworks.ai/inference/v1",
  deepinfra: "https://api.deepinfra.com/v1/openai",
}

const local = (url: string) => {
  try {
    const host = new URL(url).hostname
    return host === "localhost" || host === "127.0.0.1" || host === "::1" || host === "0.0.0.0"
  } catch {
    return false
  }
}

const setting = (provider: Pick<Provider.Info, "settings">, name: string) => {
  const value = provider.settings?.[name]
  return typeof value === "string" && value.trim() ? value.trim() : undefined
}

/** A configured endpoint wins over the known default; custom OpenAI-compatible providers require one. */
export function endpoint(provider: Pick<Provider.Info, "id" | "package" | "settings">) {
  const configured = readEndpoint(provider)
  if (configured) return configured
  return defaults[provider.id]
}

function readEndpoint(provider: Pick<Provider.Info, "settings">) {
  for (const name of ["baseURL", "baseUrl", "endpoint"]) {
    const value = provider.settings?.[name]
    if (typeof value === "string" && value.trim()) return value.trim().replace(/\/+$/, "")
  }
  return undefined
}

function token(credential: Credential.Value | undefined) {
  if (!credential) return undefined
  if (credential.type === "key") return credential.key
  if (credential.type === "oauth") return credential.access
  return undefined
}

/** Builds a lightweight authenticated request. Credentials are only read to form the header. */
export function probe(
  provider: Pick<Provider.Info, "id" | "package" | "settings">,
  credential: Credential.Value | undefined,
): ProbeResolution {
  const base = endpoint(provider)
  const key = token(credential)
  const packageName = Provider.packageName(provider.package) ?? ""
  const id = provider.id

  if (id === "openai" && setting(provider, "baseURL")?.includes("chatgpt.com/backend-api")) {
    return { type: "unsupported", message: "This account uses the ChatGPT backend, which has no model-list probe." }
  }

  if (!base) {
    return key
      ? { type: "authentication", message: "The provider has a credential but no endpoint to verify." }
      : { type: "unsupported", message: "No endpoint is configured for this provider." }
  }

  const path =
    id === "ollama"
      ? "/api/tags"
      : id === "openrouter"
        ? "/key"
        : id === "google" || packageName === "@openbots/ai/providers/google"
          ? "/models"
          : "/models"

  if (!key && id === "openrouter")
    return { type: "authentication", message: "Connect an OpenRouter API key or account to verify this provider." }

  if (!key && !local(base) && (id === "openai" || id === "anthropic" || id === "google" || id === "mistral"))
    return { type: "authentication", message: "Connect this provider to verify its authentication." }

  if (!base.match(/^https?:\/\//))
    return { type: "unsupported", message: "The provider endpoint is not an HTTP URL." }

  const headers: Record<string, string> = { accept: "application/json" }
  if (key) {
    if (id === "anthropic" || packageName.includes("anthropic")) {
      headers["x-api-key"] = key
      headers["anthropic-version"] = "2023-06-01"
    } else if (id === "google" || packageName.includes("google")) {
      headers["x-goog-api-key"] = key
    } else if (id === "azure" || packageName.includes("azure")) {
      headers["api-key"] = key
    } else {
      headers.authorization = `Bearer ${key}`
    }
  }

  return { type: "probe", probe: { url: `${base}${path}`, headers } }
}

export function classify(status: number): { readonly status: Status; readonly message: string } {
  if (status >= 200 && status < 300) return { status: "available", message: "Authenticated request succeeded." }
  if (status === 401 || status === 403)
    return { status: "authentication_required", message: "The provider rejected the credential." }
  if (status === 429) return { status: "available", message: "The provider is reachable but rate limited." }
  if (status === 404) return { status: "unavailable", message: "The provider's probe endpoint was not found." }
  if (status >= 500) return { status: "unavailable", message: `The provider returned HTTP ${status}.` }
  return { status: "unknown", message: `The provider returned HTTP ${status}.` }
}

const failure = (cause: unknown): { status: Status; message: string } => {
  const name = cause instanceof Error ? cause.name : ""
  if (name === "TimeoutError" || name === "AbortError")
    return { status: "unavailable", message: "The provider did not respond before the timeout." }
  return { status: "unavailable", message: "The provider could not be reached." }
}

/**
 * Health is deliberately separate from `Provider.available`: a connection can be configured while the
 * provider is unreachable, rate limited, or missing a valid credential. This cache is process-local and
 * expires quickly so a settings visit cannot spend provider credits on every render.
 */
export const make = (options: Options = {}) =>
  Layer.effect(
    Service,
    Effect.gen(function* () {
      const providers = yield* Provider.Service
      const integrations = yield* Integration.Service
      const fetcher = options.fetcher ?? globalThis.fetch
      const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS
      const retries = options.retries ?? DEFAULT_RETRIES
      const cacheTtlMs = options.cacheTtlMs ?? DEFAULT_CACHE_TTL_MS
      const cache = new Map<string, CacheEntry>()

      const cliInfo = (provider: Provider.Info) => Effect.gen(function* () {
        if (provider.package !== CliAgent.PACKAGE) return undefined
        const id = setting(provider, "cli")
        if (!id) return undefined
        const service = Option.getOrUndefined(yield* Effect.serviceOption(Cli.Service))
        if (!service) return undefined
        return (yield* service.list()).find((entry) => entry.id === id)
      })

      const check = (provider: Provider.Info): Effect.Effect<Info> =>
        Effect.gen(function* () {
          const now = yield* Clock.currentTimeMillis
          if (provider.activation === "disabled") {
            return Info.make({
              providerID: provider.id,
              status: "configured",
              checkedAt: now,
              message: "This provider is disabled; health was not checked.",
              verified: false,
            })
          }

          const cliStatus = yield* cliInfo(provider)
          if (cliStatus) {
            const status: Status =
              cliStatus.status === "connected"
                ? "available"
                : cliStatus.status === "not_authenticated" || cliStatus.status === "expired"
                  ? "authentication_required"
                  : cliStatus.status === "not_installed" || cliStatus.status === "error"
                    ? "unavailable"
                    : "unknown"
            return Info.make({
              providerID: provider.id,
              status,
              checkedAt: now,
              message:
                status === "available"
                  ? "The provider CLI reports an active session."
                  : status === "authentication_required"
                    ? "The provider CLI needs a sign-in."
                    : status === "unavailable"
                      ? "The provider CLI is not available."
                      : "The provider CLI's authentication status is unverified.",
              verified: status !== "unknown",
            })
          }

          const integrationID = provider.integrationID ?? Integration.ID.make(provider.id)
          const integration = yield* integrations.get(integrationID)
          const connection = integration?.connections[0]
          if (connection?.status?.status === "needs_auth") {
            return Info.make({
              providerID: provider.id,
              status: "authentication_required",
              checkedAt: now,
              message: connection.status.message || "The provider connection needs to be re-authenticated.",
              verified: true,
            })
          }

          const credential = connection
            ? yield* integrations.connection.resolve(connection).pipe(Effect.orElseSucceed(() => undefined))
            : undefined

          const resolution = probe(provider, credential)
          if (resolution.type === "authentication") {
            return Info.make({
              providerID: provider.id,
              status: "authentication_required",
              checkedAt: now,
              message: resolution.message,
              verified: false,
            })
          }
          if (resolution.type === "unsupported") {
            return Info.make({
              providerID: provider.id,
              status: "configured",
              checkedAt: now,
              message: resolution.message,
              verified: false,
            })
          }

          const started = yield* Clock.currentTimeMillis
          const result = yield* Effect.gen(function* () {
            let last: { status: Status; message: string } | undefined
            for (let attempt = 0; attempt <= retries; attempt += 1) {
              const response = yield* Effect.tryPromise({
                try: async (signal) => {
                  const response = await fetcher(resolution.probe.url, {
                    method: "GET",
                    headers: resolution.probe.headers,
                    signal: AbortSignal.any([signal, AbortSignal.timeout(timeoutMs)]),
                  })
                  // Do not retain provider response bodies; status is all this probe needs.
                  await response.body?.cancel().catch(() => undefined)
                  return response.status
                },
                catch: (cause) => cause,
              }).pipe(Effect.exit)

              if (response._tag === "Failure") {
                last = failure(response.cause)
                if (attempt < retries) yield* Effect.sleep(Duration.millis(250 * (attempt + 1)))
                continue
              }
              last = classify(response.value)
              if ((response.value >= 500 || response.value === 429) && attempt < retries) {
                yield* Effect.sleep(Duration.millis(250 * (attempt + 1)))
                continue
              }
              break
            }
            return last ?? { status: "unknown" as const, message: "No probe result was produced." }
          })
          const checkedAt = yield* Clock.currentTimeMillis
          return Info.make({
            providerID: provider.id,
            status: result.status,
            checkedAt,
            message: result.message,
            latencyMs: Math.max(0, checkedAt - started),
            verified: true,
          })
        })

      const signatureFor = (provider: Provider.Info) =>
        Effect.gen(function* () {
          const integrationID = provider.integrationID ?? Integration.ID.make(provider.id)
          const integration = yield* integrations.get(integrationID)
          return JSON.stringify([
            provider.id,
            provider.activation,
            provider.package,
            provider.settings?.baseURL ?? provider.settings?.baseUrl ?? provider.settings?.endpoint ?? "",
            integration?.connections.map((connection) => `${connection.type}:${connection.type === "credential" ? connection.id : connection.name}`),
          ])
        })

      const current = (provider: Provider.Info) =>
        Effect.gen(function* () {
          const signature = yield* signatureFor(provider)
          const cached = cache.get(provider.id)
          const now = yield* Clock.currentTimeMillis
          if (cached && cached.signature === signature && now - cached.checkedAt < cacheTtlMs) return cached.info
          const info = yield* check(provider)
          cache.set(provider.id, { signature, checkedAt: now, info })
          return info
        })

      const list = Effect.fn("ProviderHealth.list")(function* () {
        const snapshot = yield* providers.snapshot()
        const entries = Array.from(snapshot.records.values(), (record) => record.provider)
        return yield* Effect.forEach(entries, current, { concurrency: 4 })
      })

      const routing = Effect.fn("ProviderHealth.routing")(function* (models: ReadonlyArray<Model.Info>) {
        const snapshot = yield* providers.snapshot()
        const entries = new Map(Array.from(snapshot.records.values(), (record) => [record.provider.id, cache.get(record.provider.id)?.info]))
        const result: Record<string, ModelRouting.Health> = {}
        for (const model of models) {
          const info = entries.get(model.providerID)
          if (!info) continue
          if (info.status === "unavailable" || info.status === "authentication_required")
            result[ModelRouting.healthKey({ id: model.id, providerID: model.providerID })] = { circuitOpen: true }
        }
        return result
      })

      return Service.of({ list, routing })
    }),
  )

export interface Interface {
  /** Checks every configured provider, using the cache when it is fresh. */
  readonly list: () => Effect.Effect<ReadonlyArray<Info>>
  /** Exposes only already-cached failures to routing; it never starts a probe. */
  readonly routing: (models: ReadonlyArray<Model.Info>) => Effect.Effect<ModelRouting.HealthMap>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/ProviderHealth") {}

export const layer = make()

export const node = makeLocationNode({
  service: Service,
  layer,
  deps: [Provider.node, Integration.node],
})
