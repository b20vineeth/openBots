import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

/**
 * Native startup splash in the real application: the built main process renders its own HTML document
 * before the renderer exists. The splash is normally on screen for well under a second, so this suite
 * asks the main process to hold it open through `openbots_DESKTOP_SPLASH_HOLD_MS`. That variable only
 * delays the close; nothing about startup ordering or the dismissal path changes.
 */
const main = path.join(import.meta.dirname, "..", "..", "out", "main", "index.js")

const bundledCli = path.join(
  import.meta.dirname,
  "..",
  "..",
  "resources",
  process.platform === "win32" ? "openbots-cli.exe" : "openbots-cli",
)

const cliDev = existsSync(bundledCli)
  ? undefined
  : (process.env.openbots_DESKTOP_CLI_DEV ?? path.join(import.meta.dirname, "..", "..", "..", "cli"))

const SPLASH_HOLD_MS = 15_000

/** The splash document is a data URL; the application lives on its own scheme. */
const splashWindow = (app: ElectronApplication): Page | undefined =>
  app.windows().find((window) => window.url().startsWith("data:text/html"))

const appWindow = (app: ElectronApplication): Page | undefined =>
  app.windows().find((window) => window.url().startsWith("oc://"))

test("the native splash shows the 20px ring, then hands off to the main window", async () => {
  const backend = createIsolatedBackend(cliDev)
  backend.env.openbots_DESKTOP_SPLASH_HOLD_MS = String(SPLASH_HOLD_MS)
  await backend.prepare()

  const app = await electron.launch({
    executablePath: String(electronPath),
    args: [main, ...backend.args],
    env: backend.env,
    timeout: 60_000,
  })

  try {
    await expect.poll(() => splashWindow(app), { timeout: 60_000 }).toBeTruthy()

    const splash = splashWindow(app)!

    // The logo stays, the product title is "OpenBots", and the wait is announced as one row.
    await expect(splash.locator(".splash-content")).toBeVisible()
    await expect(splash.locator('img.logo-img[alt="OpenBots"]')).toBeVisible()
    await expect(splash.locator(".brand-title")).toHaveText("OpenBots")
    await expect(splash.locator(".tagline")).toHaveText("Think Beyond. Automate Everything.")
    const status = splash.locator('.status-row[role="status"]')

    await expect(status).toBeVisible()
    await expect(status.locator(".status-text")).toHaveText("Starting your AI workspace...")

    // Measure the ring as the browser lays it out, not as the stylesheet claims.
    const ring = await splash.evaluate(() => {
      const spinner = document.querySelector<HTMLElement>(".spinner")!
      const card = document.querySelector<HTMLElement>(".splash-content")!
      const box = spinner.getBoundingClientRect()
      const cardBox = card.getBoundingClientRect()
      const style = getComputedStyle(spinner)

      return {
        // The ring rotates continuously; a bounding rect would measure the rotated square's AABB.
        width: spinner.offsetWidth,
        height: spinner.offsetHeight,
        borderWidth: style.borderTopWidth,
        borderStyle: style.borderTopStyle,
        radius: style.borderRadius,
        animationName: style.animationName,
        animationDuration: style.animationDuration,
        animationIterationCount: style.animationIterationCount,
        centerOffset: box.left + box.width / 2 - (cardBox.left + cardBox.width / 2),
        cardWidth: cardBox.width,
        cardHeight: cardBox.height,
      }
    })

    expect(ring.width).toBe(20)
    expect(ring.height).toBe(20)
    expect(ring.borderWidth).toBe("2px")
    expect(ring.borderStyle).toBe("solid")
    expect(ring.radius).toBe("50%")
    expect(ring.animationName).toBe("spin")
    expect(ring.animationDuration).toBe("0.8s")
    expect(ring.animationIterationCount).toBe("infinite")
    // Horizontally centered within the card.
    expect(Math.abs(ring.centerOffset)).toBeLessThan(1)
    // Splash dimensions are preserved.
    expect(ring.cardWidth).toBe(400)
    expect(ring.cardHeight).toBe(240)

    // No card chrome: the splash sits directly on the window surface.
    const surface = await splash.evaluate(() => ({
      contentBackground: getComputedStyle(document.querySelector<HTMLElement>(".splash-content")!).backgroundColor,
      contentShadow: getComputedStyle(document.querySelector<HTMLElement>(".splash-content")!).boxShadow,
      contentBorder: getComputedStyle(document.querySelector<HTMLElement>(".splash-content")!).borderTopWidth,
      bodyBackground: getComputedStyle(document.body).backgroundColor,
    }))

    expect(surface.contentBackground).toBe("rgba(0, 0, 0, 0)")
    expect(surface.contentShadow).toBe("none")
    expect(surface.contentBorder).toBe("0px")
    // The window carries the theme background itself, so the surface stays readable over the desktop.
    expect(surface.bodyBackground).toBe("rgb(247, 248, 252)")

    // The spinner and the status copy share one row: compact muted text beside the ring, not stacked.
    const row = await splash.evaluate(() => {
      const spinner = document.querySelector<HTMLElement>(".spinner")!
      const text = document.querySelector<HTMLElement>(".status-text")!
      const container = document.querySelector<HTMLElement>(".status-row")!
      const ringBox = spinner.getBoundingClientRect()
      const textBox = text.getBoundingClientRect()
      const style = getComputedStyle(text)

      return {
        display: getComputedStyle(container).display,
        align: getComputedStyle(container).alignItems,
        centerDelta: ringBox.top + ringBox.height / 2 - (textBox.top + textBox.height / 2),
        gap: textBox.left - ringBox.right,
        fontSize: style.fontSize,
        lineHeight: style.lineHeight,
        color: style.color,
        titleColor: getComputedStyle(document.querySelector<HTMLElement>(".brand-title")!).color,
      }
    })

    expect(row.display).toBe("flex")
    expect(row.align).toBe("center")
    expect(Math.abs(row.centerDelta)).toBeLessThan(1)
    expect(row.gap).toBeGreaterThanOrEqual(8)
    expect(row.fontSize).toBe("12px")
    expect(row.lineHeight).toBe("16px")
    // Muted status text, not the primary title colour.
    expect(row.color).not.toBe(row.titleColor)

    // The ring stops for a user who asked for reduced motion; the rules are in the document.
    const reducedMotion = await splash.evaluate(() => {
      const style = document.querySelector("style")?.textContent ?? ""

      return style.includes("prefers-reduced-motion: reduce") && /animation:\s*none/.test(style)
    })

    expect(reducedMotion).toBe(true)

    // Dismissal: the splash closes on its own and the application window becomes the surface.
    await expect.poll(() => splashWindow(app)?.isClosed() ?? true, { timeout: 120_000 }).toBe(true)
    await expect.poll(() => appWindow(app), { timeout: 180_000 }).toBeTruthy()

    const page = appWindow(app)!

    await page.bringToFront()
    await expect(page.locator("body")).toBeVisible()
  } finally {
    await backend.dispose(app)
  }
})
