import { expect, test } from "@playwright/test"
import { createServer, type Server } from "node:http"
import path from "node:path"
import { captureEvidence } from "../support/evidence"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"

/**
 * The built-in browser in the real OpenBots application.
 *
 * Unlike `e2e/browser`, which drives `createBrowserPage` through a harness that builds its own
 * session map, layout and partitions, this suite launches the shipped application: the browser pane,
 * its IPC, its partitions and the panel that renders it are the production implementations. The only
 * thing the test supplies is a local site.
 */

const provider = createProviderFixture()
const screenshots = path.join(import.meta.dirname, "..", "..", "..", "..", "doc", "audit", "browser-app", "screenshots")

let harness: QuoteHarness
let session = ""
let site: Server
let origin = ""

const PAGE = `<!doctype html><html><head><title>OpenBots browser fixture</title></head><body>
<h1 id="heading">Browser fixture</h1>
<button id="popup" onclick="window.open('/popup', 'managed')">Open popup</button>
<a id="blank" href="/popup" target="_blank">Open in a new tab</a>
</body></html>`

const POPUP = `<!doctype html><html><head><title>Popup fixture</title></head><body>
<h1 id="popup-heading">Popup fixture</h1>
<script>window.opener?.postMessage({ ready: true }, window.location.origin)</script>
</body></html>`

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  site = createServer((request, response) => {
    response.setHeader("content-type", "text/html; charset=utf-8")
    response.end(request.url?.startsWith("/popup") ? POPUP : PAGE)
  })
  await new Promise<void>((resolve) => site.listen(0, "127.0.0.1", resolve))
  const address = site.address()
  if (address === null || typeof address === "string") throw new Error("The fixture site did not bind")
  origin = `http://127.0.0.1:${address.port}`

  await provider.start()
  harness = createQuoteHarness(provider)
  await harness.launch()
  await harness.createProjectAt("browser acceptance", path.join(harness.backend.root, "workspace", "browser"))
  session = await harness.openNewSession("browser acceptance")
})

test.afterAll(async () => {
  await harness?.close()
  provider?.stop()
  site?.close()
})

/** Every renderer the production application currently owns, by URL. */
const views = async () =>
  harness.application.evaluate(({ webContents }) =>
    webContents
      .getAllWebContents()
      .map((contents) => contents.getURL())
      .filter((url) => url.startsWith("http://") || url === "about:blank"),
  )

/** The tools the backend recorded for a conversation, with their model-facing evidence. */
async function toolParts() {
  const messages = await harness.messages(session)

  return messages.flatMap((message) =>
    (message.content ?? []).flatMap((part) => {
      const value = part as unknown as {
        type?: string
        t?: string
        name?: string
        state?: {
          status?: string
          error?: { message?: string }
          content?: ReadonlyArray<{ type: string; mime?: string; uri?: string }>
          metadata?: { toolCalls?: ReadonlyArray<{ tool: string }>; projectID?: string; sessionID?: string }
        }
      }

      return value.type === "tool" || value.t === "tool"
        ? [{ name: value.name ?? "", status: value.state?.status ?? "", ...value.state }]
        : []
    }),
  )
}

test("BT-01: the shipped application opens its browser and loads a page", async () => {
  const page = harness.page
  await page.bringToFront()
  await page.keyboard.press("Control+Shift+b")
  await expect(page.locator("#browser-panel")).toBeVisible({ timeout: 60_000 })
  await harness.capture("browser-open", { testCaseID: "BT-01", feature: "browser-app", note: "the built-in browser pane in the shipped application" })

  const address = page.getByLabel("Browser address")
  await address.click()
  await address.fill(`${origin}/`)
  await address.press("Enter")

  await expect.poll(views, { timeout: 60_000 }).toContain(`${origin}/`)
  await harness.capture("browser-loaded", { testCaseID: "BT-01", feature: "browser-app", note: "the local page rendered in the application's own browser" })

  // The page is a native view composited over the panel, so the panel's DOM never holds its text.
  // What proves the pane is driving that view is its address and the document title Chromium loaded.
  await expect(address).toHaveValue(`${origin}/`, { timeout: 30_000 })
  const title = await harness.application.evaluate(({ webContents }, url) =>
    webContents
      .getAllWebContents()
      .find((contents) => contents.getURL() === `${url}/`)
      ?.getTitle(), origin)
  expect(title).toBe("OpenBots browser fixture")
})

test("BT-05/BT-06: the pane navigates back and reloads through its own controls", async () => {
  const page = harness.page
  const address = page.getByLabel("Browser address")
  await address.click()
  await address.fill(`${origin}/popup`)
  await address.press("Enter")
  await expect(address).toHaveValue(`${origin}/popup`, { timeout: 30_000 })

  // The pane's own back control, which reaches Chromium's navigation history for the tab.
  await page.locator("#browser-panel").getByRole("button", { name: /back/i }).first().click()
  await expect(address).toHaveValue(`${origin}/`, { timeout: 30_000 })

  await page.locator("#browser-panel").getByRole("button", { name: /reload/i }).first().click()
  await expect
    .poll(
      () =>
        harness.application.evaluate(({ webContents }, url) => {
          const contents = webContents.getAllWebContents().find((candidate) => candidate.getURL() === `${url}/`)

          return contents !== undefined && !contents.isLoading()
        }, origin),
      { timeout: 30_000 },
    )
    .toBe(true)
  await harness.capture("browser-history", { testCaseID: "BT-05", feature: "browser-app", note: "back and reload through the pane's own controls" })
})

test("BT-08: agent tools drive the shipped browser and capture both screenshot kinds", async () => {
  provider.setChat("Agent browser actions completed.")
  provider.setScript([
    {
      toolCalls: [
        {
          name: "execute",
          args: {
            code: `const tab = await tools.browser.tabs.open({ url: ${JSON.stringify(`${origin}/agent`)}, focus: true });
const shot = await tools.browser.screenshot({ tabID: tab.id, fullPage: false, format: "png" });
return { tab, shot };`,
          },
        },
      ],
    },
    { toolCalls: [{ name: "screenshot_capture", args: { surface: "window" } }] },
  ])

  await harness.type("Open the browser fixture and capture the page and the application.")
  await harness.send()
  await expect(harness.page.locator("body")).toContainText("Agent browser actions completed.", { timeout: 120_000 })

  // The browser tool opened a real page in the shipped application, not a second engine.
  await expect.poll(async () => (await views()).some((url) => url.includes("/agent")), { timeout: 30_000 }).toBe(true)

  const parts = await toolParts()
  const execute = parts.find((part) => part.name === "execute")
  expect(execute?.status).toBe("completed")
  expect(execute?.metadata?.toolCalls?.map((call) => call.tool)).toContain("browser.tabs.open")
  expect(execute?.metadata?.toolCalls?.map((call) => call.tool)).toContain("browser.screenshot")
  expect(execute?.content?.some((part) => part.type === "file" && part.mime === "image/png")).toBe(true)

  const capture = parts.find((part) => part.name === "screenshot_capture")
  expect(capture?.status, capture?.error?.message ?? "no tool error recorded").toBe("completed")
  expect(capture?.metadata).toMatchObject({
    captureType: "window",
    verificationStatus: "not_run",
    tabID: null,
  })
  expect(capture?.metadata?.projectID).toBeTruthy()
  expect(capture?.metadata?.sessionID).toBe(session)
  expect(capture?.metadata?.path).toContain(".openbots")
  const uri = capture?.content?.find((part) => part.type === "file" && part.mime === "image/png")?.uri
  expect(uri).toMatch(/^data:image\/png;base64,/u)
  if (!uri) throw new Error("The application capture returned no PNG attachment")
  await captureEvidence({
    name: "agent-application-capture",
    feature: "browser-app",
    testCaseID: "BT-08",
    executionID: test.info().testId,
    base64: uri.slice(uri.indexOf(",") + 1),
    source: "window",
    note: "screenshot.capture output: the shipped window with the native browser view composited in",
  })

  await harness.capture("agent-browser-tools", {
    testCaseID: "BT-08",
    feature: "browser-app",
    note: "a registered agent tool opened a page and both screenshot tools returned image evidence",
  })
})

test("BT-07: a popup opened by the page becomes a managed tab", async () => {
  const before = (await views()).length
  // The page's own control runs window.open inside the shipped pane, so this exercises the
  // application's popup interception rather than a harness's.
  await harness.application.evaluate(({ webContents }, url) => {
    const page = webContents.getAllWebContents().find((contents) => contents.getURL() === `${url}/`)
    if (!page) throw new Error("The browser page the application loaded was not found")
    void page.executeJavaScript(`window.open("/popup", "managed", "width=420,height=320")`)
  }, origin)
  await expect.poll(async () => (await views()).some((url) => url.includes("/popup")), { timeout: 30_000 }).toBe(true)
  await harness.capture("browser-popup", { testCaseID: "BT-07", feature: "browser-app", note: "a popup the page opened, adopted by the application" })
  expect((await views()).length).toBeGreaterThanOrEqual(before)
  // Adopted, not merely allowed: the popup shares its opener's Electron session, so it inherits the
  // authenticated cookies the managed tab would need, and no separate native window was created.
  const managed = await harness.application.evaluate(({ BrowserWindow, webContents }, url) => {
    const parent = webContents.getAllWebContents().find((contents) => contents.getURL() === `${url}/`)
    const popup = webContents.getAllWebContents().find((contents) => contents.getURL().includes("/popup"))

    return {
      sameSession: parent !== undefined && popup !== undefined && parent.session === popup.session,
      windows: BrowserWindow.getAllWindows().length,
    }
  }, origin)
  expect(managed.sameSession).toBe(true)
  expect(managed.windows).toBe(1)
})
