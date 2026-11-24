import { expect, test } from "@playwright/test"
import path from "node:path"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

const provider = createProviderFixture()
const project = "Browser Settings"
const link = "[Open the example site](https://example.com/)"

let harness: ReturnType<typeof createQuoteHarness>

const shell = () => harness.page!
const navItem = (name: string) => shell().locator(".settings-nav").getByRole("tab", { name, exact: true })
const builtIn = () => shell().getByRole("radio", { name: /Built-in Browser/ })
const external = () => shell().getByRole("radio", { name: /External Browser/ })

async function openBrowserSettings() {
  await shell().getByRole("button", { name: "Settings", exact: true }).click()
  await expect(shell().locator(".settings-screen")).toBeVisible()
  await navItem("Browser").click()
  await expect(shell().locator(".settings-tab-title")).toHaveText("Browser")
}

async function clickLink() {
  const anchor = shell().getByRole("link", { name: "Open the example site", exact: true })

  await expect(anchor).toBeVisible({ timeout: 60_000 })
  await anchor.click()
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  provider.setChat(`Here is the site: ${link}`)
  harness = createQuoteHarness(provider)
  await harness.launch()
  // A project created without a root falls back to the home directory for its sessions, and the Git
  // snapshot of a real home directory can outlast the composer wait, so the project gets a fixture root.
  await harness.createProjectAt(project, path.join(harness.backend.root, "workspace", "browser-settings"))
  await harness.ask(project, "Give me a link to the example site")
})

test.afterAll(async () => {
  await harness.close()
  provider.stop()
})

test("built-in is the default and opens a website in the existing side browser", async () => {
  await openBrowserSettings()
  await expect(builtIn()).toBeChecked()
  await expect(external()).not.toBeChecked()
  await harness.capture("browser-settings-built-in")

  await shell().getByRole("button", { name: "Back to app", exact: true }).click()
  await expect(shell().locator(".settings-screen")).toBeHidden()

  // The pane attaches with the session, so a click made before that is retried rather than assumed.
  await expect(async () => {
    await clickLink()
    await expect(shell().locator("#browser-panel")).toBeVisible({ timeout: 3_000 })
  }).toPass({ timeout: 60_000 })

  await expect(shell().locator('[data-slot="browser-address-input"]')).toHaveValue(/example\.com/)
  expect(await harness.externalOpens()).toEqual([])
})

test("external mode records a system-browser launch and the choice survives a restart", async () => {
  await harness.interceptExternal()
  await openBrowserSettings()
  // The native radio input is visually clipped; the visible label is the control a person clicks.
  await shell().getByText("External Browser", { exact: true }).click()
  await expect(external()).toBeChecked()
  await harness.capture("browser-settings-external")

  await shell().getByRole("button", { name: "Back to app", exact: true }).click()
  await clickLink()
  await expect.poll(() => harness.externalOpens()).toContain("https://example.com/")

  await harness.restart()
  await openBrowserSettings()
  await expect(external()).toBeChecked()
  await expect(builtIn()).not.toBeChecked()

  expect(harness.logs.filter((log) => log.startsWith("[pageerror]"))).toEqual([])
})
