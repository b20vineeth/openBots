import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Socket } from "effect/socket"
import {
  assertAllowedUrl,
  BlockedNetworkRequestError,
  isAllowedUrl,
  isopenbotsDomain,
} from "@openbots/core/network-policy"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNodePlatform } from "@openbots/util/effect/app-node-platform"
import { webSocketConstructor } from "@openbots/core/effect/app-node-platform"

describe("Phase 2A Fail-Closed Network Policy Enforcement", () => {
  describe("Domain & Hostname Matching", () => {
    test("blocks exact root domains openbots.ai and opncd.ai", () => {
      expect(isopenbotsDomain("openbots.ai")).toBe(true)
      expect(isopenbotsDomain("opncd.ai")).toBe(true)
      expect(isopenbotsDomain("openbots.AI")).toBe(true)
      expect(isopenbotsDomain("OPNCD.AI")).toBe(true)
    })

    test("blocks all subdomains of openbots.ai and opncd.ai", () => {
      expect(isopenbotsDomain("models.openbots.ai")).toBe(true)
      expect(isopenbotsDomain("api.openbots.ai")).toBe(true)
      expect(isopenbotsDomain("console.openbots.ai")).toBe(true)
      expect(isopenbotsDomain("dev.openbots.ai")).toBe(true)
      expect(isopenbotsDomain("stats.openbots.ai")).toBe(true)
      expect(isopenbotsDomain("staging.dev.openbots.ai")).toBe(true)
      expect(isopenbotsDomain("dev.opncd.ai")).toBe(true)
      expect(isopenbotsDomain("short.opncd.ai")).toBe(true)
    })

    test("permits similar-looking unrelated domains (no substring false positives)", () => {
      expect(isopenbotsDomain("openbots.ai.example.com")).toBe(false)
      expect(isopenbotsDomain("notopenbots.ai")).toBe(false)
      expect(isopenbotsDomain("myopenbots.ai.org")).toBe(false)
      expect(isopenbotsDomain("opncd.ai.uk")).toBe(false)
      expect(isopenbotsDomain("notopncd.ai")).toBe(false)
      expect(isopenbotsDomain("fakeopenbots.ai.net")).toBe(false)
    })

    test("permits direct third-party AI provider domains", () => {
      expect(isopenbotsDomain("api.anthropic.com")).toBe(false)
      expect(isopenbotsDomain("api.openai.com")).toBe(false)
      expect(isopenbotsDomain("generativelanguage.googleapis.com")).toBe(false)
      expect(isopenbotsDomain("openrouter.ai")).toBe(false)
      expect(isopenbotsDomain("api.groq.com")).toBe(false)
      expect(isopenbotsDomain("api.mistral.ai")).toBe(false)
      expect(isopenbotsDomain("api.together.xyz")).toBe(false)
    })

    test("permits local loopback hosts", () => {
      expect(isopenbotsDomain("127.0.0.1")).toBe(false)
      expect(isopenbotsDomain("localhost")).toBe(false)
      expect(isopenbotsDomain("::1")).toBe(false)
    })
  })

  describe("URL Assertion & Error Typing", () => {
    test("throws BlockedNetworkRequestError with exact metadata on blocked URLs", () => {
      expect(() => assertAllowedUrl("https://openbots.ai/console")).toThrow(BlockedNetworkRequestError)
      expect(() => assertAllowedUrl("https://models.openbots.ai/api.json")).toThrow(BlockedNetworkRequestError)
      expect(() => assertAllowedUrl("wss://api.openbots.ai/ws")).toThrow(BlockedNetworkRequestError)
      expect(() => assertAllowedUrl("http://opncd.ai/short")).toThrow(BlockedNetworkRequestError)

      try {
        assertAllowedUrl("https://models.openbots.ai/api.json")
      } catch (error) {
        expect(error).toBeInstanceOf(BlockedNetworkRequestError)
        const blocked = error as BlockedNetworkRequestError
        expect(blocked._tag).toBe("BlockedNetworkRequestError")
        expect(blocked.hostname).toBe("models.openbots.ai")
        expect(blocked.url).toBe("https://models.openbots.ai/api.json")
      }
    })

    test("allows valid external and local URLs", () => {
      expect(() => assertAllowedUrl("https://api.anthropic.com/v1/messages")).not.toThrow()
      expect(() => assertAllowedUrl("http://127.0.0.1:11434/api/tags")).not.toThrow()
      expect(isAllowedUrl("https://api.openai.com/v1/chat/completions")).toBe(true)
      expect(isAllowedUrl("https://models.openbots.ai/api.json")).toBe(false)
    })
  })

  describe("HTTP Transport Layer Guardrail", () => {
    test("rejects blocked request through default AppNodePlatform HttpClient", async () => {
      const effect = Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient
        return yield* http.execute(
          HttpClientRequest.get("https://models.openbots.ai/api.json").pipe(
            HttpClientRequest.setHeader("authorization", "Bearer confidential_token"),
            HttpClientRequest.setHeader("x-sensitive-prompt", "secret user source code"),
          ),
        )
      }).pipe(Effect.provide(AppNodeBuilder.build(LayerNodePlatform.httpClient)))

      await expect(Effect.runPromise(effect)).rejects.toThrow(BlockedNetworkRequestError)
    })

    test("blocks redirected requests attempting to navigate to openbots domains", async () => {
      const mockBase = HttpClient.make((req) => {
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            req,
            new Response(null, {
              status: 302,
              headers: { Location: "https://openbots.ai/redirect-target" },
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
            LayerNodePlatform.wrapHttpClient(mockBase),
          ),
        ),
      )

      const effect = Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient
        return yield* http.execute(HttpClientRequest.get("https://safe-origin.org/auth"))
      }).pipe(Effect.provide(guardedWithRedirects))

      await expect(Effect.runPromise(effect)).rejects.toThrow(BlockedNetworkRequestError)
    })

    test("allows valid direct provider request without interference", async () => {
      let headersReceived: Record<string, string> = {}
      const mockAnthropic = HttpClient.make((req) => {
        headersReceived = req.headers
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            req,
            new Response(JSON.stringify({ model: "claude-3-7-sonnet" }), {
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
        const response = yield* http.execute(
          HttpClientRequest.post("https://api.anthropic.com/v1/messages").pipe(
            HttpClientRequest.setHeader("x-api-key", "anthropic-key"),
          ),
        )
        return yield* response.text
      }).pipe(Effect.provide(guardedAnthropic))

      const body = await Effect.runPromise(effect)
      expect(body).toBe(JSON.stringify({ model: "claude-3-7-sonnet" }))
      expect(headersReceived["x-api-key"]).toBe("anthropic-key")
    })
  })

  describe("WebSocket Transport Guardrail", () => {
    test("rejects WebSocket connection initialization to openbots.ai before handshake", async () => {
      const effect = Effect.gen(function* () {
        const wsConstructor = yield* Socket.WebSocketConstructor
        return wsConstructor("wss://openbots.ai/socket", {
          headers: { Authorization: "Bearer secret-token" },
        })
      }).pipe(Effect.provide(AppNodeBuilder.build(webSocketConstructor)))

      expect(() => Effect.runSync(effect)).toThrow(BlockedNetworkRequestError)
    })

    test("rejects WebSocket connection to dev.opncd.ai", async () => {
      const effect = Effect.gen(function* () {
        const wsConstructor = yield* Socket.WebSocketConstructor
        return wsConstructor("wss://dev.opncd.ai/realtime", undefined)
      }).pipe(Effect.provide(AppNodeBuilder.build(webSocketConstructor)))

      expect(() => Effect.runSync(effect)).toThrow(BlockedNetworkRequestError)
    })
  })
})
