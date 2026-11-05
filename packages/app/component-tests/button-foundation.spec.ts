import { expect, story } from "../../storybook/playwright/story"

const dimensions = [
  { name: "Small button", height: 28, radius: "6px" },
  { name: "Medium button", height: 36, radius: "8px" },
  { name: "Large button", height: 40, radius: "8px" },
  { name: "Small icon", height: 28, radius: "6px" },
  { name: "Medium icon", height: 36, radius: "8px" },
  { name: "Large icon", height: 40, radius: "8px" },
] as const

story("button foundation uses the canonical sizes and icon dimensions", async ({ mount }) => {
  const root = await mount("ui-button-foundation--foundation")

  for (const control of dimensions) {
    const button = root.getByRole("button", { name: control.name, exact: true })
    const box = await button.boundingBox()

    expect(box?.height).toBe(control.height)
    await expect(button).toHaveCSS("border-radius", control.radius)
  }

  for (const name of ["Small icon", "Medium icon", "Large icon"]) {
    const control = root.getByRole("button", { name, exact: true })
    const box = await control.boundingBox()
    const icon = await control.locator('[data-slot="icon-svg"]').boundingBox()

    expect(box?.width).toBe(box?.height)
    expect(icon?.width).toBe(16)
    expect(icon?.height).toBe(16)
  }

  const split = root.locator('[data-component="split-button-v2"]')
  const splitBox = await split.boundingBox()
  const actionBox = await split.getByRole("button", { name: "Split action" }).boundingBox()
  const optionsBox = await split.getByRole("button", { name: "Split options" }).boundingBox()

  expect(splitBox?.height).toBe(28)
  expect(actionBox?.width).toBe(28)
  expect(optionsBox?.width).toBe(28)
})

story("button foundation exposes hover, selected, disabled, and loading states", async ({ mount, page }) => {
  const root = await mount("ui-button-foundation--foundation")

  const secondary = root.getByRole("button", { name: "Secondary button", exact: true })
  const hover = root.getByRole("button", { name: "Hover button", exact: true })
  const selected = root.getByRole("button", { name: "Selected button", exact: true })
  const disabled = root.getByRole("button", { name: "Disabled button", exact: true })
  const loading = root.getByRole("button", { name: "Loading button", exact: true })

  expect(await secondary.evaluate((element) => getComputedStyle(element).backgroundImage)).not.toBe(
    await hover.evaluate((element) => getComputedStyle(element).backgroundImage),
  )
  await expect(selected).toHaveAttribute("aria-pressed", "true")
  expect(await selected.evaluate((element) => getComputedStyle(element).borderTopColor)).not.toBe(
    await secondary.evaluate((element) => getComputedStyle(element).borderTopColor),
  )

  await expect(disabled).toBeDisabled()
  await expect(loading).toBeDisabled()
  await expect(loading).toHaveAttribute("aria-busy", "true")
  await expect(loading.locator('[data-slot="button-spinner"]')).toBeVisible()

  const loadingIcon = root.getByRole("button", { name: "Loading icon", exact: true })
  await expect(loadingIcon).toBeDisabled()
  await expect(loadingIcon).toHaveAttribute("aria-busy", "true")
  await expect(loadingIcon.locator('[data-slot="icon-button-spinner"]')).toBeVisible()

  const small = root.getByRole("button", { name: "Small button", exact: true })
  await small.focus()
  await page.keyboard.press("Tab")

  const medium = root.getByRole("button", { name: "Medium button", exact: true })
  await expect(medium).toBeFocused()
  await expect(medium).toHaveCSS("outline-style", "solid")
  await expect(medium).toHaveCSS("outline-width", "2px")
})

story("button foundation keeps its semantic colors in both themes", async ({ mount }) => {
  const read = async (theme: "light" | "dark") => {
    const root = await mount("ui-button-foundation--foundation", { globals: { theme } })
    const button = root.getByRole("button", { name: "Medium button", exact: true })

    return button.evaluate((element) => {
      const style = getComputedStyle(element)

      return { background: style.backgroundColor, color: style.color }
    })
  }

  const light = await read("light")
  const dark = await read("dark")

  expect(light.background).not.toBe(dark.background)
  expect(light.color).not.toBe(dark.color)
})
