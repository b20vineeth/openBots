import { expect, test, type Page } from "@playwright/test"
import { fileURLToPath } from "node:url"
import { openSettings } from "../utils/workspace"

// Detection, version and authentication come from the server; these fixtures stand in for it so the
// dialog renders one installed and one missing installation without touching a real CLI.
const claude = {
  id: "claude",
  name: "Claude Code",
  providerID: "anthropic",
  executable: "claude",
  executablePath:
    "C:/Users/builder/AppData/Roaming/npm/node_modules/@anthropic-ai/claude-code/vendor/ripgrep/x64-win32/rg.exe",
  pathSource: "auto",
  custom: false,
  approved: true,
  transport: "none",
  documentation: "https://docs.anthropic.com/en/docs/claude-code",
  status: "connected",
  installed: true,
  version: "2.1.4 (Claude Code)",
  auth: {
    status: "authenticated",
    method: "claude.ai",
    detail:
      "Signed in with a Claude Max subscription through the browser flow. The session refreshes automatically until the subscription lapses, so a manual recheck is only needed after changing accounts.",
  },
  login: { supported: true, needsTerminal: false },
  discovery: "catalog",
}

const gemini = {
  id: "gemini",
  name: "Gemini CLI",
  providerID: "google",
  executable: "gemini",
  pathSource: "manual",
  custom: false,
  approved: true,
  transport: "none",
  documentation: "https://github.com/google-gemini/gemini-cli",
  status: "not_installed",
  installed: false,
  auth: { status: "unknown", detail: "Not checked, because the executable could not be found on PATH." },
  login: { supported: false, needsTerminal: true, command: "gemini" },
  discovery: "catalog",
}

// Read through the shared primitive so the same locator also captures the pre-fix layout.
const panel = (page: Page) => page.locator('[data-component="dialog-v2"] [data-slot="dialog-container"]').last()
const body = (page: Page) => panel(page).locator('[data-slot="dialog-body"]').last()
const footer = (page: Page) => panel(page).locator('[data-slot="dialog-footer"]').last()

// `CLI_DIALOG_SNAPSHOT=before` keeps the pre-fix evidence next to the final screenshots.
const snapshot = (page: Page, name: string) =>
  page.screenshot({
    path: fileURLToPath(
      new URL(`../../../../doc/cli-provider-dialog-${process.env.CLI_DIALOG_SNAPSHOT ?? "after"}-${name}.png`, import.meta.url),
    ),
  })

async function openCliDialog(page: Page, cliID: string) {
  const opened = await openSettings(page, {
    name: "CLI dialog",
    provider: undefined,
    cli: [claude, gemini],
  })
  await opened.settings.getByRole("tab", { name: "Providers", exact: true }).first().click()

  const row = opened.settings.locator(`[data-component="cli-provider-row"][data-cli="${cliID}"]`)
  await expect(row).toBeVisible()
  // A connected CLI exposes its manage action; a missing one offers setup. Both open this dialog.
  await row.getByRole("button", { name: cliID === "gemini" ? "Set up" : /Manage .* connection/ }).click()

  await expect(panel(page)).toBeVisible()
  return { ...opened, row }
}

async function expectInsideViewport(page: Page, selector: string) {
  const box = await page.locator(selector).first().boundingBox()
  const viewport = page.viewportSize()
  expect(box, `${selector} has no box`).not.toBeNull()
  expect(box!.x).toBeGreaterThanOrEqual(0)
  expect(box!.y).toBeGreaterThanOrEqual(0)
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport!.width)
  expect(box!.y + box!.height).toBeLessThanOrEqual(viewport!.height)
}

test("the installed CLI dialog keeps every section and footer inside the modal", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 1280, height: 640 })
  await openCliDialog(page, "claude")

  await snapshot(page, "installed")

  // The panel is capped by the window, not by a fixed height, and nothing overflows sideways.
  const box = await panel(page).boundingBox()
  expect(box!.height).toBeLessThanOrEqual(640 - 32 + 1)
  expect(box!.width).toBeGreaterThanOrEqual(560)
  expect(box!.width).toBeLessThanOrEqual(640)
  const overflow = await panel(page).evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)

  await expectInsideViewport(page, '[data-slot="dialog-container"].cli-dialog [data-slot="dialog-header"]')
  await expect(footer(page)).toBeVisible()
  await expectInsideViewport(page, '[data-slot="dialog-container"].cli-dialog [data-slot="dialog-footer"]')

  // The body is the only scroll region, so the executable path sits above the fixed footer even when
  // the details, the error message and the guidance all have to be read first.
  const scrolls = await body(page).evaluate((element) => element.scrollHeight > element.clientHeight)
  expect(scrolls).toBe(true)
  await body(page).evaluate((element) => element.scrollTo({ top: element.scrollHeight }))

  await expect(page.locator("#cli-executable-path")).toBeVisible()
  await expectInsideViewport(page, "#cli-executable-path")
  const pathBox = (await page.locator("#cli-executable-path").boundingBox())!
  const footerBox = (await footer(page).boundingBox())!
  expect(pathBox.y + pathBox.height).toBeLessThanOrEqual(footerBox.y + 1)

  await expect(panel(page)).toContainText("Executable path")
  await expect(panel(page)).toContainText("Detected version")
  await expect(panel(page)).toContainText("Chat integration")
})

test("a missing installation with long guidance stays readable and reachable", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await page.setViewportSize({ width: 960, height: 600 })
  await openCliDialog(page, "gemini")

  await snapshot(page, "missing-narrow")

  await expect(panel(page)).toContainText("Install Gemini CLI from the provider's documentation")
  await expectInsideViewport(page, '[data-slot="dialog-container"].cli-dialog [data-slot="dialog-header"]')
  await expect(footer(page)).toBeVisible()
  await expectInsideViewport(page, '[data-slot="dialog-container"].cli-dialog [data-slot="dialog-footer"]')

  // Long labels and paths wrap inside their column instead of widening the modal.
  const overflow = await panel(page).evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)

  const details = panel(page).locator(".cli-details")
  await body(page).evaluate((element) => element.scrollTo({ top: element.scrollHeight }))
  await expect(details).toBeVisible()
  await expectInsideViewport(page, '[data-slot="dialog-container"].cli-dialog .cli-details')
})

test("keyboard focus stays inside the dialog and Escape closes it", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" })
  await openCliDialog(page, "claude")

  const inside = () =>
    page.evaluate(() => !!document.activeElement?.closest('[data-slot="dialog-container"].cli-dialog'))

  for (let index = 0; index < 12; index++) {
    await page.keyboard.press("Tab")
    expect(await inside(), "focus escaped the dialog").toBe(true)
  }

  await expect(page.getByRole("button", { name: "Recheck status" })).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(panel(page)).toBeHidden()

  await openCliDialog(page, "claude")
  await panel(page).locator('[data-slot="dialog-close-button"]').click()
  await expect(panel(page)).toBeHidden()
})

test("the dialog follows light and dark themes", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce", colorScheme: "light" })
  await openCliDialog(page, "claude")
  await snapshot(page, "light")

  const light = await panel(page).evaluate((element) => getComputedStyle(element).backgroundColor)

  await page.emulateMedia({ colorScheme: "dark" })
  await page.waitForFunction(
    () => document.documentElement.classList.contains("dark") || document.documentElement.dataset.colorScheme === "dark",
  )
  await snapshot(page, "dark")
  const dark = await panel(page).evaluate((element) => getComputedStyle(element).backgroundColor)

  expect(light).not.toBe(dark)
})
