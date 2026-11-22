import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"
import { allowElectronSandbox } from "../support/electron-access"
import { captureEvidence } from "../support/evidence"

const main = path.join(import.meta.dirname, "out", "main", "index.mjs")

const artifacts = path.join(import.meta.dirname, "artifacts")

let app: ElectronApplication

let page: Page

let origin: string

type PopupInfo = {
  id: number
  title: string
  visible: boolean
  url: string
  toolbar: {
    title: string
    address: string
    error: boolean
    loading: boolean
    canGoBack: boolean
    canGoForward: boolean
  }
}

const popups = () => page.evaluate(() => window.harness.popupInfo() as Promise<PopupInfo[]>)

const open = (url: string) => page.evaluate((url) => window.harness.popupOpen(url), url)

const act = (action: string) => page.evaluate((action) => window.harness.popupAct(action), action)

const navigate = (url: string) => page.evaluate((url) => window.harness.popupNavigate(url), url)

const viewText = (id: string, script: string) =>
  page.evaluate(
    ({ id, script }) => window.harness.viewEval(id, script) as Promise<string | undefined>,
    { id, script },
  )

async function shot(name: string, theme: "light" | "dark") {
  await app.evaluate(({ nativeTheme }, theme) => {
    nativeTheme.themeSource = theme
  }, theme)
  await page.waitForTimeout(300)
  const data = await page.evaluate(() => window.harness.popupShot())

  if (!data) throw new Error("the popup could not be captured")
  const info = test.info()
  await captureEvidence({
    name,
    feature: "browser",
    testCaseID: info.title,
    executionID: info.testId,
    image: Buffer.from(data, "base64"),
    source: "window",
  })
  await mkdir(artifacts, { recursive: true })
  await writeFile(path.join(artifacts, `${name}.png`), Buffer.from(data, "base64"))
}

test.beforeEach(async () => {
  allowElectronSandbox(path.dirname(String(electronPath)))
  app = await electron.launch({ executablePath: electronPath as unknown as string, args: [main] })
  page = await app.firstWindow()
  await page.waitForFunction(() => typeof window.harness !== "undefined")
  origin = new URL(await page.evaluate(() => window.harness.fixtureURL())).origin
})

test.afterEach(async () => {
  await page.evaluate(() => window.harness.popupCloseAll()).catch(() => undefined)
  await app?.close()
})

test("an approved window.open opens a managed popup with browser chrome", async () => {
  const embed = await open("/popup?target=/popup-target")

  await expect.poll(async () => (await popups()).length).toBe(1)
  await expect.poll(async () => (await popups())[0]?.url).toContain("/popup-target")
  await expect.poll(async () => (await popups())[0]?.toolbar.address).toContain("/popup-target")
  const popup = (await popups())[0]!

  expect(popup.visible).toBe(true)
  expect(popup.title).toBe("Popup target")
  expect(popup.toolbar.title).toBe("Popup target")
  expect(popup.toolbar.error).toBe(false)
  expect(popup.toolbar.canGoBack).toBe(false)
  expect(popup.toolbar.canGoForward).toBe(false)

  // The popup's own toolbar drives its page history.
  await navigate(`${origin}/popup-target-two`)
  await expect.poll(async () => (await popups())[0]?.url).toContain("/popup-target-two")
  await expect.poll(async () => (await popups())[0]?.toolbar.canGoBack).toBe(true)

  await act("back")
  await expect.poll(async () => (await popups())[0]?.url).toMatch(/\/popup-target$/)
  await act("forward")
  await expect.poll(async () => (await popups())[0]?.url).toContain("/popup-target-two")

  // The opener stays on its own page in the harness window.
  expect(await viewText(embed, "document.getElementById('result')?.textContent")).toBe("opened")

  await shot("popup-dark", "dark")
  const pageShot = await page.evaluate(() => window.harness.popupPageShot())

  if (pageShot) {
    const info = test.info()
    await captureEvidence({
      name: "popup-page",
      feature: "browser",
      testCaseID: info.title,
      executionID: info.testId,
      base64: pageShot,
      source: "browser-tab",
    })
    await mkdir(artifacts, { recursive: true })
    await writeFile(path.join(artifacts, "popup-page.png"), Buffer.from(pageShot, "base64"))
  }

  await shot("popup-light", "light")

  await act("close")
  await expect.poll(async () => (await popups()).length).toBe(0)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
})

test("closing the parent cleans up the popups it owns", async () => {
  await open("/popup?target=/popup-target")
  await expect.poll(async () => (await popups()).length).toBe(1)

  await page.evaluate(() => window.harness.popupCloseAll())

  await expect.poll(async () => (await popups()).length).toBe(0)
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
})

test("a page cannot grow popups past the budget", async () => {
  const embed = await open("/popup-many?count=8")

  await expect.poll(async () => (await popups()).length).toBe(4)
  await expect
    .poll(() => viewText(embed, "document.getElementById('result')?.textContent"))
    .toBe("4 opened of 8")

  await page.evaluate(() => window.harness.popupCloseAll())
  await expect.poll(async () => (await popups()).length).toBe(0)
})

test("a dangerous scheme never opens a window", async () => {
  const embed = await open("/popup-scheme")

  await expect
    .poll(() => viewText(embed, "document.getElementById('result')?.textContent"))
    .toBe("blocked")
  expect(await popups()).toHaveLength(0)
})

test("an OAuth popup keeps the opener's session", async () => {
  const embed = await open("/popup?target=/oidc/authorize")

  await expect.poll(async () => (await popups())[0]?.toolbar.title).toBe("OIDC authenticated")

  // The HttpOnly SameSite cookie the popup's flow set is in the opener's partition too.
  await page.evaluate(
    ({ id, url }) => window.harness.navigate(id, url),
    { id: embed, url: `${origin}/oidc/callback` },
  )
  await expect.poll(() => viewText(embed, "document.title")).toBe("OIDC authenticated")

  await act("close")
  await expect.poll(async () => (await popups()).length).toBe(0)
})

test("a popup that cannot load shows an error and can retry", async () => {
  await open("/popup?target=http://127.0.0.1:1/unreachable")

  await expect.poll(async () => (await popups())[0]?.toolbar.error).toBe(true)

  await act("retry")
  await expect.poll(async () => (await popups())[0]?.toolbar.error).toBe(true)

  await act("close")
  await expect.poll(async () => (await popups()).length).toBe(0)
})
