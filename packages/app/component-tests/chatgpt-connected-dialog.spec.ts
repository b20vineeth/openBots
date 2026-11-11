import { fileURLToPath } from "node:url"
import type { Page } from "@playwright/test"
import { expect, story } from "../../storybook/playwright/story"

const panel = (page: Page) => page.locator('[data-slot="global-dialog-panel"]')

type Mount = (id: string, options?: { globals?: Record<string, string> }) => Promise<unknown>

async function open(mount: Mount, page: Page, theme?: "light" | "dark") {
  await mount("app-dialog-chatgpt-welcome--connected", theme ? { globals: { theme } } : undefined)
  await page.getByRole("button", { name: "Open ChatGPT connected" }).click()
  await expect(panel(page)).toBeVisible()
  await expect(page.getByRole("button", { name: "Got it" })).toBeVisible()
  return panel(page)
}

const settle = (page: Page) =>
  page.waitForFunction(() => document.getAnimations().every((animation) => animation.playState !== "running"))

story.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
})

story("chatgpt connected uses the shared popup at a centered 420px width", async ({ mount, page }) => {
  const dialog = await open(mount, page)

  const box = await dialog.boundingBox()
  const viewport = page.viewportSize()

  expect(box?.width).toBe(420)
  expect(Math.abs((box?.x ?? 0) + (box?.width ?? 0) / 2 - (viewport?.width ?? 0) / 2)).toBeLessThanOrEqual(1)
  expect(Math.abs((box?.y ?? 0) + (box?.height ?? 0) / 2 - (viewport?.height ?? 0) / 2)).toBeLessThanOrEqual(1)

  await expect(dialog).toHaveCSS("border-radius", "16px")

  const header = dialog.locator('[data-slot="global-dialog-header"]')
  const padding = await header.evaluate((element) => {
    const style = getComputedStyle(element)

    return { top: style.paddingTop, left: style.paddingLeft }
  })
  expect(padding).toEqual({ top: "24px", left: "24px" })

  const title = dialog.locator('[data-slot="global-dialog-title"]')
  await expect(title).toHaveCSS("font-size", "18px")
  await expect(title).toHaveCSS("line-height", "24px")
  await expect(title).toContainText("ChatGPT connected")

  await expect(dialog.locator('[data-slot="global-dialog-icon"] svg')).toBeVisible()
  await expect(dialog.locator(".chatgpt-connected-badge")).toBeVisible()
})

story("chatgpt connected keeps its copy, primary action and settings link", async ({ mount, page }) => {
  const dialog = await open(mount, page)

  await expect(dialog).toContainText("Eligible requests in OpenBots can use your ChatGPT plan.")

  const link = dialog.getByRole("link", { name: "Manage usage in ChatGPT settings" })
  await expect(link).toHaveAttribute("href", "https://chatgpt.com/settings/usage")
  await expect(link).toHaveAttribute("target", "_blank")
  await expect(link).toHaveAttribute("rel", "noopener noreferrer")

  const colors = await page.evaluate(() => {
    const button = document.querySelector<HTMLElement>('[data-slot="global-dialog-footer"] button')
    const probe = document.createElement("div")
    probe.style.backgroundColor = "var(--ob-btn-primary)"
    document.body.appendChild(probe)
    const primary = getComputedStyle(probe).backgroundColor
    probe.remove()

    return button
      ? { variant: button.dataset.variant, background: getComputedStyle(button).backgroundColor, primary }
      : undefined
  })

  expect(colors?.variant).toBe("primary")
  expect(colors?.background).toBe(colors?.primary)
  expect(colors?.background).not.toBe("rgb(0, 0, 0)")
})

story("chatgpt connected focuses Got it and dismisses by action or Escape", async ({ mount, page }) => {
  await open(mount, page)
  const gotIt = page.getByRole("button", { name: "Got it" })

  await expect(gotIt).toBeFocused()

  await gotIt.click()
  await expect(panel(page)).toBeHidden()

  await page.getByRole("button", { name: "Open ChatGPT connected" }).click()
  await expect(panel(page)).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(panel(page)).toBeHidden()
})

story("chatgpt connected reads in both themes", async ({ mount, page }) => {
  const read = async (theme: "light" | "dark") => {
    await open(mount, page, theme)
    await page.waitForFunction((value) => document.documentElement.classList.contains(value), theme)
    await settle(page)
    await page.screenshot({
      path: fileURLToPath(new URL(`../../../doc/chatgpt-connected-${theme}.png`, import.meta.url)),
    })

    return panel(page).evaluate((element) => {
      const style = getComputedStyle(element)

      return { background: style.backgroundColor, color: style.color }
    })
  }

  const light = await read("light")
  const dark = await read("dark")

  expect(light.background).not.toBe(dark.background)
  expect(light.color).not.toBe(dark.color)
})
