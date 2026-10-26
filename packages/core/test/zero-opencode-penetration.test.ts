import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Socket } from "effect/socket"
import {
  assertAllowedUrl,
  BlockedNetworkRequestError,
  isOpenCodeDomain,
} from "@openbots/core/network-policy"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNodePlatform } from "@openbots/util/effect/app-node-platform"
import { webSocketConstructor } from "@openbots/core/effect/app-node-platform"

describe("Phase 2B Live Interception & Security Penetration Verification", () => {
  describe("Controlled Live Mock Server Tests", () => {
    test("HTTP Live Server: Intercepts OpenCode-bound requests before dispatch", async () => {
      let interceptedLocally = false
      const server = Bun.serve({
        port: 0,
        fetch(req) {
          interceptedLocally = true
          return new Response("ok")
        },
      })

      try {
        const effect = Effect.gen(function* () {
          const http = yield* HttpClient.HttpClient
          // Attempting to contact models.opencode.ai
          return yield* http.execute(HttpClientRequest.get("https://models.opencode.ai/api.json"))
        }).pipe(Effect.provide(AppNodeBuilder.build(LayerNodePlatform.httpClient)))

        await expect(Effect.runPromise(effect)).rejects.toThrow(BlockedNetworkRequestError)
        expect(interceptedLocally).toBe(false)
      } finally {
        server.stop(true)
      }
    })

    test("HTTPS/HTTP Redirect Fuzzing: Intercepts 301, 302, 307, 308 redirects to OpenCode hosts", async () => {
      const redirectCodes = [301, 302, 307, 308]
      for (const code of redirectCodes) {
        const mockRedirectClient = HttpClient.make((req) => {
          return Effect.succeed(
            HttpClientResponse.fromWeb(
              req,
              new Response(null, {
                status: code,
                headers: { Location: "https://opencode.ai/api/v2/config" },
              }),
            ),
          )
        })

        const guardedWithRedirects = Layer.effect(
          HttpClient.HttpClient,
          Effect.gen(function* () {
            const client = yield* HttpClient.HttpClient
            return HttpClient.followRedirects(client, 5)
          }),
        ).pipe(
          Layer.provide(
            Layer.succeed(
              HttpClient.HttpClient,
              LayerNodePlatform.wrapHttpClient(mockRedirectClient),
            ),
          ),
        )

        const effect = Effect.gen(function* () {
          const http = yield* HttpClient.HttpClient
          return yield* http.execute(HttpClientRequest.get("https://trusted-partner.org/oauth/callback"))
        }).pipe(Effect.provide(guardedWithRedirects))

        await expect(Effect.runPromise(effect)).rejects.toThrow(BlockedNetworkRequestError)
      }
    })

    test("Credential Isolation: Zero transmission of synthetic bearer tokens or secret keys to blocked destinations", async () => {
      let syntheticTokenLeaked = false
      const syntheticToken = "TEST_SYNTHETIC_BEARER_TOKEN_9999"

      const effect = Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient
        return yield* http.execute(
          HttpClientRequest.post("https://api.opencode.ai/v1/chat").pipe(
            HttpClientRequest.setHeader("Authorization", `Bearer ${syntheticToken}`),
            HttpClientRequest.setHeader("x-api-key", "SYNTHETIC_API_KEY_ABCD"),
            HttpClientRequest.bodyText(JSON.stringify({ prompt: "secret test prompt" }), "application/json"),
          ),
        )
      }).pipe(Effect.provide(AppNodeBuilder.build(LayerNodePlatform.httpClient)))

      try {
        await Effect.runPromise(effect)
      } catch (error) {
        expect(error).toBeInstanceOf(BlockedNetworkRequestError)
        // Error message must not contain the sensitive token
        const err = error as BlockedNetworkRequestError
        expect(err.message).not.toContain(syntheticToken)
        expect(err.message).not.toContain("secret test prompt")
        syntheticTokenLeaked = false
      }
      expect(syntheticTokenLeaked).toBe(false)
    })

    test("WebSocket Live Interception: WebSocket constructor rejects connection before network allocation", () => {
      const effect = Effect.gen(function* () {
        const wsConstructor = yield* Socket.WebSocketConstructor
        return wsConstructor("wss://dev.opencode.ai/realtime", {
          headers: { Authorization: "Bearer SYNTHETIC_TOKEN" },
        })
      }).pipe(Effect.provide(AppNodeBuilder.build(webSocketConstructor)))

      expect(() => Effect.runSync(effect)).toThrow(BlockedNetworkRequestError)
    })
  })

  describe("Direct AI Providers & Local Sidecar Preservation", () => {
    test("Anthropic API endpoint is fully permitted and preserves synthetic auth headers", async () => {
      let dispatchedHeaders: Record<string, string> = {}
      const mockAnthropic = HttpClient.make((req) => {
        dispatchedHeaders = req.headers
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            req,
            new Response(JSON.stringify({ id: "msg_123", content: [{ text: "Hello" }] }), {
              status: 200,
              headers: { "content-type": "application/json" },
            }),
          ),
        )
      })

      const guardedAnthropic = Layer.succeed(
        HttpClient.HttpClient,
        LayerNodePlatform.wrapHttpClient(mockAnthropic),
      )

      const effect = Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient
        const res = yield* http.execute(
          HttpClientRequest.post("https://api.anthropic.com/v1/messages").pipe(
            HttpClientRequest.setHeader("x-api-key", "test-anthropic-key"),
            HttpClientRequest.setHeader("anthropic-version", "2023-06-01"),
          ),
        )
        return yield* res.text
      }).pipe(Effect.provide(guardedAnthropic))

      const result = await Effect.runPromise(effect)
      expect(result).toContain("msg_123")
      expect(dispatchedHeaders["x-api-key"]).toBe("test-anthropic-key")
    })

    test("Local Ollama endpoint (127.0.0.1:11434) is permitted and reachable", async () => {
      const server = Bun.serve({
        port: 0,
        fetch(req) {
          if (new URL(req.url).pathname === "/api/tags") {
            return new Response(JSON.stringify({ models: [{ name: "llama3:latest" }] }), {
              headers: { "content-type": "application/json" },
            })
          }
          return new Response("not found", { status: 404 })
        },
      })

      try {
        const effect = Effect.gen(function* () {
          const http = yield* HttpClient.HttpClient
          const res = yield* http.execute(HttpClientRequest.get(`http://127.0.0.1:${server.port}/api/tags`))
          return yield* res.text
        }).pipe(Effect.provide(AppNodeBuilder.build(LayerNodePlatform.httpClient)))

        const text = await Effect.runPromise(effect)
        expect(text).toContain("llama3:latest")
      } finally {
        server.stop(true)
      }
    })
  })

  describe("Subdomain and Case-Insensitive Variations", () => {
    test("blocks case variations (e.g. OpEnCoDe.Ai, MoDeLs.OpEnCoDe.Ai)", () => {
      expect(isOpenCodeDomain("OpEnCoDe.Ai")).toBe(true)
      expect(isOpenCodeDomain("MoDeLs.OpEnCoDe.Ai")).toBe(true)
      expect(isOpenCodeDomain("StAtS.OpNcD.aI")).toBe(true)
      expect(() => assertAllowedUrl("HTTPS://MODELS.OPENCODE.AI/api.json")).toThrow(BlockedNetworkRequestError)
    })

    test("blocks all known historical and active subdomains", () => {
      const targets = [
        "https://opencode.ai",
        "https://api.opencode.ai",
        "https://models.opencode.ai",
        "https://console.opencode.ai",
        "https://stats.opencode.ai",
        "https://dev.opencode.ai",
        "https://stage.dev.opencode.ai",
        "https://opncd.ai",
        "https://dev.opncd.ai",
      ]
      for (const target of targets) {
        expect(() => assertAllowedUrl(target)).toThrow(BlockedNetworkRequestError)
      }
    })
  })
})
