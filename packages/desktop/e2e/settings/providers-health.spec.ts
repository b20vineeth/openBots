import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync, mkdirSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

/**
 * The real desktop application: built main process, production renderer, and the isolated backend it
 * starts for a throwaway profile. The provider page must render its health region and navigation must
 * stay responsive even while the health read is outstanding.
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

const artifacts = path.join(import.meta.dirname, "artifacts")

let app: ElectronApplication
let page: Page
let backend!: ReturnType<typeof createIsolatedBackend>
const rendererErrors: string[] = []

async function applicationWindow() {
  return app.windows().find((window) => window.url().startsWith("oc://"))
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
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
  await expect.poll(applicationWindow, { timeout: 90_000 }).toBeTruthy()
  page = (await applicationWindow())!
  collect(page)
})

test.afterAll(async () => {
  // A renderer that is still booting can hold close open; teardown must never mask the test result.
  await Promise.race([app?.close().catch(() => undefined), new Promise((resolve) => setTimeout(resolve, 15_000))])
  await backend?.stop().catch(() => undefined)
})

test("Providers shows health and never blocks settings navigation", async () => {
  mkdirSync(artifacts, { recursive: true })

  await page.getByRole("button", { name: "Settings", exact: true }).click()
  const settings = page.getByTestId("settings-screen")
  await expect(settings).toBeVisible({ timeout: 60_000 })

  const nav = settings.locator(".settings-nav")
  await nav.getByRole("tab", { name: "Providers", exact: true }).click()
  await expect(page.locator('[data-component="connected-providers-section"]')).toBeVisible({ timeout: 60_000 })

  await page.screenshot({ path: path.join(artifacts, "providers-health-light.png") })

  // A different settings page must open while the provider health read is outstanding.
  await nav.getByRole("tab", { name: "Appearance", exact: true }).click()
  await expect(page.locator('[data-component="connected-providers-section"]')).toBeHidden()

  await page.emulateMedia({ colorScheme: "dark" })
  await nav.getByRole("tab", { name: "Providers", exact: true }).click()
  await expect(page.locator('[data-component="connected-providers-section"]')).toBeVisible({ timeout: 60_000 })
  await page.screenshot({ path: path.join(artifacts, "providers-health-dark.png") })

  expect(rendererErrors).toEqual([])
})
