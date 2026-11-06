import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { spawnSync } from "node:child_process"
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import { createServer } from "node:net"
import { tmpdir } from "node:os"
import path from "node:path"

/**
 * First-launch onboarding in the real application: the built main process, the production renderer, and the backend
 * the application starts for a throwaway profile. Nothing here reads or writes the machine's own profile.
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

const COMPLETE_FLAG = "firstLaunchOnboardingComplete"

type Session = {
  root: string
  env: NodeJS.ProcessEnv
  app?: ElectronApplication
  page?: Page
}

const freePort = () =>
  new Promise<number>((resolve) => {
    const probe = createServer()
    probe.listen(0, "127.0.0.1", () => {
      const port = (probe.address() as { port: number }).port
      probe.close(() => resolve(port))
    })
  })

/** The profile's own environment: its own XDG tree, its own userData root, no inherited openbots_* variable. */
function profile(): Session {
  const root = mkdtempSync(path.join(tmpdir(), "openbots-onboarding-e2e-"))
  const inherited = Object.fromEntries(Object.entries(process.env).filter(([key]) => !key.startsWith("openbots_")))

  return {
    root,
    env: {
      ...inherited,
      openbots_DESKTOP_REMOTE_DEBUGGING_PORT: "0",
      XDG_DATA_HOME: path.join(root, "data"),
      XDG_CONFIG_HOME: path.join(root, "config"),
      XDG_STATE_HOME: path.join(root, "state"),
      openbots_DESKTOP_TEST_ROOT: root,
      ...(cliDev ? { openbots_DESKTOP_CLI_DEV: cliDev, openbots_DESKTOP_SERVER_CHANNEL: "local" } : {}),
    },
  }
}

/** The main-process store, which owns the authoritative completion flag. */
function stored(session: Session): Record<string, unknown> {
  const file = path.join(session.root, "desktop", "openbots.settings")

  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) : {}
}

/** A port this launch chose, so the backend never contends with the machine's own elected service. */
async function writeServicePort(session: Session) {
  const config = path.join(session.root, "config", "opencode")
  mkdirSync(config, { recursive: true })

  for (const name of ["service.json", "service-local.json"])
    writeFileSync(path.join(config, name), JSON.stringify({ port: await freePort() }))
}

async function boot(session: Session) {
  await writeServicePort(session)
  session.app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main, `--user-data-dir=${path.join(session.root, "userdata")}`],
    env: session.env,
  })

  // The splash window opens first; the application lives on its own scheme.
  await expect.poll(() => session.app!.windows().find((w) => w.url().startsWith("oc://")), { timeout: 180_000 }).toBeTruthy()
  session.page = session.app.windows().find((w) => w.url().startsWith("oc://"))!
  await session.page.bringToFront()
}

async function stop(session: Session) {
  const child = session.app?.process()
  await Promise.race([session.app?.close(), new Promise((resolve) => setTimeout(resolve, 20_000))]).catch(() => {})
  if (child && child.exitCode === null) child.kill("SIGKILL")
  // Only this profile's backend is stopped; the machine's own service is never touched.
  spawnSync(
    cliDev ? "bun" : bundledCli,
    [...(cliDev ? ["run", "--cwd", cliDev, "src/index.ts"] : []), "service", "stop"],
    { env: session.env, stdio: "pipe" },
  )
}

const dialog = (session: Session) => session.page!.getByRole("dialog")
const nameField = (session: Session) => session.page!.locator('[data-action="onboarding-welcome-name"]')
const continueButton = (session: Session) => session.page!.locator('[data-action="onboarding-welcome-continue"]')

/** The profile screen, reached the way a person reaches it, showing whatever name is stored. */
async function storedNameInSettings(session: Session) {
  const deadline = Date.now() + 60_000
  const settingsWindow = async () => {
    for (const window of session.app!.windows())
      if (await window.locator('[data-testid="settings-screen"]').count()) return window
  }

  // A relaunched window can miss the first chord while it restores focus, so it is asked once more.
  await session.page!.bringToFront()
  await session.page!.locator("body").click()
  await session.page!.keyboard.press("Control+,")

  let window = await settingsWindow()
  let asked = false

  while (!window && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 500))
    if (!asked && Date.now() > deadline - 45_000) {
      asked = true
      await session.page!.keyboard.press("Control+,")
    }
    window = await settingsWindow()
  }

  if (!window) throw new Error("Settings did not open in any window")
  await window.locator(".settings-nav").getByRole("tab", { name: "Profile", exact: true }).click()

  return window.getByRole("textbox", { name: "Preferred Name", exact: true })
}

test.describe.configure({ mode: "serial" })

test("E2E-01 a fresh profile asks for a name, saves it, and completes onboarding", async () => {
  const session = profile()

  // Before launch: no completion flag, no name, no project.
  expect(stored(session)).toEqual({})

  await boot(session)

  // The launch really is the throwaway profile.
  expect(session.app!.process().spawnargs.join(" ")).toContain(session.root)

  await expect(dialog(session)).toBeVisible({ timeout: 120_000 })
  await expect(dialog(session).getByText("Welcome to OpenBots", { exact: true })).toBeVisible()
  await expect(nameField(session)).toBeVisible()
  await expect(continueButton(session)).toBeDisabled()
  expect(stored(session)[COMPLETE_FLAG]).not.toBe(true)

  await nameField(session).fill("Ada Lovelace")
  await expect(continueButton(session)).toBeEnabled()
  await continueButton(session).click()

  await expect(dialog(session)).toBeHidden({ timeout: 120_000 })
  await expect.poll(() => stored(session)[COMPLETE_FLAG]).toBe(true)

  // The default project was created inside the profile's own documents directory.
  expect(readdirSync(path.join(session.root, "documents"))).toHaveLength(1)

  const saved = await storedNameInSettings(session)
  await expect(saved).toHaveValue("Ada Lovelace")

  await stop(session)
})

test("E2E-02 relaunching the same profile skips onboarding and keeps the name and project", async () => {
  const session = profile()
  await boot(session)
  await expect(dialog(session)).toBeVisible({ timeout: 120_000 })
  await nameField(session).fill("Grace Hopper")
  await continueButton(session).click()
  await expect(dialog(session)).toBeHidden({ timeout: 120_000 })
  await expect.poll(() => stored(session)[COMPLETE_FLAG]).toBe(true)
  await stop(session)

  await boot(session)

  // No welcome step, and no second project.
  await expect(dialog(session)).toHaveCount(0)
  await expect.poll(() => stored(session)[COMPLETE_FLAG]).toBe(true)
  expect(readdirSync(path.join(session.root, "documents"))).toHaveLength(1)

  const saved = await storedNameInSettings(session)
  await expect(saved).toHaveValue("Grace Hopper")

  await stop(session)
})

test("E2E-04 closing before Continue resumes onboarding on the next launch", async () => {
  const session = profile()
  await boot(session)
  await expect(dialog(session)).toBeVisible({ timeout: 120_000 })
  expect(stored(session)[COMPLETE_FLAG]).not.toBe(true)
  await stop(session)

  // Nothing was claimed: no project directory, no completion.
  expect(readdirSync(path.join(session.root, "documents"))).toHaveLength(0)
  expect(stored(session)[COMPLETE_FLAG]).not.toBe(true)

  await boot(session)
  await expect(dialog(session)).toBeVisible({ timeout: 120_000 })
  expect(readdirSync(path.join(session.root, "documents"))).toHaveLength(0)

  await stop(session)
})