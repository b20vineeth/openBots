import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

/**
 * Agent Management in the real desktop application: the built main process, the production renderer,
 * and the backend the application starts for its own throwaway profile. Agents are created and edited
 * through the shipped Settings UI, so the persistence path under test is the one a person uses.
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

const artifacts = path.join(import.meta.dirname, "artifacts")
const agentName = "release-reviewer"
const copyName = "release-copy"

let app: ElectronApplication | undefined
let page!: Page
let backend!: ReturnType<typeof createIsolatedBackend>
const rendererErrors: string[] = []

const settings = () => page.locator(".settings-screen")
const navItem = (name: string) => settings().locator(".settings-nav").getByRole("tab", { name, exact: true })
const agentRows = () => page.locator('[data-slot="agent-row"]')
const agentRow = (name: string) => agentRows().filter({ has: page.getByText(name, { exact: true }) })
const dialog = (name: string) => page.getByRole("dialog", { name, exact: true })

async function applicationWindow() {
  return app?.windows().find((window) => window.url().startsWith("oc://"))
}

async function launch() {
  app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main, ...backend.args],
    env: backend.env,
    timeout: 60_000,
  })

  const collect = (window: Page) => {
    window.on("pageerror", (error) => rendererErrors.push(error.message))
    window.on("console", (message) => {
      if (message.type() === "error") rendererErrors.push(message.text())
    })
  }

  await expect.poll(applicationWindow, { timeout: 60_000 }).toBeTruthy()
  page = (await applicationWindow())!
  app.on("window", collect)
  app.windows().forEach(collect)
  await page.bringToFront()
}

async function boot() {
  await expect(async () => {
    if (app) await backend.close(app)
    app = undefined
    await backend.prepare()
    await launch()
    await expect(page.locator("body")).toContainText(/No projects yet|New Project|Projects|Welcome/, {
      timeout: 30_000,
    })
    await backend.capture()
    await openSettings()
  }).toPass({ timeout: 240_000 })
}

/**
 * Opens Settings with the shipped shortcut, retried because an early keypress is dropped. The main
 * window is focused first: a keypress sent to an unfocused Electron window never reaches the shell.
 */
async function openSettings() {
  await expect(async () => {
    await app?.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find((item) => item.webContents.getURL().startsWith("oc://"))
      window?.focus()
      window?.webContents.focus()
    })
    await page.keyboard.press("Control+,")
    await expect(settings()).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 90_000 })
}

async function setScheme(scheme: "light" | "dark") {
  await page.evaluate((value) => {
    document.documentElement.dataset.colorScheme = value
    document.documentElement.dataset.theme = value
    document.documentElement.style.colorScheme = value
  }, scheme)
  await expect(page.locator("html")).toHaveAttribute("data-theme", scheme)
}

async function openAgents() {
  if (!(await settings().isVisible())) await openSettings()
  await expect(navItem("Agents")).toBeEnabled()
  await navItem("Agents").click()
  await expect(navItem("Agents")).toHaveAttribute("aria-selected", "true")
  await expect(page.locator(".settings-nav-group-header", { hasText: "AI" })).toBeVisible()
  await expect(page.getByRole("heading", { name: "Agents", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "New agent", exact: true })).toBeVisible()
}

async function openCreate() {
  await page.getByRole("button", { name: "New agent", exact: true }).click()
  const form = dialog("New agent")
  await expect(form).toBeVisible()
  return form
}

async function openEdit(name: string) {
  await agentRow(name).getByRole("button", { name: "Edit", exact: true }).click()
  const form = dialog("Edit agent")
  await expect(form).toBeVisible()
  return form
}

function selectIn(container: Locator, label: string) {
  return container
    .locator("label")
    .filter({ hasText: label })
    .locator("[data-slot='settings-select-trigger']")
}

async function choose(container: Locator, label: string, option: string) {
  await selectIn(container, label).click()
  await page.getByRole("listbox").getByRole("option", { name: option, exact: true }).click()
}

function configDocument() {
  const directory = path.join(backend.root, "config", "openbots")
  const name = readdirSync(directory).find(
    (file) => file === "openbots.json" || file === "openbots.jsonc" || file === "opencode.json" || file === "opencode.jsonc",
  )
  if (!name) throw new Error(`No global configuration document in ${directory}`)
  return path.join(directory, name)
}

test.describe.configure({ mode: "serial", timeout: 300_000 })

test.beforeAll(async () => {
  mkdirSync(artifacts, { recursive: true })
  backend = createIsolatedBackend(cliDev)
  await boot()
})

test.afterAll(async () => {
  if (backend) await backend.dispose(app)
})

test("Agents opens from the AI navigation group and lists built-in and custom agents", async () => {
  await openAgents()

  await expect(page.getByRole("heading", { name: "Built-in agents", exact: true })).toBeVisible()
  await expect(agentRow("build")).toBeVisible()
  await expect(agentRow("build")).toContainText("Built-in")
  await expect(agentRow("build")).toContainText("System")
  await expect(agentRow("build")).not.toContainText("Read only")
  await expect(agentRow("build").getByRole("button", { name: "Edit", exact: true })).toHaveCount(1)
  await expect(agentRow("build").getByRole("button", { name: `Delete build`, exact: true })).toHaveCount(0)
  for (const id of ["coding", "testing", "code-review", "debugging", "security", "devops", "database"])
    await expect(agentRow(id)).toBeVisible()
  for (const id of ["browser-automation", "document-excel", "business-analyst", "research", "orchestrator"])
    await expect(agentRow(id)).toBeVisible()
  await expect(agentRow("verification")).toBeVisible()

  await setScheme("dark")
  await page.screenshot({ path: path.join(artifacts, "agents-list-dark.png") })
  await setScheme("light")
  await page.screenshot({ path: path.join(artifacts, "agents-list-light.png") })
  await setScheme("dark")
})

test("a built-in agent exposes its detail tabs, keeps an override, and resets to its defaults", async () => {
  await agentRow("coding").getByRole("button", { name: "Edit", exact: true }).click()
  const form = dialog("Edit agent")
  await expect(form).toBeVisible()
  for (const name of ["General", "AI Model", "Instructions", "Tools", "Skills", "Permissions", "Delegation", "Execution"])
    await expect(form.getByRole("button", { name, exact: true })).toBeVisible()
  await expect(form.locator('input[placeholder="release-reviewer"]')).toHaveValue("coding")
  await expect(form.locator('input[placeholder="release-reviewer"]')).toBeDisabled()

  await form.getByRole("button", { name: "Tools", exact: true }).click()
  await expect(form.locator('input[placeholder="read, edit, grep, shell, subagent"]')).toHaveValue(/read/)
  await form.getByRole("button", { name: "Skills", exact: true }).click()
  await expect(form.locator('input[placeholder="unit-tests, app-e2e-tests"]')).toHaveValue(/unit-tests/)
  await form.getByRole("button", { name: "Delegation", exact: true }).click()
  await expect(form.locator('input[placeholder="testing, code-review, debugging"]')).toHaveValue(/testing/)
  await expect(form.locator('input[placeholder="1"]')).toHaveValue("2")
  await page.screenshot({ path: path.join(artifacts, "agents-builtin-delegation.png") })

  await form.getByRole("button", { name: "General", exact: true }).click()
  await form.locator('input[placeholder="When this agent should be used"]').fill("Overridden coding description")
  await page.screenshot({ path: path.join(artifacts, "agents-builtin-detail.png") })
  await form.getByRole("button", { name: "Save changes", exact: true }).click()
  await expect(form).toBeHidden()

  await expect(agentRow("coding")).toContainText("Overridden")
  await expect(agentRow("coding")).toContainText("Overridden coding description")
  await page.screenshot({ path: path.join(artifacts, "agents-builtin-overridden.png") })

  await agentRow("coding").getByRole("button", { name: "Reset to default", exact: true }).click()
  await expect(agentRow("coding")).not.toContainText("Overridden coding description")
  await expect(agentRow("coding")).not.toContainText("Overridden")
})

test("the create form validates names and protects unsaved changes", async () => {
  const form = await openCreate()

  await form.locator('input[placeholder="release-reviewer"]').fill("Not Valid")
  await expect(form.getByText("Use lowercase letters, numbers, and single hyphens", { exact: false })).toBeVisible()
  await expect(form.getByRole("button", { name: "Create agent", exact: true })).toBeDisabled()
  await page.screenshot({ path: path.join(artifacts, "agents-create-validation.png") })

  await form.getByRole("button", { name: "Cancel", exact: true }).click()
  const discard = dialog("Discard changes?")
  await expect(discard).toBeVisible()
  await page.screenshot({ path: path.join(artifacts, "agents-unsaved-changes.png") })
  await discard.getByRole("button", { name: "Keep editing", exact: true }).click()
  await expect(form).toBeVisible()

  await form.getByRole("button", { name: "Cancel", exact: true }).click()
  await dialog("Discard changes?").getByRole("button", { name: "Discard", exact: true }).click()
  await expect(form).toBeHidden()
})

test("creating an agent persists routing, instructions, permissions, and execution limits", async () => {
  const form = await openCreate()

  await form.locator('input[placeholder="release-reviewer"]').fill(agentName)
  await form.locator('input[placeholder="When this agent should be used"]').fill("Reviews release notes.")
  await form.getByRole("button", { name: "Instructions", exact: true }).click()
  await form
    .locator('textarea[placeholder="How this agent should behave"]')
    .fill("Review release notes for missing migrations and risky changes.")
  await form.getByRole("button", { name: "General", exact: true }).click()
  await choose(form, "Role", "Subagent")
  await form.getByRole("button", { name: "AI Model", exact: true }).click()
  await choose(form, "Routing mode", "Preferred with fallback")
  await form.locator('input[placeholder="anthropic"]').fill("fixture")
  await form.locator('input[placeholder="claude-sonnet-4-5"]').fill("fixture-1")
  await form.locator('input[placeholder="openai, anthropic"]').fill("fixture, anthropic")
  await form.locator('input[placeholder="openrouter"]').fill("openrouter")
  await form.locator('input[placeholder="image, pdf"]').fill("image")
  await form.locator('input[placeholder="128000"]').fill("128000")
  await form.locator('input[placeholder="3"]').fill("1.5")
  await form.getByRole("switch", { name: "Require tool calling" }).click()
  await page.screenshot({ path: path.join(artifacts, "agents-provider-configuration.png") })

  await form.getByRole("button", { name: "Tools", exact: true }).click()
  await form.locator('input[placeholder="read, edit, grep, shell, subagent"]').fill("read, edit, shell")
  await form.getByRole("button", { name: "Skills", exact: true }).click()
  await form.locator('input[placeholder="unit-tests, app-e2e-tests"]').fill("unit-tests")
  await form.getByRole("button", { name: "Delegation", exact: true }).click()
  await form.locator('input[placeholder="1"]').fill("2")
  await form.locator('input[placeholder="testing, code-review, debugging"]').fill("testing, code-review")
  await page.screenshot({ path: path.join(artifacts, "agents-delegation.png") })

  await form.getByRole("button", { name: "Permissions", exact: true }).click()
  await form.getByRole("button", { name: "Add rule", exact: true }).click()
  const rule = form.locator('input[placeholder="read"]')
  await rule.fill("edit")
  await form.locator('input[placeholder="src/**"]').fill("docs/**")
  await page.screenshot({ path: path.join(artifacts, "agents-security.png") })

  await form.getByRole("button", { name: "Execution", exact: true }).click()
  await form.locator('input[placeholder="Default"]').fill("8")
  await page.screenshot({ path: path.join(artifacts, "agents-execution.png") })
  await form.getByRole("button", { name: "General", exact: true }).click()
  await page.screenshot({ path: path.join(artifacts, "agents-create-form.png") })

  await form.getByRole("button", { name: "Create agent", exact: true }).click()
  await expect(form).toBeHidden()

  const row = agentRow(agentName)
  await expect(row).toBeVisible()
  await expect(row).toContainText("Reviews release notes.")
  await expect(row).toContainText("Enabled")
  await expect(row).toContainText("Configuration")
  await expect(row).toContainText("Subagent")
  await expect(row).toContainText("fixture/fixture-1")
  await expect(row).toContainText("permission rules")
  await expect(row).toContainText("8 step limit")
})

test("editing keeps the same identity and the saved values reload into the form", async () => {
  const form = await openEdit(agentName)
  await page.screenshot({ path: path.join(artifacts, "agents-edit-form.png") })
  await expect(form.locator('input[placeholder="release-reviewer"]')).toHaveValue(agentName)
  await form.getByRole("button", { name: "Instructions", exact: true }).click()
  await expect(form.locator("textarea")).toHaveValue(
    "Review release notes for missing migrations and risky changes.",
  )
  await form.getByRole("button", { name: "AI Model", exact: true }).click()
  await expect(form.locator('input[placeholder="anthropic"]')).toHaveValue("fixture")
  await expect(form.locator('input[placeholder="claude-sonnet-4-5"]')).toHaveValue("fixture-1")

  await form.getByRole("button", { name: "General", exact: true }).click()
  await form.locator('input[placeholder="When this agent should be used"]').fill("Updated release review.")
  await form.getByRole("button", { name: "Save changes", exact: true }).click()
  await expect(form).toBeHidden()
  await expect(agentRow(agentName)).toContainText("Updated release review.")

  const reopened = await openEdit(agentName)
  await reopened.getByRole("button", { name: "AI Model", exact: true }).click()
  await expect(selectIn(reopened, "Routing mode")).toContainText("Preferred with fallback")
  await expect(reopened.locator('input[placeholder="anthropic"]')).toHaveValue("fixture")
  await expect(reopened.locator('input[placeholder="3"]')).toHaveValue("1.5")
  await reopened.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(reopened).toBeHidden()
})

test("a stale edit reports the conflict instead of overwriting a newer document", async () => {
  const form = await openEdit(agentName)

  // Another writer changes the document after this row was loaded. The revision the form carries is now stale.
  const file = configDocument()
  const document = JSON.parse(readFileSync(file, "utf8")) as {
    agents?: Record<string, Record<string, unknown>>
  }
  const existing = document.agents?.[agentName]
  if (!existing) throw new Error(`${agentName} is missing from ${file}`)
  document.agents![agentName] = { ...existing, description: "External concurrent edit" }
  writeFileSync(file, `${JSON.stringify(document, null, 2)}\n`)

  await form.locator('input[placeholder="When this agent should be used"]').fill("Overwrites the external edit")
  await form.getByRole("button", { name: "Save changes", exact: true }).click()
  await expect(form.getByRole("alert")).toContainText("changed on disk")
  await page.screenshot({ path: path.join(artifacts, "agents-conflict-error.png") })

  await form.getByRole("button", { name: "Cancel", exact: true }).click()
  if (await dialog("Discard changes?").isVisible()) {
    await dialog("Discard changes?").getByRole("button", { name: "Discard", exact: true }).click()
  }
  await expect(form).toBeHidden()

  // Reopening reads the newer document, so the form can recover from the conflict.
  await navItem("General").click()
  await navItem("Agents").click()
  await expect(agentRow(agentName)).toContainText("External concurrent edit")

  const recovered = await openEdit(agentName)
  await recovered.locator('input[placeholder="When this agent should be used"]').fill("Updated release review.")
  await recovered.getByRole("button", { name: "Save changes", exact: true }).click()
  await expect(recovered).toBeHidden()
  await expect(agentRow(agentName)).toContainText("Updated release review.")
})

test("duplicate, disable, enable, history, and delete work against the stored definition", async () => {
  await agentRow(agentName).getByRole("button", { name: "Duplicate", exact: true }).click()
  const duplicate = dialog(`Duplicate ${agentName}`)
  await expect(duplicate).toBeVisible()
  await duplicate.locator("input").fill(copyName)
  await page.screenshot({ path: path.join(artifacts, "agents-duplicate.png") })
  await duplicate.getByRole("button", { name: "Duplicate", exact: true }).click()
  await expect(duplicate).toBeHidden()
  await expect(agentRow(copyName)).toBeVisible()
  await expect(agentRow(copyName)).toContainText("fixture/fixture-1")

  await agentRow(copyName).getByRole("button", { name: "Disable", exact: true }).click()
  await expect(agentRow(copyName)).toContainText("Disabled")
  await expect(agentRow(copyName).getByRole("button", { name: "Enable", exact: true })).toBeVisible()
  await page.screenshot({ path: path.join(artifacts, "agents-disabled-row.png") })

  await agentRow(copyName).getByRole("button", { name: "Enable", exact: true }).click()
  await expect(agentRow(copyName)).toContainText("Enabled")

  await agentRow(copyName).getByRole("button", { name: "History", exact: true }).click()
  const history = dialog(`${copyName} history`)
  await expect(history).toBeVisible()
  await expect(history.getByText("This agent has no recorded runs yet.", { exact: true })).toBeVisible()
  await page.screenshot({ path: path.join(artifacts, "agents-history-empty.png") })
  await page.keyboard.press("Escape")
  await expect(history).toBeHidden()

  await agentRow(copyName).getByRole("button", { name: `Delete ${copyName}`, exact: true }).click()
  const confirmation = dialog(`Delete ${copyName}?`)
  await expect(confirmation).toBeVisible()
  await expect(confirmation).toContainText("Sessions that already ran under this agent keep their history.")
  await page.screenshot({ path: path.join(artifacts, "agents-delete-confirmation.png") })
  await confirmation.getByRole("button", { name: "Delete agent", exact: true }).click()
  await expect(confirmation).toBeHidden()
  await expect(agentRow(copyName)).toHaveCount(0)
  await expect(agentRow(agentName)).toBeVisible()
})

test("the agent survives an application restart", async () => {
  // The definition lives in the profile's global configuration document, not only in the registry.
  expect(readFileSync(configDocument(), "utf8")).toContain(agentName)

  await backend.close(app)
  app = undefined
  await boot()

  await openAgents()

  await expect(agentRow(agentName)).toContainText("Updated release review.", { timeout: 90_000 })
  await expect(agentRow(agentName)).toContainText("Enabled")
  await expect(agentRow(copyName)).toHaveCount(0)
})

test("no renderer reported a context-provider error", () => {
  const providerErrors = rendererErrors.filter((message) =>
    /context must be used within a context provider/i.test(message),
  )
  expect(providerErrors).toEqual([])
})
