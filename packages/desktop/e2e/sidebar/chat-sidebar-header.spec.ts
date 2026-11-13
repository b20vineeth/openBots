import { expect, test } from "@playwright/test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * The chat sidebar's header after the redesign.
 *
 * The panel no longer carries a "Chat" heading, a chat dropdown or a "New chat" button: creating a project and
 * searching its conversations are the two controls that stay, and both have to work in the real application.
 */
const provider = createProviderFixture()
const project = "Header Project"
const conversation = "Header Alpha"
const artifacts = path.join(import.meta.dirname, "artifacts")
const directory = mkdtempSync(path.join(tmpdir(), "openbots-sidebar-header-"))

let harness: ReturnType<typeof createQuoteHarness>

const shell = () => harness.page!
const panel = () => shell().locator('[data-slot="sidebar-panel"]')
const search = () => panel().locator('[data-slot="sidebar-search"]')
const clear = () => panel().locator('[data-slot="sidebar-search-clear"]')

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  provider.setChat("The sidebar header keeps the workspace intact.")
  harness = createQuoteHarness(provider, { artifacts })
  await harness.launch()

  const created = (await harness.createProjectAt(project, directory)) as { id: string }
  await harness.client().post("/api/session", {
    projectV2ID: created.id,
    location: { directory },
    title: conversation,
  })
  await shell().reload()
  await expect(panel()).toBeVisible({ timeout: 120_000 })
})

test.afterAll(async () => {
  await harness.close()
})

test("drops the chat heading, dropdown and New chat button", async () => {
  await expect(panel()).toBeVisible()
  // The heading and its menu are gone, together with the button that opened a new chat from the header.
  await expect(panel().getByText("Chat", { exact: true })).toHaveCount(0)
  await expect(panel().getByRole("button", { name: "OpenBots menu", exact: true })).toHaveCount(0)
  await expect(panel().getByRole("button", { name: "New chat", exact: true })).toHaveCount(0)
  // The two controls that replace them are the first things in the panel.
  await expect(panel().locator('[data-slot="sidebar-create-project"]')).toBeVisible()
  await expect(search()).toBeVisible()
  await expect(search()).toHaveAttribute("placeholder", "Search")
  await harness.capture("sidebar-header-light")
})

test("creates a project from the header and activates it", async () => {
  await panel().locator('[data-slot="sidebar-create-project"]').click()
  const name = shell().locator("#project-name")
  await expect(name).toBeVisible({ timeout: 30_000 })
  await name.fill("Header Second Project")
  await shell().getByRole("button", { name: "Create Project", exact: true }).click()
  await expect(panel().locator("[data-project-row]").filter({ hasText: "Header Second Project" })).toBeVisible({
    timeout: 60_000,
  })
})

test("filters conversations and reports an empty result", async () => {
  await search().click()
  await shell().keyboard.type("zzzz no such conversation")
  await expect(panel().locator('[data-slot="sidebar-search-empty"]')).toBeVisible({ timeout: 20_000 })
  await expect(panel().locator('[data-slot="sidebar-search-empty"]')).toContainText("zzzz no such conversation")

  await clear().click()
  await expect(panel().locator('[data-slot="sidebar-search-empty"]')).toHaveCount(0)
  await expect(search()).toHaveValue("")
  // The existing conversation is reachable again once the query is cleared.
  await expect(panel().getByText(conversation, { exact: true })).toBeVisible({ timeout: 20_000 })
})

test("keeps the header readable in dark theme and a narrow window", async () => {
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await expect(panel()).toBeVisible({ timeout: 60_000 })
  await expect(search()).toBeVisible()
  await harness.capture("sidebar-header-dark")

  await harness.resize(900, 700)
  await expect(panel()).toBeVisible()
  await expect(search()).toBeVisible()
  const overflow = await panel().evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await harness.capture("sidebar-header-narrow-dark")
})
