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

    // Branding is unchanged: logo present, title is the product name.
    await expect(splash.locator(".splash-card")).toBeVisible()
    await expect(splash.locator('img.logo-img[alt="OpenBots"]')).toBeVisible()
    await expect(splash.locator(".brand-title")).toHaveText("OpenBots Editor")
    await expect(splash.locator('.spinner[role="status"][aria-label="Starting OpenBots"]')).toBeVisible()

    // Measure the ring as the browser lays it out, not as the stylesheet claims.
    const ring = await splash.evaluate(() => {
      const spinner = document.querySelector<HTMLElement>(".spinner")!
      const card = document.querySelector<HTMLElement>(".splash-card")!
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
