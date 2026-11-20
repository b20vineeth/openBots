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

  test("splashHtml shows the OpenBots brand and one inline starting status", () => {
    const html = splashHtml()

    expect(html).toContain("<title>OpenBots</title>")
    expect(html).toContain('<div class="brand-title">OpenBots</div>')
    expect(html).toContain('<div class="tagline">Think Beyond. Automate Everything.</div>')
    // The loading surface is the window itself: no card chrome around the brand.
    expect(html).toContain('<div class="splash-content">')
    expect(html).not.toContain('<div class="splash-card">')
    // The product name is the whole title; the former "Editor" suffix is not on this surface.
    expect(html).not.toContain("OpenBots Editor")
    expect(html).toContain(OPENBOTS_LOGO_DATA_URI)

    // The spinner and its message are one status row, so the wait is announced as a single label.
    expect(html).toContain('<div class="status-row" role="status" aria-live="polite">')
    expect(html).toContain('<span class="status-text">Starting your AI workspace...</span>')
    // Compact, muted status copy rather than a second title line.
    expect(html).toContain("font-size: 12px;")
    expect(html).toContain("line-height: 16px;")
    // Should not contain fake percentage indicators
    expect(html).not.toMatch(/\b\d+%\b/)
  })

  // The splash is an isolated document, so its ring mirrors the shared symbol (20px box, 2px
  // stroke) by value. Importing the component here fails under this test runner's Solid resolution,
  // so the shared contract is asserted in packages/app/test-browser/page-loader.test.tsx.
  test("the native splash spinner matches the shared loading symbol", () => {
    const html = splashHtml()

    expect(html).toContain("width: 20px;")
    expect(html).toContain("height: 20px;")
    expect(html).toContain("border: 2px solid")
  })

  // The regression this guards: the ring was 40px with a 3px stroke, and the two values drifted
  // independently in the component and this isolated document.
  test("the native splash ring cannot regress to the old 40px / 3px values", () => {
    const style = splashHtml().split("</style>")[0] ?? ""

    expect(style).not.toContain("width: 40px")
    expect(style).not.toContain("height: 40px")
    expect(style).not.toContain("border: 3px")
    expect(style).toContain("animation: spin 0.8s linear infinite")
    expect(style).toContain("prefers-reduced-motion: reduce")
  })

  test("splashErrorHtml displays sanitized error description and action buttons", () => {
    const rawError = 'Failed to connect: <script>alert("xss")</script> & timeout'
    const html = splashErrorHtml(rawError)

    expect(html).toContain("<title>Startup Failed · OpenBots</title>")
    expect(html).toContain("Startup Failed")
    expect(html).toContain("&lt;script&gt;alert(&quot;xss&quot;)&lt;/script&gt; &amp; timeout")
    expect(html).not.toContain('<script>alert("xss")</script>')
    expect(html).toContain("Retry")
    expect(html).toContain("Close")
    expect(html).toContain("window.openbotsSplash?.retry()")
    expect(html).toContain("window.openbotsSplash?.close()")
    expect(html).toContain(OPENBOTS_LOGO_DATA_URI)
    expect(html).not.toContain("OpenBots Editor")
  })

  test("logo asset is valid base64 data URI", () => {
    expect(OPENBOTS_LOGO_DATA_URI.startsWith("data:image/png;base64,")).toBe(true)
    expect(OPENBOTS_LOGO_DATA_URI.length).toBeGreaterThan(1000)
  })
})
