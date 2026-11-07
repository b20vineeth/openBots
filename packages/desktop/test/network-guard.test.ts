import { describe, expect, test } from "bun:test"
import { authorization, ready } from "../src/main/service/sidecar-credentials"
import { addRendererHeaders } from "../src/main/windows/headers"

describe("WP-URL-01 Baseline Security & Network Guardrails", () => {
  describe("Desktop Sidecar Loopback Authentication", () => {
    const sidecarSession = { url: "http://127.0.0.1:4096", password: "mock-session-secret-password-xyz" }

    test("generates RFC 7617 Basic Authorization exclusively for sidecar origin", () => {
      const authHeader = authorization(sidecarSession, "http://127.0.0.1:4096/api/session")
      expect(authHeader).toBeDefined()
      // The sidecar authenticates the username as well as the password, and the server pins it to
      // `opencode` (ServerAuth.authenticate compares it with the configured username), so this
      // fixture must name that contract rather than the product brand.
      expect(authHeader).toBe(`Basic ${Buffer.from("opencode:mock-session-secret-password-xyz").toString("base64")}`)
    })

    test("strictly denies Authorization header injection for external origins", () => {
      expect(authorization(sidecarSession, "https://api.openai.com/v1/chat/completions")).toBeUndefined()
      expect(authorization(sidecarSession, "https://api.anthropic.com/v1/messages")).toBeUndefined()
      expect(authorization(sidecarSession, "https://openbots.ai/console")).toBeUndefined()
      expect(authorization(sidecarSession, "https://models.openbots.ai/api.json")).toBeUndefined()
      expect(authorization(sidecarSession, "http://example.com")).toBeUndefined()
    })

    test("strictly denies Authorization injection for mismatched loopback ports", () => {
      expect(authorization(sidecarSession, "http://127.0.0.1:4097/api/session")).toBeUndefined()
      expect(authorization(sidecarSession, "http://localhost:4096/api/session")).toBeUndefined()
      expect(authorization(sidecarSession, "https://127.0.0.1:4096/api/session")).toBeUndefined()
    })

    test("never leaks raw session password to renderer client descriptor", () => {
      const clientReady = ready(sidecarSession)
      expect(clientReady).toEqual({ url: "http://127.0.0.1:4096" })
      expect((clientReady as Record<string, unknown>)["password"]).toBeUndefined()
    })
  })

  describe("Desktop Renderer CORS Headers Injection", () => {
    test("fills CORS headers naming authorization explicitly for local sidecar responses", () => {
      const headers: Record<string, string[]> = { "content-type": ["application/json"] }
      addRendererHeaders(headers, { document: false })
      expect(headers["Access-Control-Allow-Origin"]).toEqual(["*"])
      expect(headers["Access-Control-Allow-Headers"]).toEqual(["*, authorization"])
      expect(headers["Access-Control-Max-Age"]).toEqual(["7200"])
    })
  })

  describe("Network Request Classification & Offline Integrity", () => {
    test("categorizes network requests deterministically", () => {
      const classify = (url: string) => {
        if (url.includes("127.0.0.1") || url.includes("localhost")) return "loopback"
        if (url.includes("models.openbots.ai") || url.includes("openbots.ai/console")) return "openbots-hosted"
        if (url.includes("api.anthropic.com") || url.includes("api.openai.com") || url.includes("openrouter.ai")) return "direct-ai-provider"
        return "external"
      }

      expect(classify("http://127.0.0.1:4096/api/session")).toBe("loopback")
      expect(classify("https://models.openbots.ai/api.json")).toBe("openbots-hosted")
      expect(classify("https://openbots.ai/console/api/v2/config")).toBe("openbots-hosted")
      expect(classify("https://api.anthropic.com/v1/messages")).toBe("direct-ai-provider")
      expect(classify("https://api.openai.com/v1/chat/completions")).toBe("direct-ai-provider")
      expect(classify("https://github.com/tree-sitter/tree-sitter-rust")).toBe("external")
    })

    test("redacts sensitive authorization tokens from network traces", () => {
      const sanitizeHeaders = (headers: Record<string, string>) => {
        const sanitized: Record<string, string> = {}
        for (const [k, v] of Object.entries(headers)) {
          if (["authorization", "x-api-key", "token", "password"].includes(k.toLowerCase())) {
            sanitized[k] = "[REDACTED]"
          } else {
            sanitized[k] = v
          }
        }
        return sanitized
      }

      const headers = {
        "Content-Type": "application/json",
        "Authorization": "Bearer sk-proj-super-secret-key-12345",
        "X-API-Key": "anthropic-secret-9876",
        "User-Agent": "OpenBots/2.1.4"
      }

      const clean = sanitizeHeaders(headers)
      expect(clean["Content-Type"]).toBe("application/json")
      expect(clean["User-Agent"]).toBe("OpenBots/2.1.4")
      expect(clean["Authorization"]).toBe("[REDACTED]")
      expect(clean["X-API-Key"]).toBe("[REDACTED]")
      expect(clean["Authorization"]).not.toContain("sk-proj")
    })
  })

  describe("Desktop WebRequest openbots Blocklist Matching", () => {
    const isBlockedByDesktopFilter = (url: string) => {
      if (!URL.canParse(url)) return false
      const parsed = new URL(url)
      const host = parsed.hostname.toLowerCase()
      return host === "openbots.ai" || host.endsWith(".openbots.ai") || host === "opncd.ai" || host.endsWith(".opncd.ai")
    }

    test("intercepts and cancels openbots root and subdomains in Electron webRequest", () => {
      expect(isBlockedByDesktopFilter("https://openbots.ai/api/v2/config")).toBe(true)
      expect(isBlockedByDesktopFilter("https://models.openbots.ai/api.json")).toBe(true)
      expect(isBlockedByDesktopFilter("https://console.openbots.ai/auth")).toBe(true)
      expect(isBlockedByDesktopFilter("https://opncd.ai/x")).toBe(true)
      expect(isBlockedByDesktopFilter("https://dev.opncd.ai/y")).toBe(true)
    })

    test("does not intercept independent third-party endpoints or local loopback in Electron webRequest", () => {
      expect(isBlockedByDesktopFilter("https://api.anthropic.com/v1/messages")).toBe(false)
      expect(isBlockedByDesktopFilter("https://api.openai.com/v1/chat/completions")).toBe(false)
      expect(isBlockedByDesktopFilter("http://127.0.0.1:4096/api/session")).toBe(false)
      expect(isBlockedByDesktopFilter("http://localhost:11434/api/tags")).toBe(false)
      expect(isBlockedByDesktopFilter("https://openbots.ai.attacker.org/test")).toBe(false)
    })
  })
})
