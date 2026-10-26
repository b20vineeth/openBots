import { test, expect } from "@playwright/test"

const viewports = [
  { width: 640, height: 900, columns: 1 },
  { width: 768, height: 900, columns: 2 },
  { width: 1024, height: 900, columns: 2 },
  { width: 1280, height: 900, columns: 2 },
  { width: 1440, height: 900, columns: 3 },
  { width: 1920, height: 1080, columns: 3 },
]

test('capture settings light and dark phase B across viewports', async ({ page }) => {
  // Start at 1440
  await page.setViewportSize({ width: 1440, height: 900 });
  await page.goto("/")
  await page.keyboard.press("Control+,")
  await page.waitForSelector(".settings-screen", { timeout: 15000 })
  await page.waitForTimeout(1000)

  // Dark mode capture (default theme or explicit dark)
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "dark")
  })
  await page.waitForTimeout(500)

  const darkStyles = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    const screen = document.querySelector(".settings-screen")
    const cs = screen ? getComputedStyle(screen) : null
    const card = document.querySelector(
      '[data-component="settings-list"][data-layout="cards"] > [data-component="settings-row"]',
    )
    const cards = card ? getComputedStyle(card) : null
    const cautionCard = document.querySelector('[data-variant="caution"]')
    const cautions = cautionCard ? getComputedStyle(cautionCard) : null
    const segmented = document.querySelector('[data-component="settings-segmented-control"]')
    const segs = segmented ? getComputedStyle(segmented) : null
    const selected = document.querySelector('[data-slot="settings-segmented-control-item"][data-selected="true"]')
    const selectedStyles = selected ? getComputedStyle(selected) : null
    const select = document.querySelector('[data-slot="settings-select-trigger"]')
    const selectStyles = select ? getComputedStyle(select) : null

    return {
      screenBg: cs?.backgroundColor,
      screenColor: cs?.color,
      cardBg: cards?.backgroundColor,
      cardBorder: cards?.borderWidth,
      cautionBorderLeft: cautions?.borderLeftWidth,
      segmentedBg: segs?.backgroundColor,
      selectedBg: selectedStyles?.backgroundColor,
      selectBg: selectStyles?.backgroundColor,
      monoFont: getComputedStyle(document.querySelector(".settings-tab-header-badge")!).fontFamily,
      canvasToken: root.getPropertyValue("--ob-canvas").trim(),
      primaryToken: root.getPropertyValue("--ob-primary").trim(),
      settingsCanvasAlias: root.getPropertyValue("--settings-canvas-base").trim(),
    }
  })
  expect(darkStyles).toMatchObject({
    screenBg: "rgb(16, 19, 28)",
    screenColor: "rgb(224, 226, 239)",
    cardBg: "rgb(24, 27, 36)",
    segmentedBg: "rgb(50, 52, 62)",
    selectedBg: "rgb(59, 130, 246)",
    selectBg: "rgb(31, 36, 48)",
    canvasToken: "#10131c",
    primaryToken: "#adc6ff",
    settingsCanvasAlias: "var(--ob-canvas)",
  })
  expect(darkStyles.monoFont).toContain("JetBrains Mono")

  const selectTrigger = page.locator('[data-slot="settings-select-trigger"]').first()
  await selectTrigger.hover()
  await expect
    .poll(() => selectTrigger.evaluate((element) => getComputedStyle(element).borderColor))
    .toBe("rgb(173, 198, 255)")
  await selectTrigger.focus()
  await expect
    .poll(() => selectTrigger.evaluate((element) => getComputedStyle(element).outlineStyle))
    .toBe("solid")

  const unselectedSegment = page.locator('[data-slot="settings-segmented-control-item"]:not([data-selected])').first()
  await unselectedSegment.hover()
  await expect
    .poll(() => unselectedSegment.evaluate((element) => getComputedStyle(element).backgroundColor))
    .toBe("rgb(28, 31, 41)")

  await selectTrigger.evaluate((element) => element.setAttribute("disabled", ""))
  await expect.poll(() => selectTrigger.evaluate((element) => getComputedStyle(element).opacity)).toBe("0.5")
  await selectTrigger.evaluate((element) => element.removeAttribute("disabled"))
  await page.setViewportSize({ width: 1536, height: 1024 })
  await page.screenshot({ path: "../../doc/settings_dark_ds_01_1536x1024.png", fullPage: false })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.screenshot({ path: "../../doc/settings_dark_ds_01_1280x800.png", fullPage: false })

  // Light mode capture
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "light")
  })
  await page.waitForTimeout(500)

  const lightStyles = await page.evaluate(() => {
    const root = getComputedStyle(document.documentElement)
    const screen = document.querySelector(".settings-screen")
    const cs = screen ? getComputedStyle(screen) : null
    const card = document.querySelector(
      '[data-component="settings-list"][data-layout="cards"] > [data-component="settings-row"]',
    )
    const cards = card ? getComputedStyle(card) : null
    const select = document.querySelector('[data-slot="settings-select-trigger"]')
    const selectStyles = select ? getComputedStyle(select) : null
    return {
      screenBg: cs?.backgroundColor,
      screenColor: cs?.color,
      cardBg: cards?.backgroundColor,
      selectBg: selectStyles?.backgroundColor,
      canvasToken: root.getPropertyValue("--ob-canvas").trim(),
      sidebarToken: root.getPropertyValue("--ob-canvas-sidebar").trim(),
      borderToken: root.getPropertyValue("--ob-border").trim(),
      secondaryTextToken: root.getPropertyValue("--ob-text-secondary").trim(),
      primaryToken: root.getPropertyValue("--ob-primary").trim(),
    }
  })
  expect(lightStyles).toEqual({
    screenBg: "rgb(250, 248, 255)",
    screenColor: "rgb(19, 27, 46)",
    cardBg: "rgb(255, 255, 255)",
    selectBg: "rgb(255, 255, 255)",
    canvasToken: "#faf8ff",
    sidebarToken: "#f5f7fc",
    borderToken: "#e2e6f0",
    secondaryTextToken: "#52617a",
    primaryToken: "#1263f1",
  })
  await page.setViewportSize({ width: 1536, height: 1024 })
  await page.screenshot({ path: "../../doc/settings_light_ds_01_1536x1024.png", fullPage: false })
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.screenshot({ path: "../../doc/settings_light_ds_01_1280x800.png", fullPage: false })

  // Responsive verification
  for (const vp of viewports) {
    await page.setViewportSize({ width: vp.width, height: vp.height });
    await page.waitForTimeout(300);
    const layout = await page.evaluate(() => {
      const list = document.querySelector('[data-component="settings-list"][data-layout="cards"]')
      if (!list) return null
      const cs = getComputedStyle(list)
      return {
        columns: cs.gridTemplateColumns.split(' ').length,
        scrollWidth: document.documentElement.scrollWidth,
        clientWidth: document.documentElement.clientWidth,
      }
    })
    expect(layout?.scrollWidth).toBeLessThanOrEqual((layout?.clientWidth ?? 0) + 2)
    expect(layout?.columns, `${vp.width}px grid columns`).toBe(vp.columns)
  }

  await page.setViewportSize({ width: 1440, height: 900 })
  await page.getByRole("tab", { name: "Appearance" }).click()
  const appearanceCards = page.locator('.settings-appearance-cards [data-component="settings-row"]')
  await expect(appearanceCards).toHaveCount(5)
  await expect(page.locator(".settings-scheme-options")).toBeVisible()
  await expect(page.locator('[data-action="settings-theme"]')).toContainText("Mercury")
  await page.emulateMedia({ colorScheme: "dark" })
  await page.locator('[data-action="settings-color-scheme"]').getByRole("button", { name: "System" }).click()
  await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "dark")
  await page.emulateMedia({ colorScheme: "light" })
  await expect(page.locator("html")).toHaveAttribute("data-color-scheme", "light")
})
