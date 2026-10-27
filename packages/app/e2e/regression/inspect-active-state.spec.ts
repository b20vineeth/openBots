import { test } from "@playwright/test"
import path from "path"

test("inspect sidebar and icons dom and computed styles", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")
  await page.keyboard.press("Control+,")
  await page.waitForSelector(".settings-screen", { timeout: 15000 })
  await page.waitForTimeout(1000)

  // Inspect General trigger and wrapper in initial state (which is selected)
  const initialGeneralInfo = await page.evaluate(() => {
    const trigger = document.querySelector('.settings-nav [data-slot="tabs-v2-trigger"][data-value="general"]')
    const wrapper = trigger?.closest('[data-slot="tabs-v2-trigger-wrapper"]')
    const icon = trigger?.querySelector('[data-slot*="nav-icon"]')
    const svg = icon?.querySelector('svg')
    return {
      triggerAttrs: trigger ? Array.from(trigger.attributes).map(a => `${a.name}="${a.value}"`) : [],
      wrapperAttrs: wrapper ? Array.from(wrapper.attributes).map(a => `${a.name}="${a.value}"`) : [],
      wrapperComputed: wrapper ? {
        bg: getComputedStyle(wrapper).backgroundColor,
        color: getComputedStyle(wrapper).color,
        borderRadius: getComputedStyle(wrapper).borderRadius,
        position: getComputedStyle(wrapper).position,
        left: getComputedStyle(wrapper).left,
        boxShadow: getComputedStyle(wrapper).boxShadow,
      } : null,
      triggerComputed: trigger ? {
        bg: getComputedStyle(trigger).backgroundColor,
        color: getComputedStyle(trigger).color,
      } : null,
      iconComputed: icon ? {
        color: getComputedStyle(icon).color,
      } : null,
      svgComputed: svg ? {
        color: getComputedStyle(svg).color,
        stroke: getComputedStyle(svg).stroke,
      } : null,
    }
  })
  console.log("INITIAL GENERAL INFO:", JSON.stringify(initialGeneralInfo, null, 2))

  // Now click Appearance
  const appearanceTrigger = page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="appearance"]')
  await appearanceTrigger.click()
  await page.waitForTimeout(600)

  // Now click General back
  const generalTrigger = page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="general"]')
  await generalTrigger.click()
  await page.waitForTimeout(600)

  const clickedGeneralInfo = await page.evaluate(() => {
    const trigger = document.querySelector('.settings-nav [data-slot="tabs-v2-trigger"][data-value="general"]')
    const wrapper = trigger?.closest('[data-slot="tabs-v2-trigger-wrapper"]')
    const icon = trigger?.querySelector('[data-slot*="nav-icon"]')
    const svg = icon?.querySelector('svg')
    return {
      triggerAttrs: trigger ? Array.from(trigger.attributes).map(a => `${a.name}="${a.value}"`) : [],
      wrapperAttrs: wrapper ? Array.from(wrapper.attributes).map(a => `${a.name}="${a.value}"`) : [],
      wrapperComputed: wrapper ? {
        bg: getComputedStyle(wrapper).backgroundColor,
        color: getComputedStyle(wrapper).color,
      } : null,
      iconComputed: icon ? {
        color: getComputedStyle(icon).color,
      } : null,
      svgComputed: svg ? {
        color: getComputedStyle(svg).color,
        stroke: getComputedStyle(svg).stroke,
      } : null,
    }
  })
  console.log("AFTER CLICK GENERAL INFO:", JSON.stringify(clickedGeneralInfo, null, 2))

  // Inspect Tabs row and Auto-accept permissions row
  const rowsInfo = await page.evaluate(() => {
    const rows = Array.from(document.querySelectorAll('[data-component="settings-row"]')).map(r => {
      const title = r.querySelector('[data-slot="settings-row-title"]')?.textContent?.trim()
      const desc = r.querySelector('[data-slot="settings-row-description"]')?.textContent?.trim()
      const icon = r.querySelector('[data-slot="settings-row-icon"]')
      const hasSvg = !!icon?.querySelector('svg')
      const svgPaths = icon?.querySelectorAll('path, rect, line, polyline').length
      return {
        title,
        desc,
        hasIconContainer: !!icon,
        iconClasses: icon?.className,
        hasSvg,
        svgPaths,
        iconColor: icon ? getComputedStyle(icon).color : null,
        iconBg: icon ? getComputedStyle(icon).backgroundColor : null,
      }
    })
    return rows
  })
  console.log("ROWS INFO:", JSON.stringify(rowsInfo, null, 2))

  const artifactDir = "C:\\Users\\Vineeth\\.gemini\\antigravity\\brain\\9a0728c0-f428-4329-8ca6-baddd31a393e"
  await page.screenshot({
    path: path.join(artifactDir, "settings-clicked-general-before.png"),
    fullPage: false,
  })
})
