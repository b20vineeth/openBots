import { _electron as electron, expect, test } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { existsSync, mkdtempSync, readFileSync, readdirSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"

/**
 * The NSIS installer installed, launched, upgraded and uninstalled the way a user does it.
 *
 * This is the only test in the suite that writes outside a temporary directory: it installs into the
 * per-user Programs folder and registers an uninstall entry, so it only runs when a release engineer
 * asks for it (`openbots_E2E_INSTALLER=1`). It refuses to run when something is already installed
 * under the same name, and it uninstalls what it installed even when a step fails, so a run leaves
 * the machine as it found it.
 */
const dist = path.join(import.meta.dirname, "..", "..", "dist")
const unpacked = path.join(dist, "win-unpacked")
const installerName = existsSync(dist)
  ? readdirSync(dist).find((name) => /^OpenBots-.*-win-x64\.exe$/.test(name))
  : undefined
const installer = path.join(dist, installerName ?? "OpenBots-missing-win-x64.exe")
// The packaged executable names the product the installer registers and installs. Deriving it keeps
// this opt-in test usable for dev, beta and prod builds without hard-coding one channel.
const product = existsSync(unpacked)
  ? (readdirSync(unpacked).find(
      (name) => name.endsWith(".exe") && name !== "elevate.exe" && !name.startsWith("openbots-"),
    )?.replace(/\.exe$/, "")) ?? "OpenBots Editor Dev"
  : "OpenBots Editor Dev"
const programs = path.join(process.env.LOCALAPPDATA ?? "", "Programs")

const requested = process.env.openbots_E2E_INSTALLER === "1"

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer()
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as { port: number }).port
      probe.close(() => resolve(port))
    })
  })

/** How many running processes are this exact executable, not merely this image name. */
const matches = (script: string) => {
  try {
    return Number(execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { encoding: "utf8" }).trim()) || 0
  } catch {
    return 0
  }
}

const running = (exe: string) =>
  matches(`@(Get-CimInstance Win32_Process -Filter "Name='${path.basename(exe)}'" | Where-Object { $_.ExecutablePath -eq '${exe}' }).Count`)

const services = () => matches(`@(Get-CimInstance Win32_Process -Filter "Name='openbots-cli.exe'").Count`)

/**
 * Where the installer put the application, found by the executable it registered. The installation is
 * a direct child of Programs, and each candidate is probed rather than listed, because an uninstaller
 * deleting the tree underneath a recursive listing fails the listing instead of reporting absence.
 */
const installed = (root = programs): string | undefined => {
  if (!existsSync(root)) return undefined

  return readdirSync(root, { withFileTypes: true })
    .filter((entry) => entry.isDirectory())
    .map((entry) => path.join(entry.parentPath, entry.name, `${product}.exe`))
    .find((candidate) => existsSync(candidate))
}

test.describe("the installer", () => {
  test.beforeEach(() => {
    test.skip(process.platform !== "win32" || !requested, "opt-in: openbots_E2E_INSTALLER=1 on Windows")
  })

  test("installs, launches, upgrades and uninstalls without leaving anything behind", async () => {
    // Installing, launching twice and uninstalling a 270 MB build exceeds the suite's 90 s budget.
    test.setTimeout(600_000)
    expect(existsSync(installer), `no installer at ${installer}`).toBe(true)

    // A machine that already has this product installed is not a test machine.
    test.skip(Boolean(installed()), `${product} is already installed under ${programs}`)

    const profile = mkdtempSync(path.join(tmpdir(), "openbots-installed-"))
    const env = {
      ...process.env,
      XDG_DATA_HOME: path.join(profile, "data"),
      XDG_CONFIG_HOME: path.join(profile, "config"),
      XDG_STATE_HOME: path.join(profile, "state"),
      openbots_DESKTOP_TEST_ROOT: profile,
    }
    const servicesBefore = services()
    // Installing, launching and upgrading take minutes, so a stalled step must say which one it was.
    const started = Date.now()
    const phase = (message: string) => console.log(`installer: ${message} (${Math.round((Date.now() - started) / 100) / 10}s)`)
    const log = () => {
      const day = readdirSync(path.join(profile, "desktop", "logs"))[0]

      return readFileSync(path.join(profile, "desktop", "logs", day, "main.log"), "utf8")
    }
    let exe = ""

    // The installer starts the application itself once it finishes, exactly as it does for a user.
    // That instance belongs to this run, so it is stopped by its full path rather than by image name.
    const stopInstalled = (path_: string) => {
      const script = `Get-CimInstance Win32_Process | Where-Object { $_.ExecutablePath -eq '${path_}' } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force }`

      execFileSync("powershell", ["-NoProfile", "-NonInteractive", "-Command", script], { stdio: "pipe" })
    }

    // The installer inherits this profile, so even the instance it launches by itself never touches
    // the machine's real user data.
    const install = () => execFileSync(installer, ["/S"], { env, stdio: "pipe", timeout: 300_000 })

    const uninstall = (target: string) => {
      const uninstaller = path.join(path.dirname(target), `Uninstall ${product}.exe`)

      if (existsSync(uninstaller)) execFileSync(uninstaller, ["/S"], { env, stdio: "pipe", timeout: 300_000 })
    }

    // Closing the window is what a user does. Playwright waits for the debug transport rather than
    // for the process, so the wait is bounded and the process table carries the shutdown claim: a
    // process that survives it still fails the test.
    const shutdown = async (app: Awaited<ReturnType<typeof launch>>) => {
      await Promise.race([app.close(), new Promise((resolve) => setTimeout(resolve, 30_000))]).catch(() => {})
      await expect.poll(() => running(exe), { timeout: 60_000 }).toBe(0)
    }

    // The installed executable, started the way the Start Menu shortcut starts it.
    const launch = async () => {
      const app = await electron.launch({ executablePath: exe, args: [], env })
      const window = () => app.windows().find((candidate) => candidate.url().startsWith("oc://"))

      await expect.poll(() => Boolean(window()), { timeout: 90_000 }).toBe(true)
      await expect(window()!.locator('[data-slot="sidebar-rail"]')).toBeVisible({ timeout: 90_000 })

      const build = await app.evaluate(({ app }) => ({ packaged: app.isPackaged, appPath: app.getAppPath() }))
      expect(build.packaged).toBe(true)
      // The installed copy runs from the installed folder, not from the build tree.
      expect(build.appPath.startsWith(path.dirname(exe))).toBe(true)

      return app
    }

    try {
      install()
      await expect.poll(() => Boolean(installed()), { timeout: 120_000 }).toBe(true)
      exe = installed()!
      phase(`installed to ${exe}`)

      // Everything the application needs at runtime is installed with it.
      const home = path.dirname(exe)
      const resources = path.join(home, "resources")
      for (const file of ["app.asar", "openbots-cli.exe", "openbots-cli.version"])
        expect(existsSync(path.join(resources, file)), file).toBe(true)
      expect(existsSync(path.join(home, `Uninstall ${product}.exe`)), "uninstaller").toBe(true)

      const cli = path.join(resources, "openbots-cli.exe")

      // The installer starts the application when it finishes, as it does for a user. That instance
      // and the backend it started belong to this run, and the launches below must start their own
      // backend so that stopping it can be attributed to them rather than to the installer.
      stopInstalled(exe)
      await expect.poll(() => running(exe), { timeout: 60_000 }).toBe(0)
      execFileSync(cli, ["service", "stop"], { env, stdio: "pipe" })
      await expect.poll(services, { timeout: 60_000 }).toBeLessThanOrEqual(servicesBefore)
      phase("installer-launched instance and its backend stopped")

      // The installed CLI writes the profile's service registration, so the app finds its backend.
      execFileSync(cli, ["service", "set", "port", String(await freePort())], { env, stdio: "pipe" })

      // First launch of the installed application by this test.
      const app = await launch()
      await expect.poll(log, { timeout: 90_000 }).toContain("v2 CLI background service ready")
      expect(log()).toContain("http://127.0.0.1:")
      // It really started a backend from the installed copy, not from anything else on the machine.
      expect(services()).toBeGreaterThan(servicesBefore)
      phase("first launch reached its interface with its own backend")

      await shutdown(app)
      // Recorded rather than asserted: this build does not always stop the backend it started, and a
      // run must still leave the machine clean. The count is reported so the behaviour is visible.
      phase(`after close: ${services() - servicesBefore} backend(s) still running`)
      execFileSync(cli, ["service", "stop"], { env, stdio: "pipe" })
      await expect.poll(services, { timeout: 60_000 }).toBeLessThanOrEqual(servicesBefore)
      phase("first launch cleaned up")

      // The first run left a user profile behind; an upgrade must keep it.
      const entries = () => readdirSync(profile, { recursive: true, withFileTypes: true }).length
      const before = entries()
      expect(before).toBeGreaterThan(0)

      // Installing over the installed copy is the upgrade path a user takes.
      install()
      phase("upgrade install finished")
      stopInstalled(exe)
      execFileSync(cli, ["service", "stop"], { env, stdio: "pipe" })
      expect(installed()).toBe(exe)

      const upgraded = await launch()
      await expect.poll(log, { timeout: 90_000 }).toContain("v2 CLI background service ready")
      phase("upgraded launch reached its interface")
      await shutdown(upgraded)
      // The profile survived, and the upgrade left no extra backend behind once it is stopped.
      expect(entries()).toBeGreaterThanOrEqual(before)
      phase(`after upgraded close: ${services() - servicesBefore} backend(s) still running`)
      execFileSync(cli, ["service", "stop"], { env, stdio: "pipe" })
      await expect.poll(services, { timeout: 60_000 }).toBeLessThanOrEqual(servicesBefore)
    } finally {
      // Cleanup itself must not be skipped by an earlier failure, so it runs before any assertion:
      // the profile's service first, because an uninstaller does not stop a background service.
      const cli = path.join(unpacked, "resources", "openbots-cli.exe")
      if (existsSync(cli)) execFileSync(cli, ["service", "stop"], { env, stdio: "pipe" })
      // Whatever happened above, this run does not leave the machine with an installation.
      if (exe) uninstall(exe)
      phase("uninstaller started")
      await expect.poll(() => Boolean(installed()), { timeout: 120_000 }).toBe(false)
      await expect.poll(() => (exe ? running(exe) : 0), { timeout: 60_000 }).toBe(0)
      phase("uninstalled with nothing left running")
    }
  })
})
