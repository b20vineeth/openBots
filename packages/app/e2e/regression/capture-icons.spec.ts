import { test } from "@playwright/test"
import path from "path"

test("capture settings colorful icons", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")
  await page.keyboard.press("Control+,")
  await page.waitForSelector(".settings-screen", { timeout: 15000 })
  await page.waitForTimeout(1000)

  // Set dark theme
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "dark")
    document.documentElement.setAttribute("data-theme", "dark")
  })
  await page.waitForTimeout(500)

  const infoDark = await page.evaluate(() => {
    const badges = Array.from(document.querySelectorAll(".settings-icon-badge")).map((b) => ({
      classes: b.className,
      hasSvg: !!b.querySelector("svg"),
      svgWidth: b.querySelector("svg")?.getAttribute("width"),
      svgHeight: b.querySelector("svg")?.getAttribute("height"),
      bg: getComputedStyle(b).backgroundColor,
      color: getComputedStyle(b).color,
      width: getComputedStyle(b).width,
      height: getComputedStyle(b).height,
      radius: getComputedStyle(b).borderRadius,
    }))
    const navIcons = Array.from(document.querySelectorAll('.settings-nav [data-slot*="nav-icon"]')).map((n) => ({
      slot: n.getAttribute("data-slot"),
      parentText: n.closest('button, [data-component="tabs-trigger"]')?.textContent?.trim(),
      isSelected: !!n.closest('[data-selected="true"], [aria-selected="true"]'),
      color: getComputedStyle(n).color,
    }))
    return { badges, navIcons }
  })

  console.log("DARK INFO:", JSON.stringify(infoDark, null, 2))

  const artifactDir = "C:\\Users\\Vineeth\\.gemini\\antigravity\\brain\\9a0728c0-f428-4329-8ca6-baddd31a393e"

  // Screenshot Dark 1440
  await page.screenshot({
    path: path.join(artifactDir, "settings-colorful-icons-dark-1440.png"),
    fullPage: false,
  })

  // Switch to Light
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "light")
    document.documentElement.setAttribute("data-theme", "light")
  })
  await page.waitForTimeout(500)

  const infoLight = await page.evaluate(() => {
    const badges = Array.from(document.querySelectorAll(".settings-icon-badge")).map((b) => ({
      classes: b.className,
      bg: getComputedStyle(b).backgroundColor,
      color: getComputedStyle(b).color,
    }))
    const navIcons = Array.from(document.querySelectorAll('.settings-nav [data-slot*="nav-icon"]')).map((n) => ({
      slot: n.getAttribute("data-slot"),
      parentText: n.closest('button, [data-component="tabs-trigger"]')?.textContent?.trim(),
      isSelected: !!n.closest('[data-selected="true"], [aria-selected="true"]'),
      color: getComputedStyle(n).color,
    }))
    return { badges, navIcons }
  })

  console.log("LIGHT INFO:", JSON.stringify(infoLight, null, 2))

  // Screenshot Light 1440
  await page.screenshot({
    path: path.join(artifactDir, "settings-colorful-icons-light-1440.png"),
    fullPage: false,
  })

  // Also capture 1280x800 compact
  await page.setViewportSize({ width: 1280, height: 800 })
  await page.waitForTimeout(500)
  await page.screenshot({
    path: path.join(artifactDir, "settings-colorful-icons-light-1280.png"),
    fullPage: false,
  })

  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "dark")
    document.documentElement.setAttribute("data-theme", "dark")
  })
  await page.waitForTimeout(500)
  await page.screenshot({
    path: path.join(artifactDir, "settings-colorful-icons-dark-1280.png"),
    fullPage: false,
  })

  console.log("Screenshots captured successfully!")
})
