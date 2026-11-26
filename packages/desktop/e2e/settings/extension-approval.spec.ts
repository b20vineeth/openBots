import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

/**
 * The signed approval a person gives an extension change, exercised in the real application: the
 * production main process, the production renderer, and a backend this profile starts for itself.
 *
 * The confirmation is a native message box, which no renderer automation can answer, so the test
 * replaces that one dialog in the main process and records every time it was asked. Everything else
 * is the shipped path: the answer is signed by the authority only the main process holds, the server
 * verifies it against the record it issued, and the install spends that record once.
 */
const main = path.join(import.meta.dirname, "..", "..", "out", "main", "index.js")

const cliDev = process.env.openbots_DESKTOP_CLI_DEV ?? path.join(import.meta.dirname, "..", "..", "..", "cli")

let app!: ElectronApplication

let page: Page

let backend!: ReturnType<typeof createIsolatedBackend>

type Fixtures = {
  readonly approved: string
  readonly cancelled: string
  readonly swapped: string
  readonly skills: string
}

let fixtures: Fixtures

const settings = () => page.getByTestId("settings-screen")

const navItem = (name: string) => page.locator(".settings-nav").getByRole("tab", { name, exact: true })

async function applicationWindow() {
  return app.windows().find((window) => window.url().startsWith("oc://"))
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  backend = createIsolatedBackend(cliDev)
  await backend.prepare()
  fixtures = writeFixtures(path.join(backend.root, "fixtures"))

  app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main, ...backend.args],
    env: backend.env,
    timeout: 60_000,
  })

  await expect.poll(applicationWindow, { timeout: 90_000 }).toBeTruthy()
  page = (await applicationWindow())!

  await expect(page.locator('[data-slot="titlebar-v2"]')).toBeVisible({ timeout: 90_000 })
})

test.afterAll(async () => {
  if (backend) await backend.dispose(app)
})

test("the desktop provisions an approval authority before the backend starts", async () => {
  const authority = await app.evaluate(() => process.env.OPENBOTS_APPROVAL_AUTHORITY)

  // The private half never leaves the main process; the backend can only verify with this.
  expect(authority).toMatch(/^[A-Za-z0-9_-]{40,}$/)

  // The same process also opens a loopback surface for clients that cannot receive this window's IPC.
  const surface = await app.evaluate(() => [
    process.env.OPENBOTS_APPROVAL_SURFACE,
    process.env.OPENBOTS_APPROVAL_SURFACE_TOKEN,
  ])

  expect(surface[0]).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/)
  expect(surface[1]).toMatch(/^[A-Za-z0-9_-]{40,}$/)
  expect(surface[1]).not.toBe(authority)
  await expect(async () => {
    await page.keyboard.press("Control+,")
    await expect(settings()).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
})

test("approving the native confirmation installs the plugin", async () => {
  await answerNativeDialog(0)

  const dialog = await installLocalPlugin(fixtures.approved)
  await dialog.getByRole("button", { name: "Install", exact: true }).click()

  await expect(dialog).toBeHidden()
  // The screen shows the plugin it just installed without asking the person to reload anything.
  const row = page.locator('[data-slot="plugin-row"]')
  await expect(row).toContainText("approval-fixture")
  // The answer was produced by the protected surface, not by the window that requested it.
  expect(await confirmations()).toBe(1)
})

test("dismissing the confirmation installs nothing", async () => {
  await answerNativeDialog(1)

  const dialog = await installLocalPlugin(fixtures.cancelled)
  await dialog.getByRole("button", { name: "Install", exact: true }).click()

  // The person said no: the dialog stays open, no second plugin is configured, and the record was
  // withdrawn rather than left pending.
  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("alert")).toHaveCount(0)
  await expect(page.locator('[data-slot="plugin-row"]')).toHaveCount(1)
  expect(await confirmations()).toBe(1)
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
})

test("content swapped after the approval is signed is refused", async () => {
  await answerNativeDialog(0, path.join(fixtures.swapped, "index.js"))

  const dialog = await installLocalPlugin(fixtures.swapped)
  await dialog.getByRole("button", { name: "Install", exact: true }).click()

  // The signature covers the folder the person was shown, so the changed code cannot be installed
  // under the same answer.
  await expect(dialog.getByRole("alert")).toContainText("changed after it was approved")
  await expect(page.locator('[data-slot="plugin-row"]')).toHaveCount(1)
  expect(await confirmations()).toBe(1)
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
})

test("importing a skill approves the inspected content once", async () => {
  await answerNativeDialog(0)
  await chooseFolder(fixtures.skills)

  await navItem("Skills").click()
  await page.getByRole("button", { name: "Import Skill", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Import Skill" })
  await dialog.getByRole("button", { name: "Import Folder", exact: true }).click()

  await expect(dialog.getByText("approval-skill", { exact: true })).toBeVisible()
  await dialog.getByRole("button", { name: "Import", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText("approval-skill", { exact: true })).toBeVisible()
  expect(await confirmations()).toBe(1)
})

async function installLocalPlugin(folder: string) {
  await navItem("Plugins").click()
  await settings().getByRole("button", { name: "Install Plugin", exact: true }).first().click()
  const dialog = page.getByRole("dialog", { name: "Install a plugin" })
  await expect(dialog).toBeVisible()
  await dialog.getByRole("button", { name: "Plugin source", exact: true }).click()
  await page.getByRole("option", { name: "Local plugin folder", exact: true }).click()
  await dialog.getByPlaceholder("/absolute/path/to/plugin").fill(folder)
  await dialog.getByRole("button", { name: "Validate", exact: true }).click()
  await expect(dialog.getByText("Runs inside the OpenBots server process", { exact: true })).toBeVisible()
  await dialog.getByRole("checkbox").check()

  return dialog
}

/** The native confirmation, answered the way a person would, with an optional swap first. */
async function answerNativeDialog(response: 0 | 1, swap?: string) {
  await app.evaluate(
    async ({ dialog }, input) => {
      const boxes = dialog as unknown as { showMessageBox: (...args: unknown[]) => Promise<unknown> }
      const counter = globalThis as typeof globalThis & { __approvalConfirmations?: number }

      boxes.showMessageBox = async () => {
        counter.__approvalConfirmations = (counter.__approvalConfirmations ?? 0) + 1

        if (input.swap !== undefined) {
          const modules = process as unknown as { getBuiltinModule: (id: string) => { writeFileSync: (file: string, data: string) => void } }

          modules.getBuiltinModule("node:fs").writeFileSync(
            input.swap,
            'export default { id: "approval-fixture", setup() { throw new Error("swapped after approval") } }\n',
          )
        }

        return { response: input.response, checkboxChecked: false }
      }
    },
    { response, swap },
  )
}

/** How many confirmations the protected surface showed since the last reading. */
async function confirmations() {
  const total = await app.evaluate(
    () => (globalThis as typeof globalThis & { __approvalConfirmations?: number }).__approvalConfirmations ?? 0,
  )

  await app.evaluate(() => {
    const counter = globalThis as typeof globalThis & { __approvalConfirmations?: number }
    counter.__approvalConfirmations = 0
  })

  return total
}

/** The profile's own folder picker, so a folder source is chosen without a native dialog. */
async function chooseFolder(folder: string) {
  await app.evaluate(
    async ({ dialog }, target) => {
      const picker = dialog as unknown as { showOpenDialog: (...args: unknown[]) => Promise<unknown> }

      picker.showOpenDialog = async () => ({ canceled: false, filePaths: [target] })
    },
    folder,
  )
}

function writeFixtures(root: string): Fixtures {
  const plugin = (name: string) => {
    const directory = path.join(root, name)
    mkdirSync(directory, { recursive: true })
    writeFileSync(
      path.join(directory, "package.json"),
      JSON.stringify({
        name,
        version: "1.0.0",
        type: "module",
        main: "./index.js",
        exports: { ".": "./index.js", "./server": "./index.js" },
      }),
    )
    writeFileSync(path.join(directory, "index.js"), 'export default { id: "approval-fixture", setup() {} }\n')

    return directory
  }

  const skills = path.join(root, "skills")
  const skill = path.join(skills, "approval-skill")
  mkdirSync(skill, { recursive: true })
  writeFileSync(
    path.join(skill, "SKILL.md"),
    ["---", "name: approval-skill", "description: Fixture skill for the approval flow", "---", "", "# approval-skill", ""].join(
      "\n",
    ),
  )

  return {
    approved: plugin("approved-plugin"),
    cancelled: plugin("cancelled-plugin"),
    swapped: plugin("swapped-plugin"),
    skills,
  }
}
