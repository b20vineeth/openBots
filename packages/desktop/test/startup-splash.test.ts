import { describe, expect, mock, test } from "bun:test"

mock.module("electron", () => ({
  BrowserWindow: class MockBrowserWindow {
    static getFocusedWindow() {
      return null
    }
    static fromWebContents() {
      return null
    }
  },
  protocol: {
    registerSchemesAsPrivileged: () => {},
  },
  app: {
    getPath: () => "mock/path",
    isPackaged: false,
    quit: () => {},
  },
  nativeTheme: {
    shouldUseDarkColors: false,
  },
  screen: {
    getAllDisplays: () => [],
    getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }),
    getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }),
  },
}))

describe("Desktop Startup Splash Window", async () => {
  const { splashHtml, splashErrorHtml } = await import("../src/main/windows/splash")
  const { OPENBOTS_LOGO_DATA_URI } = await import("../src/main/windows/logo-asset")

  test("splashHtml includes the approved OpenBots logo and startup copy", () => {
    const html = splashHtml()

    expect(html).toContain("OpenBots Editor")
    expect(html).toContain("Preparing workspace...")
    expect(html).toContain("Loading editor components")
    expect(html).toContain(OPENBOTS_LOGO_DATA_URI)
    expect(html).toContain("spinner")
    expect(html).not.toContain("OpenCode")
    // Should not contain fake percentage indicators
    expect(html).not.toMatch(/\b\d+%\b/)
  })

  test("splashErrorHtml displays sanitized error description and action buttons", () => {
    const rawError = 'Failed to connect: <script>alert("xss")</script> & timeout'
    const html = splashErrorHtml(rawError)

    expect(html).toContain("Startup Failed")
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; timeout")
    expect(html).not.toContain('<script>alert("xss")</script>')
    expect(html).toContain("Retry")
    expect(html).toContain("Close")
    expect(html).toContain(OPENBOTS_LOGO_DATA_URI)
  })

  test("logo asset is valid base64 data URI", () => {
    expect(OPENBOTS_LOGO_DATA_URI.startsWith("data:image/png;base64,")).toBe(true)
    expect(OPENBOTS_LOGO_DATA_URI.length).toBeGreaterThan(1000)
  })
})
