import { describe, expect, test } from "bun:test"
import { browserNetworkRoute, browserProxyConfig } from "./network-route"

describe("browser network routing", () => {
  test.each([
    ["a direct host connection", "direct"],
    ["a fixed operating-system proxy", "system-proxy"],
    ["an operating-system PAC or WPAD result", "pac"],
    ["a corporate VPN route", "vpn"],
    ["desktop localhost", "localhost"],
  ])("delegates %s to Chromium for a local sidecar", () => {
    expect(browserProxyConfig(browserNetworkRoute(true))).toEqual({ mode: "system" })
  })

  test("keeps remote DNS, VPN, and localhost on the connected server", () => {
    expect(browserProxyConfig(browserNetworkRoute(false), "http://127.0.0.1:43123")).toEqual({
      mode: "fixed_servers",
      proxyRules: "http://127.0.0.1:43123",
      proxyBypassRules: "<-loopback>",
    })
  })

  test("fails closed when a remote attachment has no authenticated proxy", () => {
    expect(() => browserProxyConfig("server")).toThrow("requires its authenticated server proxy")
  })
})
