import { test } from "@playwright/test"
import path from "path"

test("verify settings no redundant nav bar", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")
  await page.keyboard.press("Control+,")
  await page.waitForSelector(".settings-screen", { timeout: 15000 })
  await page.waitForTimeout(1000)

  // Ensure settings-app-header does not exist in DOM
  const appHeaderExists = await page.evaluate(() => {
    return !!document.querySelector(".settings-app-header")
  })
  console.log("APP_HEADER_EXISTS:", appHeaderExists)

  // Check Dark Theme
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "dark")
    document.documentElement.setAttribute("data-theme", "dark")
  })
  await page.waitForTimeout(500)

  const artifactDir = "C:\\Users\\Vineeth\\.gemini\\antigravity\\brain\\9a0728c0-f428-4329-8ca6-baddd31a393e"

  await page.screenshot({
    path: path.join(artifactDir, "settings-no-redundant-nav-dark-1440.png"),
    fullPage: false,
  })

  // Check Light Theme
  await page.evaluate(() => {
    document.documentElement.setAttribute("data-color-scheme", "light")
    document.documentElement.setAttribute("data-theme", "light")
  })
  await page.waitForTimeout(500)

  await page.screenshot({
    path: path.join(artifactDir, "settings-no-redundant-nav-light-1440.png"),
    fullPage: false,
  })

  // Inspect layout geometry
  const geometry = await page.evaluate(() => {
    const sidebar = document.querySelector(".settings-sidebar")
    const content = document.querySelector(".settings-content")
    const sidebarRect = sidebar ? sidebar.getBoundingClientRect() : null
    const contentRect = content ? content.getBoundingClientRect() : null
    return { sidebarRect, contentRect }
  })
  console.log("GEOMETRY:", JSON.stringify(geometry, null, 2))
})
