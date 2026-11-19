import { expect, test, type Page } from "@playwright/test"
import { NO_PROVIDER } from "../utils/app"
import { assistantMessage, setupTimeline, textPart, userMessage, userText } from "../utils/timeline"
import { openSettings } from "../utils/workspace"

test.use({ serviceWorkers: "block" })

const fontSize = (locator: ReturnType<Page["locator"]>) =>
  locator.first().evaluate((element) => getComputedStyle(element).fontSize)

async function openGeneral(page: Page) {
  const settings = page.getByTestId("settings-screen")
  if (!(await settings.isVisible())) {
    await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: 30_000 })
    await page.keyboard.press("Control+,")
  }
  await expect(settings).toBeVisible({ timeout: 30_000 })
  await settings.getByRole("tab", { name: "General", exact: true }).click()
  await expect(settings.getByText("Appearance & Display", { exact: true })).toBeVisible()
  return settings
}

async function reloadGeneral(page: Page) {
  await page.reload()
  const settings = page.getByTestId("settings-screen")
  await expect(settings).toBeVisible({ timeout: 30_000 })
  await settings.getByRole("tab", { name: "General", exact: true }).click()
  await expect(settings.getByText("Appearance & Display", { exact: true })).toBeVisible()
  return settings
}

test("display preferences size chat and navigation text, persist, and reset", async ({ page }) => {
  await setupTimeline(page, {
    messages: [
      userMessage([userText("Measure this chat body.", { id: "prt_display_user" })]),
      assistantMessage([textPart("prt_display_answer", "Assistant chat body text for measurement.")]),
    ],
  })

  const chatText = page.locator('[data-slot="user-message-text"]').first()
  await expect(chatText).toBeVisible()
  const composer = page.locator('[data-component="composer-editor"]')
  await expect(composer).toBeEditable()

  // Defaults are 13px for chat and menus, and the chat cap is 14px.
  expect(await fontSize(chatText)).toBe("13px")
  expect(await fontSize(page.locator('[data-component="markdown"]'))).toBe("13px")
  expect(await fontSize(composer)).toBe("13px")

  const settings = await openGeneral(page)
  const chat = settings.locator('[data-action="settings-chat-font-size"] [role="slider"]')
  const menu = settings.locator('[data-action="settings-menu-font-size"] [role="slider"]')

  await expect(chat).toHaveAttribute("aria-valuenow", "13")
  await expect(menu).toHaveAttribute("aria-valuenow", "13")
  // Application zoom is a desktop capability; the web build has no native window to scale.
  await expect(settings.locator('[data-action="settings-app-zoom"]')).toHaveCount(0)

  await chat.focus()
  await chat.press("ArrowRight")
  await chat.press("ArrowRight")
  await expect(chat).toHaveAttribute("aria-valuenow", "14")
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ob-chat-font-size").trim()),
  ).toBe("14px")

  await menu.focus()
  await menu.press("ArrowRight")
  await menu.press("ArrowRight")
  await expect(menu).toHaveAttribute("aria-valuenow", "15")
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ob-menu-font-size").trim()),
  ).toBe("15px")
  expect(await fontSize(settings.locator(".settings-display-preview-menu"))).toBe("15px")
  expect(await fontSize(settings.locator(".settings-display-preview-thread"))).toBe("14px")
  // Real settings navigation follows the menu size too.
  expect(await fontSize(settings.locator('[data-slot="tabs-v2-trigger"]'))).toBe("15px")

  // The store writes the preference, not just the DOM variable.
  await expect
    .poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("settings.v3") ?? "{}").appearance?.chatFontSize))
    .toBe(14)

  // Reset restores the documented defaults and the chat surface follows it again.
  await settings.locator('[data-action="settings-display-reset"]').click()
  await expect(chat).toHaveAttribute("aria-valuenow", "13")
  await expect(menu).toHaveAttribute("aria-valuenow", "13")

  await settings.getByRole("button", { name: "Back to app", exact: true }).click()
  await expect(chatText).toBeVisible()
  expect(await fontSize(chatText)).toBe("13px")
  expect(await fontSize(page.locator('[data-component="markdown"]'))).toBe("13px")
})

test("display preferences survive a renderer restart", async ({ page }) => {
  await openSettings(page, {
    name: "Display demo",
    directory: "C:/Projects/display-demo",
    provider: NO_PROVIDER,
    seed: { tabs: [] },
  })

  const settings = await openGeneral(page)
  const chat = settings.locator('[data-action="settings-chat-font-size"] [role="slider"]')
  await chat.focus()
  await chat.press("ArrowDown")
  await expect(chat).toHaveAttribute("aria-valuenow", "12")

  const reloaded = await reloadGeneral(page)
  await expect(reloaded.locator('[data-action="settings-chat-font-size"] [role="slider"]')).toHaveAttribute(
    "aria-valuenow",
    "12",
  )
  expect(
    await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue("--ob-chat-font-size").trim()),
  ).toBe("12px")

  await reloaded.locator('[data-action="settings-display-reset"]').click()
  await expect(reloaded.locator('[data-action="settings-chat-font-size"] [role="slider"]')).toHaveAttribute(
    "aria-valuenow",
    "13",
  )
  await page.reload()
  await expect(page.getByTestId("settings-screen")).toBeVisible({ timeout: 30_000 })
  await page.getByTestId("settings-screen").getByRole("tab", { name: "General", exact: true }).click()
  await expect(page.locator('[data-action="settings-chat-font-size"] [role="slider"]')).toHaveAttribute(
    "aria-valuenow",
    "13",
  )
})
