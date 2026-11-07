import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync, readFileSync, readdirSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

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
  backend: ReturnType<typeof createIsolatedBackend>
  root: string
  env: NodeJS.ProcessEnv
  app?: ElectronApplication
  page?: Page
}

const sessions: Session[] = []

/** The profile's own environment: its own XDG tree, its own userData root, no inherited openbots_* variable. */
function profile(): Session {
  const backend = createIsolatedBackend(cliDev, { onboarding: false })
  const session = { backend, root: backend.root, env: backend.env }
  sessions.push(session)
  return session
}

/** The main-process store, which owns the authoritative completion flag. */
function stored(session: Session): Record<string, unknown> {
  const file = path.join(session.root, "desktop", "openbots.settings")

  return existsSync(file) ? (JSON.parse(readFileSync(file, "utf8")) as Record<string, unknown>) : {}
}

async function boot(session: Session) {
  await session.backend.prepare()
  session.app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main, ...session.backend.args],
    env: session.env,
    timeout: 60_000,
  })

  // The splash window opens first; the application lives on its own scheme.
  await expect.poll(() => session.app!.windows().find((w) => w.url().startsWith("oc://")), { timeout: 180_000 }).toBeTruthy()
  session.page = session.app.windows().find((w) => w.url().startsWith("oc://"))!
  await session.page.bringToFront()
}

async function stop(session: Session) {
  const app = session.app

  session.app = undefined
  session.page = undefined
  await session.backend.close(app)
}

test.afterEach(async () => {
  for (const session of sessions.splice(0)) await session.backend.dispose(session.app)
})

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