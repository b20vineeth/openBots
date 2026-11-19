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
    // The startup message is the ring's accessible name; the splash has never rendered it as copy.
    expect(html).toContain('role="status"')
    expect(html).toContain('aria-label="Starting OpenBots"')
    expect(html).toContain(OPENBOTS_LOGO_DATA_URI)
    expect(html).toContain("spinner")
    expect(html).toContain('data-tone="light"')
    expect(html).not.toContain("openbots")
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

  // macOS paints a window-server shadow around the whole window rectangle, which cannot follow the
  // card's 18px radius, and the desktop-sized CSS shadow is clipped by the 10px transparent gutter
  // into a hard rectangle. Both fixes are platform-scoped so Windows keeps its current appearance.
  test("the macOS splash relies on a single, gutter-fitted renderer shadow", () => {
    const html = splashHtml()
    const style = html.split("</style>")[0] ?? ""

    expect(html).toContain(`data-platform="${process.platform}"`)
    expect(style).toContain(':root[data-platform="darwin"]')
    // The override must win over the desktop shadow in both tones, so it has to come after them.
    expect(style.indexOf(':root[data-platform="darwin"]')).toBeGreaterThan(style.indexOf("--shadow: 0 20px 48px"))
    // 8px blur + 2px offset stays inside the 10px gutter around the 400x240 card.
    expect(style).toContain("0 2px 8px")
  })

  test("the splash error document shares the same macOS shadow budget", () => {
    const style = splashErrorHtml("failed").split("</style>")[0] ?? ""

    expect(style).toContain(':root[data-platform="darwin"]')
    expect(style).toContain("0 2px 8px")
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
