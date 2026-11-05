import { expect, story } from "../../storybook/playwright/story"

story("dialog foundation uses the shared chrome and button scale", async ({ mount, page }) => {
  await mount("ui-global-dialog--foundation")

  const panel = page.locator('[data-slot="global-dialog-panel"]')
  await expect(panel).toBeVisible()
  await expect(panel).toHaveCSS("border-radius", "16px")

  const header = panel.locator('[data-slot="global-dialog-header"]')
  const padding = await header.evaluate((element) => {
    const style = getComputedStyle(element)

    return { top: style.paddingTop, left: style.paddingLeft }
  })
  expect(padding).toEqual({ top: "24px", left: "24px" })

  const close = panel.locator('[data-slot="global-dialog-close"]')
  const closeBox = await close.boundingBox()
  const closeIcon = await close.locator("svg").boundingBox()
  expect(closeBox?.width).toBe(28)
  expect(closeBox?.height).toBe(28)
  expect(closeIcon?.width).toBe(16)
  expect(closeIcon?.height).toBe(16)

  const title = panel.locator('[data-slot="global-dialog-title"]')
  await expect(title).toHaveCSS("font-size", "18px")
  await expect(title).toHaveCSS("line-height", "24px")

  for (const name of ["Cancel", "Save"]) {
    const button = panel.getByRole("button", { name, exact: true })
    const box = await button.boundingBox()

    expect(box?.height).toBe(36)
    await expect(button).toHaveCSS("border-radius", "8px")
  }
})

story("dialog foundation keeps its surface readable in both themes", async ({ mount, page }) => {
  const read = async (theme: "light" | "dark") => {
    await mount("ui-global-dialog--foundation", { globals: { theme } })
    const panel = page.locator('[data-slot="global-dialog-panel"]')
    await expect(panel).toBeVisible()

    return panel.evaluate((element) => {
      const style = getComputedStyle(element)

      return { background: style.backgroundColor, color: style.color }
    })
  }

  const light = await read("light")
  const dark = await read("dark")

  expect(light.background).not.toBe(dark.background)
  expect(light.color).not.toBe(dark.color)
})