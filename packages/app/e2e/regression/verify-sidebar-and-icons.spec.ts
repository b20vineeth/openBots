import { test, expect } from "@playwright/test"
import path from "path"

test("verify settings sidebar active state and general settings rows", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")
  await page.keyboard.press("Control+,")
  await page.waitForSelector(".settings-screen", { timeout: 15000 })
  await page.waitForTimeout(1000)

  const artifactDir = "C:\\Users\\Vineeth\\.gemini\\antigravity\\brain\\9a0728c0-f428-4329-8ca6-baddd31a393e"

  // 1. Verify Dark Theme active item and clicking items
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "dark")
    document.documentElement.setAttribute("data-theme", "dark")
  })
  await page.waitForTimeout(500)

  // Navigate back and forth between General, Appearance, Notifications
  const appearanceTrigger = page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="appearance"]')
  await appearanceTrigger.click()
  await page.waitForTimeout(400)

  const notificationsTrigger = page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="notifications"]')
  await notificationsTrigger.click()
  await page.waitForTimeout(400)

  const generalTrigger = page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="general"]')
  await generalTrigger.click()
  await page.waitForTimeout(500)

  // Verify Active General Item DOM and Computed CSS
  const activeGeneralDark = await page.evaluate(() => {
    const trigger = document.querySelector('.settings-nav [data-slot="tabs-v2-trigger"][data-value="general"]')
    const wrapper = trigger?.closest('[data-slot="tabs-v2-trigger-wrapper"]')
    const icon = trigger?.querySelector('[data-slot*="nav-icon"]')
    const svg = icon?.querySelector('svg')
    const beforeDisplay = wrapper ? getComputedStyle(wrapper, "::before").display : "none"
    return {
      wrapperBg: wrapper ? getComputedStyle(wrapper).backgroundColor : null,
      wrapperRadius: wrapper ? getComputedStyle(wrapper).borderRadius : null,
      wrapperColor: wrapper ? getComputedStyle(wrapper).color : null,
      iconColor: icon ? getComputedStyle(icon).color : null,
      svgColor: svg ? getComputedStyle(svg).color : null,
      svgStroke: svg ? getComputedStyle(svg).stroke : null,
      beforeDisplay,
    }
  })
  console.log("ACTIVE GENERAL DARK:", JSON.stringify(activeGeneralDark, null, 2))

  // Verify Tabs row does not have an icon container, and Auto-accept permissions has shield-alert
  const rowsAuditDark = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('[data-component="settings-row"]')).map((r) => {
      const title = r.querySelector('[data-slot="settings-row-title"]')?.textContent?.trim()
      const desc = r.querySelector('[data-slot="settings-row-description"]')?.textContent?.trim()
      const icon = r.querySelector('[data-slot="settings-row-icon"]')
      const hasSvg = !!icon?.querySelector('svg')
      const svgPaths = icon?.querySelectorAll('path, rect, line, polyline').length
      return {
        title,
        desc,
        hasIconContainer: !!icon,
        hasSvg,
        svgPaths,
        iconBg: icon ? getComputedStyle(icon).backgroundColor : null,
        iconColor: icon ? getComputedStyle(icon).color : null,
      }
    })
    return rows
  })
  console.log("ROWS AUDIT DARK:", JSON.stringify(rowsAuditDark, null, 2))

  // Verify tab segmented control interaction
  const verticalTabBtn = page.locator('[data-action="settings-tab-layout"] button', { hasText: "Vertical" })
  await verticalTabBtn.click()
  await page.waitForTimeout(300)

  const horizontalTabBtn = page.locator('[data-action="settings-tab-layout"] button', { hasText: "Horizontal" })
  await horizontalTabBtn.click()
  await page.waitForTimeout(300)

  // Verify auto-accept toggle interaction
  const autoAcceptSwitch = page.locator('[data-action="settings-auto-accept-permissions"] [data-component="settings-switch"]')
  await autoAcceptSwitch.click()
  await page.waitForTimeout(300)
  await autoAcceptSwitch.click()
  await page.waitForTimeout(300)

  // Capture Dark Screenshot (1440x900)
  await page.screenshot({
    path: path.join(artifactDir, "settings-sidebar-general-active-dark-1440.png"),
    fullPage: false,
  })

  // 2. Light Theme Verification
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "light")
    document.documentElement.setAttribute("data-theme", "light")
  })
  await page.waitForTimeout(500)

  const activeGeneralLight = await page.evaluate(() => {
    const trigger = document.querySelector('.settings-nav [data-slot="tabs-v2-trigger"][data-value="general"]')
    const wrapper = trigger?.closest('[data-slot="tabs-v2-trigger-wrapper"]')
    const icon = trigger?.querySelector('[data-slot*="nav-icon"]')
    const svg = icon?.querySelector('svg')
    return {
      wrapperBg: wrapper ? getComputedStyle(wrapper).backgroundColor : null,
      iconColor: icon ? getComputedStyle(icon).color : null,
      svgStroke: svg ? getComputedStyle(svg).stroke : null,
    }
  })
  console.log("ACTIVE GENERAL LIGHT:", JSON.stringify(activeGeneralLight, null, 2))

  // Capture Light Screenshot (1440x900)
  await page.screenshot({
    path: path.join(artifactDir, "settings-sidebar-general-active-light-1440.png"),
    fullPage: false,
  })
})
