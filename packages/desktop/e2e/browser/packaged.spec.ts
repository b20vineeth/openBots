import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { homedir, tmpdir } from "node:os"
import path from "node:path"
import { registrationName } from "../../src/main/service/registration-file"

/**
 * The packaged application, launched the way an installed user launches it: the executable from the
 * packaged directory, its bundled CLI, no development server and no renderer URL.
 *
 * Each run gets a throwaway profile and its own managed-service port, because this machine already
 * runs an elected background service on the default port; the isolated profile cannot see that
 * service's registration, so without a port of its own the app would sit on its boot screen waiting
 * for a service it cannot start.
 */
const unpacked = path.join(import.meta.dirname, "..", "..", "dist", "win-unpacked")
const shots = path.join(import.meta.dirname, "..", "..", "..", "..", "node_modules", ".cache", "browser-e2e")

const executable = () =>
  existsSync(unpacked)
    ? readdirSync(unpacked)
        .filter((name) => name.endsWith(".exe") && name !== "elevate.exe" && !name.startsWith("openbots-cli"))
        .map((name) => path.join(unpacked, name))
        .sort((a, b) => readFileSync(b).length - readFileSync(a).length)[0]
    : undefined

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer()
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as { port: number }).port
      probe.close(() => resolve(port))
    })
  })

/** Whether the operating system still has a process with this identifier. */
const alive = (pid: number) => {
  try {
    process.kill(pid, 0)

    return true
  } catch {
    return false
  }
}

/** How many running processes match an image name, as the OS reports them. */
const running = (image: string) => {
  try {
    const output = execFileSync("tasklist", ["/FI", `IMAGENAME eq ${image}`, "/NH", "/FO", "CSV"], { encoding: "utf8" })

    return output.split("\n").filter((line) => line.toLowerCase().includes(image.toLowerCase())).length
  } catch {
    return 0
  }
}

let app: ElectronApplication
let page: Page
let root = ""
let exe = ""
let env: NodeJS.ProcessEnv = {}
/** Services this machine was already running before the test launched its own. */
let servicesBefore = 0

async function launch() {
  app = await electron.launch({ executablePath: exe, args: [], env: { ...env, openbots_DESKTOP_TEST_ROOT: root } })
  page = await app.firstWindow()
}

/** The application's own renderer window; the splash window opens first. */
async function rendererWindow() {
  const found = () => app.windows().find((window) => window.url().startsWith("oc://"))

  await expect.poll(() => Boolean(found()), { timeout: 90_000 }).toBe(true)

  return found()!
}

test.beforeEach(async () => {
  exe = executable()!
  root = mkdtempSync(path.join(tmpdir(), "openbots-packaged-"))
  env = {
    ...process.env,
    XDG_DATA_HOME: path.join(root, "data"),
    XDG_CONFIG_HOME: path.join(root, "config"),
    XDG_STATE_HOME: path.join(root, "state"),
  }
  servicesBefore = running("openbots-cli.exe")

  // This suite exercises an installed application, not first-run onboarding (which has its own
  // suite). Seed the completion flag so the packaged window opens on the product shell.
  mkdirSync(path.join(root, "desktop"), { recursive: true })
  writeFileSync(
    path.join(root, "desktop", "openbots.settings"),
    JSON.stringify({ firstLaunchOnboardingComplete: true }),
  )

  // The bundled CLI writes the service configuration the app's own service will use.
  execFileSync(
    path.join(unpacked, "resources", "openbots-cli.exe"),
    ["service", "set", "port", String(await freePort())],
    { env, stdio: "pipe" },
  )

  await launch()
})

test.afterEach(async () => {
  // A test that already closed the application must not fail here, and a hung quit is a finding of
  // its own rather than a reason to wait out the whole timeout.
  await Promise.race([app?.close(), new Promise((resolve) => setTimeout(resolve, 20_000))]).catch(() => {})
  // The service this profile started is stopped the way the profile's own CLI stops it, so one run
  // leaves nothing behind for the next test or for the machine.
  execFileSync(path.join(unpacked, "resources", "openbots-cli.exe"), ["service", "stop"], { env, stdio: "pipe" })
  // Give the profile's service time to exit so the next test starts from the same baseline.
  await expect.poll(() => running("openbots-cli.exe"), { timeout: 20_000 }).toBeLessThanOrEqual(servicesBefore)
})

test("the packaged application starts its backend and reaches its own interface", async () => {
  const build = await app.evaluate(({ app }) => ({
    packaged: app.isPackaged,
    version: app.getVersion(),
    appPath: app.getAppPath(),
  }))

  expect(build.packaged).toBe(true)
  expect(path.basename(build.appPath)).toBe("app.asar")
  expect(build.version).toMatch(/^\d+\.\d+\.\d+/)

  // The first window is the splash, drawn by a renderer that is already running.
  await expect(page.locator("body")).not.toBeEmpty({ timeout: 30_000 })

  // The application window comes from the archive over the application's own scheme, because no
  // renderer URL was provided: a packaged build never points at a development server.
  page = await rendererWindow()
  expect(page.url()).toMatch(/^oc:\/\/renderer\//)
  expect(page.url()).not.toMatch(/^https?:/)

  // The window reaches the product, not just its boot screen: this is the shell a user sees.
  await expect(page.locator('[data-slot="sidebar-rail"]')).toBeVisible({ timeout: 90_000 })

  // Its own managed service came up on loopback, which is what the UI is waiting for.
  const day = readdirSync(path.join(root, "desktop", "logs"))[0]
  const main = readFileSync(path.join(root, "desktop", "logs", day, "main.log"), "utf8")
  expect(main).toContain("v2 CLI background service ready")
  expect(main).toContain("http://127.0.0.1:")

  await mkdirSync(shots, { recursive: true })
  await page.screenshot({ path: path.join(shots, "packaged-launch.png") })

  // What the packaged application costs before any browser tab exists, recorded rather than
  // asserted so the release report carries a number from this build.
  const metrics = await app.evaluate(({ app }) => app.getAppMetrics())
  const workingSet = metrics.reduce((sum, metric) => sum + (metric.memory?.workingSetSize ?? 0), 0)
  console.log(
    `\nPACKAGED RESOURCES\nstartup, no tabs: ${Math.round(workingSet / 1024 / 10) / 100} GB working set across ${metrics.length} processes\n`,
  )
})

test("the window the packaged build shows keeps the hardened preferences", async () => {
  await rendererWindow()

  // The preferences the running window really has, not the ones its source asks for: a packaged
  // build is the only place where a missing preload or a relaxed default would go unnoticed.
  const preferences = await app.evaluate(({ BrowserWindow }) =>
    BrowserWindow.getAllWindows()
      .map((window) => ({ url: window.webContents.getURL(), ...window.webContents.getLastWebPreferences() }))
      .find((entry) => entry.url.startsWith("oc://")),
  )

  expect(preferences).toBeDefined()
  expect(preferences!.sandbox).toBe(true)
  expect(preferences!.contextIsolation).toBe(true)
  expect(preferences!.nodeIntegration).toBe(false)
  // A renderer that could host <webview> could bypass the embedded browser's own navigation policy.
  expect(preferences!.webviewTag).not.toBe(true)
})

test("the packaged build carries the embedded browser and its extensions host", () => {
  const asar = readFileSync(path.join(unpacked, "resources", "app.asar"))

  // The shipped right-side pane, the native page host and the browser operations all ship inside
  // the archive. The embedded card is a component-test/story surface, not the production pane.
  for (const marker of ["browser-bar", "browser.pane.unavailable", "browser_tabs_open"])
    expect(asar.includes(marker), `app.asar is missing ${marker}`).toBe(true)
  // The bundled backend ships beside the archive, and the profile really came from the throwaway root.
  expect(existsSync(path.join(unpacked, "resources", "openbots-cli.exe"))).toBe(true)
  expect(existsSync(path.join(root, "desktop"))).toBe(true)
})

test("closing the packaged application leaves no app process and relaunching reuses its service", async () => {
  // Two full launches: each one shows the splash, starts or adopts the backend and reaches the shell.
  test.setTimeout(240_000)
  /** The application's own log for this profile, which records the service it started. */
  const appLog = () => {
    try {
      const day = readdirSync(path.join(root, "desktop", "logs"))[0]

      return readFileSync(path.join(root, "desktop", "logs", day, "main.log"), "utf8")
    } catch {
      return ""
    }
  }
  const waitReady = async () => {
    page = await rendererWindow()
    await expect(page.locator('[data-slot="sidebar-rail"]')).toBeVisible({ timeout: 90_000 })
    await expect.poll(() => appLog().includes("v2 CLI background service ready"), { timeout: 60_000 }).toBe(true)
  }

  await waitReady()
  expect(appLog()).toContain("http://127.0.0.1:")
  const services = running("openbots-cli.exe")

  await app.close()
  await expect.poll(() => running(path.basename(exe)), { timeout: 30_000 }).toBe(0)

  // Launching again in the same profile reuses the backend rather than starting a second one.
  await launch()
  await waitReady()
  expect(running("openbots-cli.exe")).toBeLessThanOrEqual(services)
  await app.close()
  await expect.poll(() => running(path.basename(exe)), { timeout: 30_000 }).toBe(0)
})

test("the backend the application starts stays in its own profile and can be stopped", async () => {
  test.setTimeout(240_000)

  // Where this profile's own backend must register, and where the machine keeps its own. A shared
  // state root used to send the application's backend to the machine's file, which left a backend
  // running behind a profile whose `service stop` could not find it. The file is named after the
  // channel this build's CLI registers under, so a branch build must not be assumed to write
  // `service.json`.
  const version = readFileSync(path.join(unpacked, "resources", "openbots-cli.version"), "utf8").trim()
  const registration = path.join(root, "state", "openbots", registrationName(version))
  const machine = path.join(homedir(), ".local", "state", "openbots", registrationName(version))
  const machineBefore = existsSync(machine) ? readFileSync(machine, "utf8") : undefined

  page = await rendererWindow()
  await expect(page.locator('[data-slot="sidebar-rail"]')).toBeVisible({ timeout: 90_000 })
  await expect.poll(() => existsSync(registration), { timeout: 90_000 }).toBe(true)

  const started = JSON.parse(readFileSync(registration, "utf8")) as { pid: number }
  expect(alive(started.pid)).toBe(true)

  // A clean quit ends the application's own processes. The backend it started is not the
  // application — it is a shared service the next launch reuses — so it stays, registered where the
  // supported stop command finds it rather than detached from every way of ending it.
  await app.close()
  await expect.poll(() => running(path.basename(exe)), { timeout: 30_000 }).toBe(0)
  expect(existsSync(registration), "the profile's backend registration survived the quit").toBe(true)

  execFileSync(path.join(unpacked, "resources", "openbots-cli.exe"), ["service", "stop"], { env, stdio: "pipe" })
  await expect.poll(() => alive(started.pid), { timeout: 60_000 }).toBe(false)

  // Nothing about the machine's own service state was read, adopted or overwritten.
  expect(existsSync(machine) ? readFileSync(machine, "utf8") : undefined).toBe(machineBefore)
})
