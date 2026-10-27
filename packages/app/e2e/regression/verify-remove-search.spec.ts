import { test, expect } from "@playwright/test"
import path from "path"

test("verify search removal from all settings screens in light and dark", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto("/")
  await page.keyboard.press("Control+,")
  await page.waitForSelector(".settings-screen", { timeout: 15000 })
  await page.waitForTimeout(1000)

  const artifactDir = "C:\\Users\\Vineeth\\.gemini\\antigravity\\brain\\9a0728c0-f428-4329-8ca6-baddd31a393e"

  const routes = [
    "general",
    "appearance",
    "notifications",
    "shortcuts",
    "pairing",
    "projects",
    "workspaces",
    "providers",
    "models",
    "extensions:mcps",
    "extensions:plugins",
    "extensions:skills",
  ]

  // Test across themes
  for (const theme of ["dark", "light"] as const) {
    await page.evaluate((t) => {
      document.documentElement.setAttribute("data-color-scheme", t)
      document.documentElement.setAttribute("data-theme", t)
    }, theme)
    await page.waitForTimeout(300)

    for (const route of routes) {
      const trigger = page.locator(`.settings-nav [data-slot="tabs-v2-trigger"][data-value="${route}"]`)
      if (await trigger.count() > 0) {
        await trigger.click()
        await page.waitForTimeout(250)

        const audit = await page.evaluate((r) => {
          const sidebarSearch = document.querySelector(".settings-sidebar .settings-search")
          const generalSearch = document.querySelector(".settings-general-search")
          const searchBadges = Array.from(document.querySelectorAll(".settings-search-shortcut-badge")).filter(
            (b) => b.textContent?.includes("Ctrl+K") || b.textContent?.includes("⌘K")
          )
          return {
            route: r,
            hasSidebarSearch: !!sidebarSearch,
            hasGeneralSearch: !!generalSearch,
            hasSearchBadges: searchBadges.length > 0,
          }
        }, route)

        expect(audit.hasSidebarSearch).toBe(false)
        expect(audit.hasGeneralSearch).toBe(false)
        expect(audit.hasSearchBadges).toBe(false)
      }
    }

    // Capture screenshots of key routes: General, Appearance, Providers
    // Go to Appearance
    await page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="appearance"]').click()
    await page.waitForTimeout(400)
    await page.screenshot({
      path: path.join(artifactDir, `settings-appearance-no-search-${theme}-1440.png`),
      fullPage: false,
    })

    // Go to General
    await page.locator('.settings-nav [data-slot="tabs-v2-trigger"][data-value="general"]').click()
    await page.waitForTimeout(400)
    await page.screenshot({
      path: path.join(artifactDir, `settings-general-no-search-${theme}-1440.png`),
      fullPage: false,
    })
  }

  // Reload page and re-enter settings to verify search does not reappear
  await page.reload()
  await page.waitForTimeout(1000)
  await page.keyboard.press("Control+,")
  await page.waitForSelector(".settings-screen", { timeout: 15000 })
  await page.waitForTimeout(500)

  const reloadedAudit = await page.evaluate(() => {
    const sidebarSearch = document.querySelector(".settings-sidebar .settings-search")
    const generalSearch = document.querySelector(".settings-general-search")
    const searchInputs = Array.from(document.querySelectorAll('.settings-sidebar input, .settings-tab-header input'))
    return {
      hasSidebarSearch: !!sidebarSearch,
      hasGeneralSearch: !!generalSearch,
      searchInputsCount: searchInputs.length,
    }
  })
  expect(reloadedAudit.hasSidebarSearch).toBe(false)
  expect(reloadedAudit.hasGeneralSearch).toBe(false)
  expect(reloadedAudit.searchInputsCount).toBe(0)
  console.log("ALL ROUTES VERIFIED SUCCESSFULLY WITHOUT SETTINGS SEARCH!")
})
