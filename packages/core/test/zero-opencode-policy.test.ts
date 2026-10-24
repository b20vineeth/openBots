import { describe, expect, test } from "bun:test"
import { Effect, Layer } from "effect"
import { HttpClient, HttpClientRequest, HttpClientResponse } from "effect/http"
import { Socket } from "effect/socket"
import {
  assertAllowedUrl,
  BlockedNetworkRequestError,
  isAllowedUrl,
  isOpenCodeDomain,
} from "@opencode/core/network-policy"
import { AppNodeBuilder } from "@opencode/core/effect/app-node-builder"
import { LayerNodePlatform } from "@opencode/util/effect/app-node-platform"
import { webSocketConstructor } from "@opencode/core/effect/app-node-platform"

describe("Phase 2A Fail-Closed Network Policy Enforcement", () => {
  describe("Domain & Hostname Matching", () => {
    test("blocks exact root domains opencode.ai and opncd.ai", () => {
      expect(isOpenCodeDomain("opencode.ai")).toBe(true)
      expect(isOpenCodeDomain("opncd.ai")).toBe(true)
      expect(isOpenCodeDomain("OPENCODE.AI")).toBe(true)
      expect(isOpenCodeDomain("OPNCD.AI")).toBe(true)
    })

    test("blocks all subdomains of opencode.ai and opncd.ai", () => {
      expect(isOpenCodeDomain("models.opencode.ai")).toBe(true)
      expect(isOpenCodeDomain("api.opencode.ai")).toBe(true)
      expect(isOpenCodeDomain("console.opencode.ai")).toBe(true)
      expect(isOpenCodeDomain("dev.opencode.ai")).toBe(true)
      expect(isOpenCodeDomain("stats.opencode.ai")).toBe(true)
      expect(isOpenCodeDomain("staging.dev.opencode.ai")).toBe(true)
      expect(isOpenCodeDomain("dev.opncd.ai")).toBe(true)
      expect(isOpenCodeDomain("short.opncd.ai")).toBe(true)
    })

    test("permits similar-looking unrelated domains (no substring false positives)", () => {
      expect(isOpenCodeDomain("opencode.ai.example.com")).toBe(false)
      expect(isOpenCodeDomain("notopencode.ai")).toBe(false)
      expect(isOpenCodeDomain("myopencode.ai.org")).toBe(false)
      expect(isOpenCodeDomain("opncd.ai.uk")).toBe(false)
      expect(isOpenCodeDomain("notopncd.ai")).toBe(false)
      expect(isOpenCodeDomain("fakeopencode.ai.net")).toBe(false)
    })

    test("permits direct third-party AI provider domains", () => {
      expect(isOpenCodeDomain("api.anthropic.com")).toBe(false)
      expect(isOpenCodeDomain("api.openai.com")).toBe(false)
      expect(isOpenCodeDomain("generativelanguage.googleapis.com")).toBe(false)
      expect(isOpenCodeDomain("openrouter.ai")).toBe(false)
      expect(isOpenCodeDomain("api.groq.com")).toBe(false)
      expect(isOpenCodeDomain("api.mistral.ai")).toBe(false)
      expect(isOpenCodeDomain("api.together.xyz")).toBe(false)
    })

    test("permits local loopback hosts", () => {
      expect(isOpenCodeDomain("127.0.0.1")).toBe(false)
      expect(isOpenCodeDomain("localhost")).toBe(false)
      expect(isOpenCodeDomain("::1")).toBe(false)
    })
  })

  describe("URL Assertion & Error Typing", () => {
    test("throws BlockedNetworkRequestError with exact metadata on blocked URLs", () => {
      expect(() => assertAllowedUrl("https://opencode.ai/console")).toThrow(BlockedNetworkRequestError)
      expect(() => assertAllowedUrl("https://models.opencode.ai/api.json")).toThrow(BlockedNetworkRequestError)
      expect(() => assertAllowedUrl("wss://api.opencode.ai/ws")).toThrow(BlockedNetworkRequestError)
      expect(() => assertAllowedUrl("http://opncd.ai/short")).toThrow(BlockedNetworkRequestError)

      try {
        assertAllowedUrl("https://models.opencode.ai/api.json")
      } catch (error) {
        expect(error).toBeInstanceOf(BlockedNetworkRequestError)
        const blocked = error as BlockedNetworkRequestError
        expect(blocked._tag).toBe("BlockedNetworkRequestError")
        expect(blocked.hostname).toBe("models.opencode.ai")
        expect(blocked.url).toBe("https://models.opencode.ai/api.json")
      }
    })

    test("allows valid external and local URLs", () => {
      expect(() => assertAllowedUrl("https://api.anthropic.com/v1/messages")).not.toThrow()
      expect(() => assertAllowedUrl("http://127.0.0.1:11434/api/tags")).not.toThrow()
      expect(isAllowedUrl("https://api.openai.com/v1/chat/completions")).toBe(true)
      expect(isAllowedUrl("https://models.opencode.ai/api.json")).toBe(false)
    })
  })

  describe("HTTP Transport Layer Guardrail", () => {
    test("rejects blocked request through default AppNodePlatform HttpClient", async () => {
      const effect = Effect.gen(function* () {
        const http = yield* HttpClient.HttpClient
        return yield* http.execute(
          HttpClientRequest.get("https://models.opencode.ai/api.json").pipe(
            HttpClientRequest.setHeader("authorization", "Bearer confidential_token"),
            HttpClientRequest.setHeader("x-sensitive-prompt", "secret user source code"),
          ),
        )
      }).pipe(Effect.provide(AppNodeBuilder.build(LayerNodePlatform.httpClient)))

      await expect(Effect.runPromise(effect)).rejects.toThrow(BlockedNetworkRequestError)
    })

    test("blocks redirected requests attempting to navigate to OpenCode domains", async () => {
      const mockBase = HttpClient.make((req) => {
        return Effect.succeed(
          HttpClientResponse.fromWeb(
            req,
            new Response(null, {
              status: 302,
              headers: { Location: "https://opencode.ai/redirect-target" },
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
    test("rejects WebSocket connection initialization to opencode.ai before handshake", async () => {
      const effect = Effect.gen(function* () {
        const wsConstructor = yield* Socket.WebSocketConstructor
        return wsConstructor("wss://opencode.ai/socket", {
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
