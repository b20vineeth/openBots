import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import path from "node:path"

const main = path.join(import.meta.dirname, "out", "main", "index.mjs")

/**
 * The page's own zoom, driven through the production browser page: the real `WebContentsView`, the
 * real measurement, and the real per-site memory. Only the pane and the server are left out, since
 * neither decides a factor.
 */

let app: ElectronApplication
let page: Page

const zoomOf = (id: string) => page.evaluate((id) => window.harness.zoomOf(id), id)

test.beforeEach(async () => {
  app = await electron.launch({ executablePath: electronPath as unknown as string, args: [main] })
  page = await app.firstWindow()
  await page.waitForFunction(() => typeof window.harnessUI !== "undefined")
  // The harness window remembers the zoom an earlier test left, and a box is measured in DIPs through it.
  await page.evaluate(() => window.harness.zoom(1))
})

test.afterEach(async () => {
  await app?.close()
})

/** Waits until the page settles on a factor, which the fit reports a short debounce after a resize. */
async function settlesOn(id: string, factor: number) {
  await expect.poll(async () => (await zoomOf(id))?.zoom, { timeout: 15_000 }).toBeCloseTo(factor, 2)
}

test("a fixed-width page zooms out to fit the panel it is in", async () => {
  // The fixture's column needs 900 CSS px, so a 600 DIP panel cannot show it at 100%.
  const id = await page.evaluate(() => window.harness.zoomPage(600))
  await settlesOn(id, 0.6)

  expect((await zoomOf(id))?.url).toContain("/fixed")
})

test("a page that already fits keeps 100% instead of shrinking", async () => {
  const id = await page.evaluate(() => window.harness.zoomPage(1000))

  await settlesOn(id, 1)
})

test("widening the panel zooms back until the layout fits, and narrowing fits it again", async () => {
  const id = await page.evaluate(() => window.harness.zoomPage(600))
  await settlesOn(id, 0.6)

  await page.evaluate((id) => window.harness.zoomAt(id, 1000), id)
  await settlesOn(id, 1)

  // 900 CSS px in a 720 DIP panel is 80%, the first step below 100%.
  await page.evaluate((id) => window.harness.zoomAt(id, 720), id)
  await settlesOn(id, 0.8)
})

test("the auto fit never goes below 50%, leaving a very wide page its scrolling", async () => {
  const fixture = await page.evaluate(() => window.harness.fixtureURL())
  const id = await page.evaluate((url) => window.harness.zoomPage(200, url), `${fixture}?tab=wide`)

  // The fixture page is 3000 CSS px wide, far past what 50% can show.
  await settlesOn(id, 0.5)
})

test("a zoom the user picks survives a resize and the next page of the website", async () => {
  const id = await page.evaluate(() => window.harness.zoomPage(600))
  await settlesOn(id, 0.6)

  const picked = await page.evaluate((id) => window.harness.zoomDo(id, "in"), id)
  expect(picked.zoom).toBeCloseTo(0.7, 2)
  expect(picked.auto).toBe(false)

  // A resize the user did not ask to zoom does not take their zoom back.
  await page.evaluate((id) => window.harness.zoomAt(id, 1000), id)
  await page.waitForTimeout(600)
  expect((await zoomOf(id))?.zoom).toBeCloseTo(0.7, 2)
  expect((await zoomOf(id))?.auto).toBe(false)

  // The same website's next document reopens at the zoom the user left it at.
  const origin = new URL((await zoomOf(id))!.url).origin
  await page.evaluate(({ id, url }) => window.harness.navigate(id, url), { id, url: `${origin}/fixed-next` })
  await expect.poll(async () => (await zoomOf(id))?.url).toContain("/fixed-next")
  await page.waitForTimeout(600)
  expect((await zoomOf(id))?.zoom).toBeCloseTo(0.7, 2)
})

test("fit to panel forgets the user's choice and fits the current panel", async () => {
  const id = await page.evaluate(() => window.harness.zoomPage(1000))
  await settlesOn(id, 1)

  const picked = await page.evaluate((id) => window.harness.zoomDo(id, "out"), id)
  expect(picked.zoom).toBeCloseTo(0.9, 2)
  expect(picked.auto).toBe(false)

  const fitted = await page.evaluate((id) => window.harness.zoomDo(id, "auto"), id)
  // The 900 px column fits a 1000 DIP panel, so the automatic fit returns it to 100%.
  expect(fitted.zoom).toBeCloseTo(1, 2)
  expect(fitted.auto).toBe(true)

  // Nothing is remembered for the website afterwards, so a resize is the automatic fit's again.
  await page.evaluate((id) => window.harness.zoomAt(id, 600), id)
  await settlesOn(id, 0.6)
})

test("reset returns to 100% for this website and stays there", async () => {
  const id = await page.evaluate(() => window.harness.zoomPage(600))
  await settlesOn(id, 0.6)

  const reset = await page.evaluate((id) => window.harness.zoomDo(id, "reset"), id)
  expect(reset.zoom).toBe(1)
  expect(reset.auto).toBe(false)

  // A restart of the same page is still 100%: the reset was remembered, not just applied.
  const again = await page.evaluate((id) => window.harness.zoomDo(id, "in"), id)
  expect(again.zoom).toBeCloseTo(1.1, 2)
  expect(again.auto).toBe(false)
})

test("a page with no website to measure stays at 100%", async () => {
  const id = await page.evaluate(() => window.harness.zoomPage(600, "about:blank"))

  await page.waitForTimeout(600)
  expect((await zoomOf(id))?.zoom).toBe(1)
  expect((await zoomOf(id))?.auto).toBe(true)
})
