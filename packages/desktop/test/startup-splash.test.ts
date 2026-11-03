import { describe, expect, mock, test } from "bun:test"

const electronApp = {
  getPath: () => "mock/path",
  isPackaged: false,
  quit: () => {},
}

mock.module("electron", () => {
  const api = {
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
    ipcMain: {
      on: () => {},
    },
    app: electronApp,
    nativeTheme: {
      shouldUseDarkColors: false,
    },
    screen: {
      getAllDisplays: () => [],
      getPrimaryDisplay: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }),
      getDisplayMatching: () => ({ bounds: { x: 0, y: 0, width: 1920, height: 1080 } }),
    },
  }

  // settings-store imports Electron's default export.
  return { ...api, default: api }
})

describe("Desktop Startup Splash Window", async () => {
  const { splashHtml, splashErrorHtml } = await import("../src/main/windows/splash")
  const { OPENBOTS_LOGO_DATA_URI } = await import("../src/main/windows/logo-asset")

  test("splashHtml includes the approved OpenBots logo and branded startup copy", () => {
    const html = splashHtml()

    expect(html).toContain("OpenBots Editor")
    expect(html).toContain("Starting OpenBots...")
    expect(html).toContain(OPENBOTS_LOGO_DATA_URI)
    expect(html).toContain("spinner")
    expect(html).toContain('data-tone="light"')
    expect(html).not.toContain("openbots")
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
    expect(html).toContain("window.openbotsSplash?.retry()")
    expect(html).toContain("window.openbotsSplash?.close()")
    expect(html).toContain(OPENBOTS_LOGO_DATA_URI)
  })

  test("logo asset is valid base64 data URI", () => {
    expect(OPENBOTS_LOGO_DATA_URI.startsWith("data:image/png;base64,")).toBe(true)
    expect(OPENBOTS_LOGO_DATA_URI.length).toBeGreaterThan(1000)
  })
})
