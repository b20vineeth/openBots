import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { allowElectronSandbox } from "../support/electron-access"
import { captureEvidence } from "../support/evidence"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

/**
 * The real-world acceptance scenarios, run the way a user experiences them: a chat card asks the host
 * for a page, real Chromium loads a local site, and the page is driven through the same input path a
 * mouse and keyboard use. Only the model that would write the browser call is absent; every browser
 * action below reaches the page the way the agent's tool call does, at the host's navigation and input
 * boundary.
 */
const shots = path.join(import.meta.dirname, "..", "..", "..", "..", "node_modules", ".cache", "browser-e2e")

const main = path.join(import.meta.dirname, "out", "main", "index.mjs")

const SESSION = "ses_acceptance"

const TAB = `tab_${"c".repeat(8)}-cccc-4ccc-8ccc-${"c".repeat(12)}`

type Rect = { x: number; y: number; width: number; height: number }

type State = { bounds: Rect; visible: boolean; url: string; title: string }

let app: ElectronApplication

let page: Page

let zoom = 1

let origin = ""

const near = (actual: number, expected: number, tolerance = 2) => Math.abs(actual - expected) <= tolerance

const state = (id: string) => page.evaluate((id) => window.harness.state(id), id) as Promise<State | undefined>

const text = (id: string) => page.evaluate((id) => window.harness.text(id), id) as Promise<string | undefined>

const views = () => page.evaluate(() => window.harness.views()) as Promise<string[]>

const windows = () => app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)

const scroll = (id: string, y: number) =>
  page.evaluate(({ id, y }) => window.harness.viewEval(id, `window.scrollTo(0, ${y})`), { id, y })

const scrollY = (id: string) =>
  page.evaluate((id) => window.harness.viewEval(id, "window.scrollY") as Promise<number>, id)

/** The card's viewport box in DIPs, which is the space native bounds are measured in. */
async function box(key: string) {
  const rect = (await page.evaluate((key) => window.harnessUI.viewportRect(key), key)) as Rect | undefined

  return rect && { x: rect.x * zoom, y: rect.y * zoom, width: rect.width * zoom, height: rect.height * zoom }
}

/** Waits until a page is on screen exactly where the card's viewport is. */
async function presented(id: string, key: string) {
  await expect
    .poll(
      async () => {
        const target = await box(key)
        const value = await state(id)

        if (!target || !value?.visible) return false

        return (
          near(value.bounds.x, target.x) &&
          near(value.bounds.y, target.y) &&
          near(value.bounds.width, target.width) &&
          near(value.bounds.height, target.height)
        )
      },
      { timeout: 15_000 },
    )
    .toBe(true)
}

async function mount(key: string) {
  // The tab exists first, the way `browser.tabs.open` creates it before a card can name it.
  const tab = await page.evaluate(
    ({ sessionID, tabID }) => window.harness.open(sessionID, tabID),
    { sessionID: SESSION, tabID: TAB },
  )

  await page.evaluate(
    ({ key, sessionID, tabID, url }) => window.harnessUI.mount(key, { sessionID, tabID, url }),
    { key, sessionID: SESSION, tabID: TAB, url: `${origin}/site` },
  )
  await presented(tab.embed, key)

  return tab.embed as string
}

/** Loads a URL the way an agent's navigation reaches the host, including one that cannot load. */
async function navigate(id: string, url: string) {
  await page.evaluate(
    ({ id, url }) =>
      window.harness.navigate(id, url).then(
        () => "loaded",
        () => "failed",
      ),
    { id, url },
  )
}

const control = (key: string) =>
  page.locator(`[data-card="${key}"] [data-component="embedded-browser-card"]`).getAttribute("data-control-state")

const headerURL = (key: string) => page.locator(`[data-card="${key}"] [data-slot="embedded-browser-header"]`).innerText()

/** Clicks an element where the page says it is, through the native input path. */
async function click(id: string, selector: string) {
  const rect = (await page.evaluate(
    ({ id, selector }) =>
      window.harness.viewEval(
        id,
        `(() => { const element = document.querySelector(${JSON.stringify(selector)});
          if (!element) return undefined;
          element.scrollIntoView({ block: "center" });
          const box = element.getBoundingClientRect();
          return { x: box.x, y: box.y, width: box.width, height: box.height } })()`,
      ),
    { id, selector },
  )) as Rect | undefined

  if (!rect) throw new Error(`no element ${selector}`)
  await page.evaluate(
    ({ id, x, y }) => window.harness.click(id, x, y),
    { id, x: Math.round(rect.x + rect.width / 2), y: Math.round(rect.y + rect.height / 2) },
  )
}

/** Types into the page through real character events, after the user's click focused the field. */
async function type(id: string, selector: string, value: string) {
  await click(id, selector)
  await page.evaluate(({ id, value }) => window.harness.type(id, value), { id, value })
}

async function title(id: string, expected: string) {
  await expect.poll(async () => (await state(id))?.title, { timeout: 15_000 }).toBe(expected)
}

async function shot(name: string) {
  const data = await page.evaluate(() => window.harness.windowShot())

  if (!data) return
  const info = test.info()
  await captureEvidence({
    name,
    feature: "browser",
    testCaseID: info.title,
    executionID: info.testId,
    base64: data,
    source: "window",
  })
  await mkdir(shots, { recursive: true })
  await writeFile(path.join(shots, `${name}.png`), Buffer.from(data, "base64"))
}

test.beforeEach(async () => {
  allowElectronSandbox(path.dirname(String(electronPath)))
  app = await electron.launch({ executablePath: electronPath as unknown as string, args: [main] })
  page = await app.firstWindow()
  await page.waitForFunction(() => typeof window.harnessUI !== "undefined")
  zoom = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor())
  origin = new URL(await page.evaluate(() => window.harness.fixtureURL())).origin
})

test.afterEach(async () => {
  await app?.close()
})

test("scenario 1: a site the chat asks for loads in the card and its real title comes back", async () => {
  const id = await mount("A")

  await navigate(id, `${origin}/site`)
  await title(id, "OpenBots Acceptance Site")

  // The page the chat reads is the document that is actually on screen.
  expect(await text(id)).toContain("OpenBots Acceptance Site")
  expect((await state(id))?.url).toBe(`${origin}/site`)
  await presented(id, "A")
  // The card's header reports the page the user is looking at, with no address bar to edit.
  expect(await headerURL("A")).toContain("127.0.0.1")
  expect(await page.locator('[data-card="A"] input').count()).toBe(0)
  // Nothing opened a window of its own.
  expect(await windows()).toBe(1)
  expect(await views()).toEqual([id])
  await shot("acceptance-site")
})

test("scenario 2: a search runs and the first result opens in the same page", async () => {
  const id = await mount("A")
  await navigate(id, `${origin}/site`)
  await title(id, "OpenBots Acceptance Site")

  await type(id, "#q", "Spring Boot documentation")
  await page.evaluate((id) => window.harness.key(id, "Enter"), id)
  await expect.poll(async () => (await state(id))?.url, { timeout: 15_000 }).toContain("/site/search")
  await expect.poll(async () => (await state(id))?.title, { timeout: 15_000 }).toBe("Results for Spring Boot documentation")

  const results = await text(id)
  expect(results).toContain("Spring Boot Reference Documentation")
  expect(results).toContain("Installing Spring Boot")
  expect(results).toContain("Spring Boot Security")

  await click(id, "#r1")
  await title(id, "Spring Boot Reference Documentation")
  expect((await state(id))?.url).toBe(`${origin}/site/docs/spring-boot/intro`)
  // Searching and opening a result did not make a second page.
  expect(await views()).toEqual([id])
})

test("scenario 3: a documentation walk stays in one page and keeps its history", async () => {
  const id = await mount("A")
  await navigate(id, `${origin}/site`)
  await title(id, "OpenBots Acceptance Site")

  await click(id, "#docs")
  await title(id, "Spring Boot Reference Documentation")
  await click(id, "#next")
  await title(id, "Installing Spring Boot")

  const steps = await text(id)
  expect(steps).toContain("Install a Java Development Kit.")
  expect(steps).toContain("Add the Spring Boot starter dependency.")
  expect(steps).toContain("Run the application with the Maven or Gradle plugin.")

  // The card's own back/forward move this page, not a new one.
  const back = await page.evaluate(
    ({ sessionID, tabID }) => window.harness.history(sessionID, tabID, "back"),
    { sessionID: SESSION, tabID: TAB },
  )

  expect(back).toMatchObject({ tabID: TAB, canGoBack: true, canGoForward: true })
  await title(id, "Spring Boot Reference Documentation")

  const forward = await page.evaluate(
    ({ sessionID, tabID }) => window.harness.history(sessionID, tabID, "forward"),
    { sessionID: SESSION, tabID: TAB },
  )

  expect(forward.canGoBack).toBe(true)
  await title(id, "Installing Spring Boot")
  expect(await views()).toEqual([id])
})

test("scenario 4: the user takes control mid-task, types in the page, and hands it back unchanged", async () => {
  const id = await mount("A")
  await navigate(id, `${origin}/site/docs/spring-boot/install`)
  await title(id, "Installing Spring Boot")
  expect(await control("A")).toBe("AI_CONTROL")

  await page.locator('[data-card="A"] [data-slot="take-control-button"]').click()
  await expect.poll(() => control("A"), { timeout: 10_000 }).toBe("USER_CONTROL")
  await page.locator('[data-card="A"] [data-slot="return-control-button"]').waitFor({ state: "visible" })

  // The user's own navigation and typing reach the same live page.
  await click(id, "#nav-security")
  await title(id, "Spring Boot Security")
  expect((await text(id))?.length).toBeGreaterThan(0)

  await page.locator('[data-card="A"] [data-slot="return-control-button"]').click()
  await expect.poll(() => control("A"), { timeout: 10_000 }).toBe("AI_CONTROL")

  // Handing the page back kept it: same embed, same URL, same live document.
  expect(await views()).toEqual([id])
  expect((await state(id))?.url).toBe(`${origin}/site/docs/spring-boot/security`)
  // A newly authorized action continues in that page.
  await navigate(id, `${origin}/site/docs/spring-boot/intro`)
  await title(id, "Spring Boot Reference Documentation")
  expect(await views()).toEqual([id])
  await shot("acceptance-takeover")
})

test("scenario 6: leaving the chat and coming back shows the same page where the user left it", async () => {
  const id = await mount("A")
  await navigate(id, `${origin}/site/docs/spring-boot/install`)
  await title(id, "Installing Spring Boot")
  await scroll(id, 900)
  await expect.poll(() => scrollY(id), { timeout: 10_000 }).toBeGreaterThan(800)

  // Chat A goes away, then comes back: the page belongs to the tab, not to the card.
  await page.evaluate(() => window.harnessUI.unmount("A"))
  await expect.poll(async () => (await state(id))?.visible, { timeout: 10_000 }).toBe(false)

  const again = await mount("A")
  expect(again).toBe(id)
  expect((await state(id))?.url).toBe(`${origin}/site/docs/spring-boot/install`)
  expect(await scrollY(id)).toBeGreaterThan(800)
  expect(await views()).toEqual([id])
})

test("scenario 8b: a tab closed while its page is still loading leaves nothing behind", async () => {
  const id = await mount("A")
  await navigate(id, `${origin}/site`)
  await title(id, "OpenBots Acceptance Site")

  // Start a slow document, then close the tab before it arrives.
  const pending = navigate(id, `${origin}/site/slow`)
  await page.evaluate(({ sessionID, tabID }) => window.harness.close(sessionID, tabID), {
    sessionID: SESSION,
    tabID: TAB,
  })
  await pending

  expect(await views()).toEqual([])
  await expect
    .poll(
      () =>
        page.evaluate(
          ({ sessionID, tabID }) =>
            window.harness.lookup(sessionID, tabID).then(
              () => "answered",
              () => "refused",
            ),
          { sessionID: SESSION, tabID: TAB },
        ),
      { timeout: 10_000 },
    )
    .toBe("refused")
})

test("scenario 8: a page that cannot load says so and the same card recovers", async () => {
  const id = await mount("A")
  await navigate(id, `${origin}/site`)
  await title(id, "OpenBots Acceptance Site")

  // A host that cannot resolve: the failure lands in the page the card already shows.
  await navigate(id, "http://acceptance.invalid/")
  await expect.poll(async () => (await state(id))?.url, { timeout: 15_000 }).toContain("acceptance.invalid")

  // The card still owns a live page, so a recoverable failure leaves the user somewhere to go.
  expect(await views()).toEqual([id])
  expect((await state(id))?.visible).toBe(true)

  await navigate(id, `${origin}/site/docs/spring-boot/security`)
  await title(id, "Spring Boot Security")
  expect(await views()).toEqual([id])

  // A closed tab is gone from the host, and the card that named it presents nothing.
  await page.evaluate(({ sessionID, tabID }) => window.harness.close(sessionID, tabID), {
    sessionID: SESSION,
    tabID: TAB,
  })
  expect(await views()).toEqual([])
  await expect
    .poll(
      () =>
        page.evaluate(
          ({ sessionID, tabID }) =>
            window.harness.lookup(sessionID, tabID).then(
              () => "answered",
              () => "refused",
            ),
          { sessionID: SESSION, tabID: TAB },
        ),
      { timeout: 10_000 },
    )
    .toBe("refused")
  expect(await page.locator('[data-card="A"] [data-slot="embedded-browser-viewport"]').count()).toBe(1)
})
