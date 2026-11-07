import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"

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

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer()

    probe.listen(0, "127.0.0.1", () => {
      const address = probe.address()
      const port = address && "port" in address ? address.port : 0

      probe.close(() => resolve(port))
    })
  })

/** A throwaway profile: its own XDG tree and userData root, never the machine's own. */
async function profile() {
  const root = mkdtempSync(path.join(tmpdir(), "openbots-splash-e2e-"))

  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("openbots_")))

  const config = path.join(root, "config", "opencode")

  mkdirSync(config, { recursive: true })

  // A port this launch chose, so the backend never contends with the machine's elected service.
  for (const name of ["service.json", "service-local.json"])
    writeFileSync(path.join(config, name), JSON.stringify({ port: await freePort() }))

  const env: NodeJS.ProcessEnv = {
    ...inherited,
    openbots_DESKTOP_REMOTE_DEBUGGING_PORT: "0",
    openbots_DESKTOP_SPLASH_HOLD_MS: String(SPLASH_HOLD_MS),
    XDG_DATA_HOME: path.join(root, "data"),
    XDG_CONFIG_HOME: path.join(root, "config"),
    XDG_STATE_HOME: path.join(root, "state"),
    openbots_DESKTOP_TEST_ROOT: root,
  }

  if (cliDev) {
    env.openbots_DESKTOP_CLI_DEV = cliDev
    env.openbots_DESKTOP_SERVER_CHANNEL = "local"
  }

  return { root, env }
}

async function stop(app: ElectronApplication, env: NodeJS.ProcessEnv) {
  const child = app.process()

  await Promise.race([app.close(), new Promise((resolve) => setTimeout(resolve, 20_000))]).catch(() => {})

  if (child && child.exitCode === null) child.kill("SIGKILL")

  spawnSync(cliDev ? "bun" : bundledCli, [...(cliDev ? ["run", "--cwd", cliDev, "src/index.ts"] : []), "service", "stop"], {
    env,
    stdio: "pipe",
  })
}

/** The splash document is a data URL; the application lives on its own scheme. */
const splashWindow = (app: ElectronApplication): Page | undefined =>
  app.windows().find((window) => window.url().startsWith("data:text/html"))

const appWindow = (app: ElectronApplication): Page | undefined =>
  app.windows().find((window) => window.url().startsWith("oc://"))

test("the native splash shows the 20px ring, then hands off to the main window", async () => {
  const session = await profile()

  const app = await electron.launch({
    executablePath: String(electronPath),
    args: [main, `--user-data-dir=${path.join(session.root, "userdata")}`],
    env: session.env,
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
        width: box.width,
        height: box.height,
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
    await stop(app, session.env)
  }
})
