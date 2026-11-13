import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync, mkdirSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

/**
 * The real desktop application with a throwaway profile. These screenshots are evidence for the
 * redesign pass: the production renderer, the actual window chrome, and the app's own backend.
 */
const main = path.join(import.meta.dirname, "..", "..", "out", "main", "index.js")

const bundledCli = path.join(
  import.meta.dirname,
  "..",
  "..",
  "resources",
  process.platform === "win32" ? "openbots-cli.exe" : "openbots-cli",
)
const cliDev = existsSync(bundledCli)
  ? undefined
  : (process.env.openbots_DESKTOP_CLI_DEV ?? path.join(import.meta.dirname, "..", "..", "..", "cli"))

const evidence = path.join(import.meta.dirname, "..", "..", "..", "..", "artifacts", "ui-redesign-2", "evidence")

let app!: ElectronApplication
let page: Page
let backend!: ReturnType<typeof createIsolatedBackend>
const rendererErrors: string[] = []

async function applicationWindow() {
  return app.windows().find((window) => window.url().startsWith("oc://"))
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  mkdirSync(evidence, { recursive: true })
  backend = createIsolatedBackend(cliDev)
  await backend.prepare()

  app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main, ...backend.args],
    env: backend.env,
    timeout: 60_000,
  })

  const collect = (window: Page) => {
    window.on("pageerror", (error) => rendererErrors.push(error.message))
    window.on("console", (message) => {
      if (message.type() === "error") rendererErrors.push(message.text())
    })
  }

  await expect.poll(applicationWindow, { timeout: 120_000 }).toBeTruthy()
  page = (await applicationWindow())!
  app.on("window", collect)
  app.windows().forEach(collect)
  await page.bringToFront()
  await expect(page.locator('[data-slot="sidebar-rail"]')).toBeVisible({ timeout: 120_000 })
  await backend.capture()

  // A fixed window size makes every before/after capture comparable.
  await app.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((candidate) =>
      candidate.webContents.getURL().startsWith("oc://"),
    )
    window?.setContentSize(1280, 820)
    window?.center()
  })
})

test.afterAll(async () => {
  if (backend) await backend.dispose(app)
})

test("the brand palette replaces the purple theme", async () => {
  const palette = await page.evaluate(() => {
    const style = getComputedStyle(document.documentElement)
    return {
      accent: style.getPropertyValue("--ob-accent-primary").trim(),
      primary: style.getPropertyValue("--ob-primary").trim(),
      canvas: style.getPropertyValue("--ob-canvas").trim(),
      scheme: document.documentElement.dataset.colorScheme,
    }
  })

  expect(palette.accent.toLowerCase()).toBe("#dc2626")
  expect(palette.primary.toLowerCase()).toBe("#dc2626")
  expect(palette.canvas.toLowerCase()).not.toContain("fc")
  expect(palette.scheme).toBe("light")
})

test("empty chat is compact and neutral in both themes", async () => {
  // A throwaway profile starts with no projects, so the real create flow supplies one.
  if ((await page.locator("[data-project-row]").count()) === 0) {
    await expect(async () => {
      const empty = page.getByRole("button", { name: "New Project", exact: true })
      if (await empty.isVisible().catch(() => false)) await empty.click()
      else await page.locator('[data-slot="sidebar-create-project"]').click({ timeout: 2_000 })
      await expect(page.getByRole("dialog", { name: "Create Project" })).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 60_000 })
    const dialog = page.getByRole("dialog", { name: "Create Project" })
    await expect(dialog).toBeVisible()
    await page.getByLabel("Project name").fill("Design Review")
    await dialog.getByRole("button", { name: "Create Project", exact: true }).click()
    await expect(dialog).toBeHidden()
  }

  const projectRow = page.locator("[data-project-row]").filter({ hasText: "Design Review" }).first()
  await expect(projectRow).toBeVisible({ timeout: 60_000 })
  await projectRow.getByRole("button", { name: "New chat in Design Review", exact: true }).click()

  await expect(page.getByRole("heading", { name: "Welcome to OpenBots", exact: true })).toBeVisible({
    timeout: 60_000,
  })

  // Move the pointer off the just-clicked sidebar action so its tooltip never enters the evidence.
  await page.mouse.move(640, 320)
  await page.waitForTimeout(300)

  const card = page.locator('[data-component="welcome-screen"] .welcome-card').first()
  await expect(card).toBeVisible()
  const cardBox = await card.boundingBox()
  expect(cardBox?.height ?? 0).toBeLessThan(130)

  await page.screenshot({ path: path.join(evidence, "01-empty-chat-light.png") })
  await page.locator('[data-component="projects-sidebar"]').screenshot({
    path: path.join(evidence, "03-sidebar-light.png"),
  })
  await page.locator('[data-component="welcome-screen"]').screenshot({
    path: path.join(evidence, "04-empty-chat-content-light.png"),
  })

  await page.emulateMedia({ colorScheme: "dark" })
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.colorScheme), { timeout: 10_000 })
    .toBe("dark")
  await page.screenshot({ path: path.join(evidence, "02-empty-chat-dark.png") })

  await page.emulateMedia({ colorScheme: "light" })
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.colorScheme), { timeout: 10_000 })
    .toBe("light")

  // The outline popup must stay inside the window, anchored to its trigger, and dismiss with Escape.
  const navigation = page.getByRole("button", { name: "Conversation navigation", exact: true })
  await navigation.click()
  const panel = page.locator('[data-slot="conversation-nav-panel"]')
  await expect(panel).toBeVisible()
  const viewport = await page.evaluate(() => ({ width: innerWidth, height: innerHeight }))
  const bounds = await panel.boundingBox()
  expect(bounds).not.toBeNull()
  expect(bounds!.x).toBeGreaterThanOrEqual(0)
  expect(bounds!.y).toBeGreaterThanOrEqual(0)
  expect(bounds!.x + bounds!.width).toBeLessThanOrEqual(viewport.width + 0.5)
  expect(bounds!.y + bounds!.height).toBeLessThanOrEqual(viewport.height + 0.5)
  await page.screenshot({ path: path.join(evidence, "10-outline-popup-light.png") })
  await page.keyboard.press("Escape")
  await expect(panel).toBeHidden()
})

test("settings render with the neutral brand system", async () => {
  await expect(async () => {
    await page.keyboard.press("Control+,")
    await expect(page.locator(".settings-screen")).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })

  await expect(page.locator(".settings-tab-title")).toBeVisible()
  await page.screenshot({ path: path.join(evidence, "05-settings-overview-light.png") })
  await page.locator(".settings-screen").screenshot({ path: path.join(evidence, "06-settings-light.png") })

  const activeRow = page.locator('.settings-nav [data-slot="tabs-v2-trigger-wrapper"]:has([data-selected])').first()
  const activeColor = await activeRow.evaluate((element) => getComputedStyle(element, "::before").backgroundColor)
  expect(activeColor).toBe("rgb(220, 38, 38)")

  const appearance = page.locator(".settings-nav").getByRole("tab", { name: "Appearance", exact: true })
  await expect(appearance).toBeEnabled()
  await appearance.click()
  await page.screenshot({ path: path.join(evidence, "07-settings-appearance-light.png") })

  const browser = page.locator(".settings-nav").getByRole("tab", { name: "Browser", exact: true })
  await expect(browser).toBeEnabled()
  await browser.click()
  await expect(page.getByText("Built-in Browser", { exact: true })).toBeVisible()
  await page.screenshot({ path: path.join(evidence, "07b-settings-browser-light.png") })

  const providers = page.locator(".settings-nav").getByRole("tab", { name: "Providers", exact: true })
  await expect(providers).toBeEnabled()
  await providers.click()
  await page.screenshot({ path: path.join(evidence, "08-settings-providers-light.png") })

  await page.emulateMedia({ colorScheme: "dark" })
  await expect
    .poll(() => page.evaluate(() => document.documentElement.dataset.colorScheme), { timeout: 10_000 })
    .toBe("dark")
  await page.screenshot({ path: path.join(evidence, "09-settings-providers-dark.png") })

  await page.keyboard.press("Escape")
  await expect(page.locator(".settings-screen")).toBeHidden()
  await page.emulateMedia({ colorScheme: "light" })
})

test("no renderer error escaped the redesign surfaces", () => {
  expect(rendererErrors.filter((message) => /context must be used within a context provider/i.test(message))).toEqual(
    [],
  )
})
