import { test, expect } from "@playwright/test"
import path from "path"

test("verify timeline preset styling and synchronization in light and dark", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")
  await page.keyboard.press("Control+,")
  await page.waitForSelector(".settings-screen", { timeout: 15000 })
  await page.waitForTimeout(1000)

  // Scroll Timeline & Checkpoints section into view
  const timelineHeading = page.locator(".settings-general-group", { hasText: "Timeline & Checkpoints" })
  await timelineHeading.scrollIntoViewIfNeeded()
  await page.waitForTimeout(500)

  const artifactDir = "C:\\Users\\Vineeth\\.gemini\\antigravity\\brain\\9a0728c0-f428-4329-8ca6-baddd31a393e"

  // 1. Dark mode verification
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "dark")
    document.documentElement.setAttribute("data-theme", "dark")
  })
  await page.waitForTimeout(500)

  // Capture Dark with Balanced selected (default)
  await page.screenshot({
    path: path.join(artifactDir, "settings-timeline-preset-dark-1440.png"),
    fullPage: false,
  })

  // 2. Light mode verification
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "light")
    document.documentElement.setAttribute("data-theme", "light")
  })
  await page.waitForTimeout(500)

  // Capture Light with Balanced selected
  await page.screenshot({
    path: path.join(artifactDir, "settings-timeline-preset-light-1440.png"),
    fullPage: false,
  })

  // 3. Test clicking Minimal button -> verify state changes
  const minimalBtn = page.locator(".timeline-preset-button", { hasText: "Minimal" })
  await minimalBtn.click()
  await page.waitForTimeout(300)

  const minimalInfo = await page.evaluate(() => {
    const label = document.querySelector(".timeline-info-label")?.textContent?.trim()
    const activeBtn = document.querySelector(".timeline-preset-button--active .timeline-preset-name")?.textContent?.trim()
    return { label, activeBtn }
  })
  expect(minimalInfo.label).toBe("Minimal:")
  expect(minimalInfo.activeBtn).toBe("Minimal")

  // 4. Test clicking Detailed button -> verify state changes
  const detailedBtn = page.locator(".timeline-preset-button", { hasText: "Detailed" })
  await detailedBtn.click()
  await page.waitForTimeout(300)

  const detailedInfo = await page.evaluate(() => {
    const label = document.querySelector(".timeline-info-label")?.textContent?.trim()
    const activeBtn = document.querySelector(".timeline-preset-button--active .timeline-preset-name")?.textContent?.trim()
    return { label, activeBtn }
  })
  expect(detailedInfo.label).toBe("Detailed:")
  expect(detailedInfo.activeBtn).toBe("Detailed")

  // 5. Test Custom state: click the first switch in timeline-category-placement
  const advancedTrigger = page.locator(".timeline-advanced-trigger")
  await advancedTrigger.click()
  await page.waitForTimeout(300)

  const firstPlacementSwitch = page
    .locator(".timeline-category-item")
    .first()
    .locator('[data-slot="timeline-detail-grouped"] [data-slot="switch-control"]')
  await firstPlacementSwitch.click()
  await page.waitForTimeout(300)

  const customInfo = await page.evaluate(() => {
    const label = document.querySelector(".timeline-info-label")?.textContent?.trim()
    const activeButtons = Array.from(document.querySelectorAll(".timeline-preset-button--active"))
    return {
      label,
      activeButtonsCount: activeButtons.length,
    }
  })
  console.log("CUSTOM INFO:", customInfo)
  expect(customInfo.label).toBe("Custom:")
  expect(customInfo.activeButtonsCount).toBe(0)

  // Reset back to Balanced preset for pristine state
  const balancedBtn = page.locator(".timeline-preset-button", { hasText: "Balanced" })
  await balancedBtn.click()
  await page.waitForTimeout(300)

  const resetInfo = await page.evaluate(() => {
    const label = document.querySelector(".timeline-info-label")?.textContent?.trim()
    const activeBtn = document.querySelector(".timeline-preset-button--active .timeline-preset-name")?.textContent?.trim()
    return { label, activeBtn }
  })
  expect(resetInfo.label).toBe("Balanced:")
  expect(resetInfo.activeBtn).toContain("Balanced")
})
