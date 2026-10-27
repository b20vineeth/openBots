import { test, expect } from "@playwright/test"
import path from "path"

test("verify settings sidebar active navigation redesign and breadcrumb removal", async ({ page }) => {
  const artifactDir = "C:\\Users\\Vineeth\\.gemini\\antigravity\\brain\\9a0728c0-f428-4329-8ca6-baddd31a393e"
  await page.setViewportSize({ width: 1440, height: 900 })

  await page.goto("/")
  await page.keyboard.press("Control+,")
  await page.waitForSelector(".settings-screen", { timeout: 15000 })
  await page.waitForTimeout(1000)

  // 1. Verify that no breadcrumb element exists
  const breadcrumbCount = await page.locator(".settings-general-breadcrumb").count()
  expect(breadcrumbCount).toBe(0)

  // Test across multiple navigation items
  const navTabs = ["general", "appearance", "notifications", "shortcuts", "providers"]

  for (const tab of navTabs) {
    const trigger = page.locator(`.settings-nav [data-slot="tabs-v2-trigger"][data-value="${tab}"]`)
    await trigger.click()
    await page.waitForTimeout(300)

    const activeInfo = await page.evaluate((val) => {
      const el = document.querySelector(`.settings-nav [data-slot="tabs-v2-trigger"][data-value="${val}"]`)
      const wrapper = el?.closest('[data-slot="tabs-v2-trigger-wrapper"]')
      const icon = el?.querySelector('[data-slot*="nav-icon"]')
      const svg = icon?.querySelector('svg')
      const beforeStyle = wrapper ? window.getComputedStyle(wrapper, '::before') : null

      return {
        hasSelected: wrapper?.querySelector('[data-selected]') !== null,
        bg: wrapper ? getComputedStyle(wrapper).backgroundColor : null,
        color: wrapper ? getComputedStyle(wrapper).color : null,
        indicatorWidth: beforeStyle?.width,
        indicatorDisplay: beforeStyle?.display,
        indicatorBg: beforeStyle?.backgroundColor,
        iconColor: icon ? getComputedStyle(icon).color : null,
        svgStroke: svg ? getComputedStyle(svg).stroke : null,
      }
    }, tab)

    console.log(`Active Tab: ${tab}`, activeInfo)
    expect(activeInfo.hasSelected).toBe(true)
    // Indicator is 3px and displayed
    expect(activeInfo.indicatorDisplay).toBe("block")
    expect(activeInfo.indicatorWidth).toBe("3px")
    // Active background is subtle tint, NOT solid opaque purple/blue (should have alpha)
    expect(activeInfo.bg).toContain("rgba(")
    // Active icon is purple
    expect(activeInfo.iconColor).not.toBe("rgb(255, 255, 255)")
  }

  // Click back to General
  await page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="general"]').click()
  await page.waitForTimeout(400)

  // Take Light Mode Screenshot
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "light")
    document.documentElement.setAttribute("data-theme", "light")
  })
  await page.waitForTimeout(400)

  const lightGeneralPath = path.join(artifactDir, "settings-sidebar-active-light-1440.png")
  await page.screenshot({ path: lightGeneralPath })
  console.log("Saved Light mode screenshot:", lightGeneralPath)

  // Switch to Appearance in Light Mode
  await page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="appearance"]').click()
  await page.waitForTimeout(400)
  const lightAppearancePath = path.join(artifactDir, "settings-sidebar-active-appearance-light-1440.png")
  await page.screenshot({ path: lightAppearancePath })

  // Dark Mode Screenshot
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "dark")
    document.documentElement.setAttribute("data-theme", "dark")
  })
  await page.waitForTimeout(400)

  const darkAppearancePath = path.join(artifactDir, "settings-sidebar-active-appearance-dark-1440.png")
  await page.screenshot({ path: darkAppearancePath })

  // Switch back to General in Dark Mode
  await page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="general"]').click()
  await page.waitForTimeout(400)
  const darkGeneralPath = path.join(artifactDir, "settings-sidebar-active-dark-1440.png")
  await page.screenshot({ path: darkGeneralPath })
  console.log("Saved Dark mode screenshot:", darkGeneralPath)
})
