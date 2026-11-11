import { expect } from "bun:test"
import { Credential } from "@openbots/schema/credential"
import { Model } from "@openbots/schema/model"
import { Integration } from "@openbots/core/integration"
import { Provider } from "@openbots/core/provider"
import { ProviderHealth } from "@openbots/core/provider-health"
import { Effect, Layer } from "effect"
import { testEffect } from "./lib/effect"

const provider = (id: string, packageName: string, baseURL?: string) =>
  Provider.Info.make({
    id: Provider.ID.make(id),
    name: id,
    activation: "enabled",
    package: packageName,
    ...(baseURL === undefined ? {} : { settings: { baseURL } }),
  })

const key = Credential.Key.make({ type: "key", key: "secret-value" })

function request(value: ReturnType<typeof ProviderHealth.probe>) {
  if (value.type !== "probe") throw new Error(`expected probe, got ${value.type}`)
  return value.probe
}

const ollama = provider("ollama", "@openbots/ai/providers/ollama", "http://127.0.0.1:11434")

function layerFor(input: Provider.Info, fetcher: (input: string | URL | Request, init?: RequestInit) => Promise<Response>) {
  return ProviderHealth.make({ fetcher, retries: 0, timeoutMs: 100 }).pipe(
    Layer.provide(
      Layer.mergeAll(
        Layer.mock(Provider.Service, {
          snapshot: () =>
            Effect.succeed({
              records: new Map([[input.id, { provider: input, models: new Map() }]]),
              available: [],
              providers: [input],
            }),
        }),
        Layer.mock(Integration.Service, {
          revision: () => 0,
          get: () => Effect.undefined,
          connection: {
            active: () => Effect.undefined,
            resolve: () => Effect.die("unused"),
            key: () => Effect.die("unused"),
            external: () => Effect.die("unused"),
            activate: () => Effect.die("unused"),
            update: () => Effect.die("unused"),
            remove: () => Effect.die("unused"),
            status: () => Effect.die("unused"),
          },
          oauth: {
            connect: () => Effect.die("unused"),
            status: () => Effect.die("unused"),
            complete: () => Effect.die("unused"),
            cancel: () => Effect.die("unused"),
          },
          command: {
            connect: () => Effect.die("unused"),
            status: () => Effect.die("unused"),
            cancel: () => Effect.die("unused"),
          },
        }),
      ),
    ),
  )
}

let cacheCalls = 0
const cacheIt = testEffect(
  layerFor(ollama, async () => {
    cacheCalls += 1
    return new Response(null, { status: 200 })
  }),
)

cacheIt.effect("checks once, then serves the cached result", () =>
  Effect.gen(function* () {
    const health = yield* ProviderHealth.Service
    expect(yield* health.list()).toMatchObject([{ providerID: "ollama", status: "available", verified: true }])
    expect(yield* health.list()).toMatchObject([{ providerID: "ollama", status: "available" }])
    expect(cacheCalls).toBe(1)
  }),
)

const failingIt = testEffect(
  layerFor(ollama, async () => new Response(null, { status: 503 })),
)

failingIt.effect("marks a failing provider ineligible for cached automatic routing", () =>
  Effect.gen(function* () {
    const health = yield* ProviderHealth.Service
    expect((yield* health.list())[0]?.status).toBe("unavailable")
    expect(yield* health.routing([Model.Info.default(ollama.id, Model.ID.make("x"))])).toEqual({
      "ollama/x": { circuitOpen: true },
    })
  }),
)

const it = testEffect(Layer.empty)

it.effect("builds provider-specific probes", () =>
  Effect.sync(() => {
    const openai = request(ProviderHealth.probe(provider("openai", "@openbots/ai/providers/openai"), key))
    expect(openai.url).toBe("https://api.openai.com/v1/models")
    expect(openai.headers.authorization).toBe("Bearer secret-value")

    const anthropic = request(ProviderHealth.probe(provider("anthropic", "@openbots/ai/providers/anthropic"), key))
    expect(anthropic.headers["x-api-key"]).toBe("secret-value")
    expect(anthropic.headers["anthropic-version"]).toBe("2023-06-01")

    expect(
      request(ProviderHealth.probe(provider("google", "@openbots/ai/providers/google"), key)).headers["x-goog-api-key"],
    ).toBe("secret-value")
    expect(request(ProviderHealth.probe(provider("openrouter", "@openbots/ai/providers/openrouter"), key)).url).toBe(
      "https://openrouter.ai/api/v1/key",
    )
    expect(request(ProviderHealth.probe(ollama, undefined)).url).toBe("http://127.0.0.1:11434/api/tags")
    expect(
      request(ProviderHealth.probe(provider("lmstudio", "@openbots/ai/providers/lmstudio"), undefined)).url,
    ).toBe("http://127.0.0.1:1234/v1/models")
  }),
)

it.effect("distinguishes authentication from reachability", () =>
  Effect.sync(() => {
    expect(ProviderHealth.probe(provider("openai", "@openbots/ai/providers/openai"), undefined).type).toBe(
      "authentication",
    )
    expect(ProviderHealth.classify(200).status).toBe("available")
    expect(ProviderHealth.classify(204).status).toBe("available")
    expect(ProviderHealth.classify(429).status).toBe("available")
    expect(ProviderHealth.classify(401).status).toBe("authentication_required")
    expect(ProviderHealth.classify(403).status).toBe("authentication_required")
    expect(ProviderHealth.classify(404).status).toBe("unavailable")
    expect(ProviderHealth.classify(503).status).toBe("unavailable")
    expect(ProviderHealth.classify(400).status).toBe("unknown")
  }),
)
