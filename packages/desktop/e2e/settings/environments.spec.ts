import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync, mkdirSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"

/**
 * OB-ENV in the real desktop application: the built main process, the production renderer, and the
 * backend the application starts for its own throwaway profile. Variables are created through the
 * shipped Settings UI, so the encryption path under test is the one a person actually uses.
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

let app: ElectronApplication | undefined
let page!: Page
let backend!: ReturnType<typeof createIsolatedBackend>
const rendererErrors: string[] = []

const settings = () => page.locator(".settings-screen")
const navItem = () => settings().locator(".settings-nav").getByRole("tab", { name: "Environments", exact: true })
const row = (key: string) => page.locator(".settings-environments-table tbody tr").filter({ hasText: key })
const addVariableButton = () => page.locator(".settings-environments-toolbar").getByRole("button", { name: "Add Variable", exact: true })
const toolbarSelect = (index: number) =>
  page.locator(".settings-environments-toolbar [data-slot='settings-select-trigger']").nth(index)
const fieldSelect = (dialog: Locator, label: string) =>
  dialog
    .locator(".settings-environments-field")
    .filter({ hasText: label })
    .locator("[data-slot='settings-select-trigger']")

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
    await expect(page.locator("body")).toContainText(/Projects|projects|Welcome|Settings|New Project/, {
      timeout: 30_000,
    })
    await backend.capture()
    await openSettings()
  }).toPass({ timeout: 240_000 })
}

/** Opens Settings with the shipped shortcut, retried because an early keypress is dropped. */
async function openSettings() {
  await expect(async () => {
    await page.keyboard.press("Control+,")
    await expect(settings()).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 60_000 })
}

async function openEnvironments() {
  if (!(await settings().isVisible())) await openSettings()
  await expect(navItem()).toBeEnabled()
  await navItem().click()
  await expect(navItem()).toHaveAttribute("aria-selected", "true")
  await expect(page.getByRole("heading", { name: "Environments (OB-ENV)", exact: true })).toBeVisible()
}

async function addVariable(input: {
  readonly key: string
  readonly value: string
  readonly type?: string
  readonly description?: string
  readonly environment?: string
  readonly integration?: string
}) {
  await addVariableButton().click()
  const dialog = page.getByRole("dialog", { name: "Add Variable", exact: true })
  await expect(dialog).toBeVisible()

  await dialog.getByLabel("Variable Key", { exact: true }).fill(input.key)
  if (input.environment) await dialog.getByLabel("Environment", { exact: true }).fill(input.environment)
  if (input.integration)
    await dialog
      .locator(".settings-environments-field")
      .filter({ hasText: "Integration (optional)" })
      .locator("input")
      .fill(input.integration)
  if (input.type) {
    await fieldSelect(dialog, "Variable Type").click()
    await dialog.getByRole("listbox").getByRole("option", { name: input.type, exact: true }).click()
  }
  await dialog
    .locator(".settings-environments-field")
    .filter({ hasText: "Variable Value" })
    .locator("input, textarea")
    .first()
    .fill(input.value)
  if (input.description) await dialog.getByLabel("Description", { exact: true }).fill(input.description)

  await dialog.getByRole("button", { name: "Save Variable", exact: true }).click()
  await expect(dialog).toBeHidden()
  // Creating a variable opens its details screen; return to the list for the next action.
  await page.getByRole("button", { name: "Back to environments", exact: true }).click()
  const display =
    input.environment && input.integration
      ? `${input.environment}.${input.integration}.${input.key}`
      : input.key
  await expect(row(display)).toBeVisible()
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

test("Environments opens from Settings with the approved simplified layout and empty state", async () => {
  await openEnvironments()

  await expect(page.getByText("Securely manage environment variables and credentials for Skills, Plugins, MCP, UTCP, and Agents.", { exact: true })).toBeVisible()
  await expect(page.getByText("No environment variables yet", { exact: true })).toBeVisible()
  await expect(page.getByPlaceholder("Search variables...")).toBeVisible()
  await expect(page.getByRole("button", { name: "All Types", exact: true })).toBeVisible()
  await expect(page.getByRole("button", { name: "All Variables", exact: true })).toBeVisible()
  await expect(addVariableButton()).toBeVisible()
  await expect(page.getByText("0 variables", { exact: true })).toBeVisible()
  await expect(page.getByText("10 / page", { exact: true })).toBeVisible()

  await page.screenshot({ path: path.join(artifacts, "environments-empty.png") })
})

test("Add Variable stores ordinary and secret variables, masks the secret, and reveals it on demand", async () => {
  await addVariable({
    key: "JIRA_URL",
    value: "https://jira.example.com",
    description: "Jira server URL",
  })
  await addVariable({
    key: "DATABASE_PASSWORD",
    value: "s3cret-db-password",
    type: "Password",
    description: "Database password",
  })

  await expect(page.getByText("2 variables", { exact: true })).toBeVisible()
  await expect(row("JIRA_URL")).toContainText("https://jira.example.com")
  await expect(row("DATABASE_PASSWORD")).toContainText("••••••••••••••••")
  await expect(page.getByText("s3cret-db-password", { exact: true })).toHaveCount(0)

  await page.screenshot({ path: path.join(artifacts, "environments-table-masked.png") })

  // The add dialog is captured before saving, with a secret type selected but not stored.
  await addVariableButton().click()
  await expect(page.getByRole("dialog", { name: "Add Variable", exact: true })).toBeVisible()
  await page.screenshot({ path: path.join(artifacts, "environments-add-dialog.png") })
  await page.getByRole("dialog", { name: "Add Variable", exact: true }).getByRole("button", { name: "Cancel" }).click()

  await page.getByRole("button", { name: "Reveal DATABASE_PASSWORD", exact: true }).click()
  const reveal = page.getByRole("dialog", { name: "Reveal DATABASE_PASSWORD?", exact: true })
  await expect(reveal).toBeVisible()
  await page.screenshot({ path: path.join(artifacts, "environments-reveal-confirmation.png") })
  await reveal.getByRole("button", { name: "Reveal Secret", exact: true }).click()
  await expect(page.getByText("s3cret-db-password", { exact: true })).toBeVisible()

  // The reveal is temporary: hiding it restores the mask.
  await page.getByRole("button", { name: "Hide DATABASE_PASSWORD", exact: true }).click()
  await expect(page.getByText("s3cret-db-password", { exact: true })).toHaveCount(0)
  await expect(row("DATABASE_PASSWORD")).toContainText("••••••••••••••••")
})

test("editing metadata preserves the stored secret while a replacement is explicit", async () => {
  await page.getByRole("button", { name: "Edit DATABASE_PASSWORD", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Edit Variable", exact: true })
  await expect(dialog).toBeVisible()
  await expect(dialog.getByText("A secret value is configured.", { exact: true })).toBeVisible()
  await expect(
    dialog.locator(".settings-environments-field").filter({ hasText: "Variable Value" }).locator("input, textarea"),
  ).toHaveCount(0)

  await dialog.getByLabel("Description", { exact: true }).fill("Rotated database password")
  await dialog.getByRole("button", { name: "Save Variable", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(row("DATABASE_PASSWORD")).toContainText("Rotated database password")

  await page.getByRole("button", { name: "Reveal DATABASE_PASSWORD", exact: true }).click()
  const reveal = page.getByRole("dialog", { name: "Reveal DATABASE_PASSWORD?", exact: true })
  await reveal.getByRole("button", { name: "Reveal Secret", exact: true }).click()
  await expect(page.getByText("s3cret-db-password", { exact: true })).toBeVisible()
  await page.getByRole("button", { name: "Hide DATABASE_PASSWORD", exact: true }).click()
})

test("search and type filters narrow the table and keep the count in step", async () => {
  await page.getByPlaceholder("Search variables...").fill("DATABASE")
  await expect(row("DATABASE_PASSWORD")).toBeVisible()
  await expect(row("JIRA_URL")).toHaveCount(0)
  await expect(page.getByText("1 variable", { exact: true })).toBeVisible()

  await page.getByPlaceholder("Search variables...").fill("")
  await expect(row("JIRA_URL")).toBeVisible()

  await toolbarSelect(0).click()
  await page.getByRole("listbox").getByRole("option", { name: "Password", exact: true }).click()
  await expect(row("DATABASE_PASSWORD")).toBeVisible()
  await expect(row("JIRA_URL")).toHaveCount(0)

  await toolbarSelect(0).click()
  await page.getByRole("listbox").getByRole("option", { name: "All Types", exact: true }).click()
  await expect(row("JIRA_URL")).toBeVisible()
})

test("Delete asks for confirmation, names the variable, and removes the row", async () => {
  await page.getByRole("button", { name: "Delete JIRA_URL", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Delete JIRA_URL?", exact: true })
  await expect(dialog).toBeVisible()
  await page.screenshot({ path: path.join(artifacts, "environments-delete-confirmation.png") })
  await dialog.getByRole("button", { name: "Delete Variable", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(row("JIRA_URL")).toHaveCount(0)
  await expect(page.getByText("1 variable", { exact: true })).toBeVisible()
})

test("Alpha and Beta configurations stay separate, filter by environment, and persist defaults", async () => {
  await openEnvironments()
  await addVariable({
    key: "url",
    value: "https://alpha-kibana.example.com",
    environment: "alpha",
    integration: "kibana",
    description: "Alpha Kibana endpoint",
  })
  await addVariable({
    key: "password",
    value: "alpha-kibana-secret",
    type: "Secret",
    environment: "alpha",
    integration: "kibana",
  })
  await addVariable({
    key: "url",
    value: "https://beta-kibana.example.com",
    environment: "beta",
    integration: "kibana",
    description: "Beta Kibana endpoint",
  })

  await expect(page.getByText("4 variables", { exact: true })).toBeVisible()
  await expect(row("alpha.kibana.url")).toContainText("https://alpha-kibana.example.com")
  await expect(row("beta.kibana.url")).toContainText("https://beta-kibana.example.com")
  await expect(row("alpha.kibana.password")).toContainText("••••••••••••••••")
  await page.screenshot({ path: path.join(artifacts, "environments-environment-configs.png") })

  // The compact environment filter narrows the table without adding a second navigation surface.
  await toolbarSelect(2).click()
  await page.getByRole("listbox").getByRole("option", { name: "alpha", exact: true }).click()
  await expect(row("alpha.kibana.url")).toBeVisible()
  await expect(row("beta.kibana.url")).toHaveCount(0)
  await expect(page.getByText("2 variables", { exact: true })).toBeVisible()
  await toolbarSelect(2).click()
  await page.getByRole("listbox").getByRole("option", { name: "All Environments", exact: true }).click()
  await expect(row("beta.kibana.url")).toBeVisible()

  await page.getByRole("button", { name: "Defaults", exact: true }).click()
  const dialog = page.getByRole("dialog", { name: "Environment defaults", exact: true })
  await expect(dialog).toBeVisible()
  await fieldSelect(dialog, "Default environment").click()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  const kibanaDefault = dialog.locator(".settings-environments-default-row").filter({ hasText: "kibana" })
  await kibanaDefault.locator("[data-slot='settings-select-trigger']").click()
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("ArrowDown")
  await page.keyboard.press("Enter")
  await page.screenshot({ path: path.join(artifacts, "environments-defaults.png") })
  await dialog.getByRole("button", { name: "Save Defaults", exact: true }).click()
  await expect(dialog).toBeHidden()
  await expect(page.getByText("Environment defaults saved.", { exact: true })).toBeVisible()

  await page.getByRole("button", { name: "Defaults", exact: true }).click()
  const reopened = page.getByRole("dialog", { name: "Environment defaults", exact: true })
  await expect(reopened).toBeVisible()
  await expect(fieldSelect(reopened, "Default environment")).toContainText("alpha")
  await expect(
    reopened.locator(".settings-environments-default-row").filter({ hasText: "kibana" }),
  ).toContainText("beta")
  await expect(reopened.getByRole("button", { name: "Save Defaults", exact: true })).toBeVisible()
  await reopened.getByRole("button", { name: "Cancel", exact: true }).click()
})

test("the page renders in light and dark schemes without horizontal overflow", async () => {
  for (const scheme of ["dark", "light"] as const) {
    await page.evaluate((value) => {
      document.documentElement.dataset.colorScheme = value
      document.documentElement.style.colorScheme = value
    }, scheme)
    await page.waitForTimeout(150)
    await expect
      .poll(() => settings().evaluate((element) => element.scrollWidth - element.clientWidth))
      .toBeLessThanOrEqual(1)
    await page.screenshot({ path: path.join(artifacts, `environments-${scheme}.png`) })
  }

  await page.evaluate(() => {
    document.documentElement.dataset.colorScheme = "dark"
    document.documentElement.style.colorScheme = "dark"
  })
})

test("variables survive an application restart", async () => {
  // A relaunch starts the profile's backend a second time, beyond the suite's default budget.
  test.setTimeout(300_000)

  if (app) await backend.close(app)
  app = undefined
  await boot()
  await openEnvironments()

  await expect(row("DATABASE_PASSWORD")).toBeVisible({ timeout: 90_000 })
  await expect(row("alpha.kibana.url")).toBeVisible()
  await expect(row("beta.kibana.url")).toBeVisible()
  await expect(page.getByText("4 variables", { exact: true })).toBeVisible()
  await expect(page.getByText("s3cret-db-password", { exact: true })).toHaveCount(0)
})

test("no renderer reported a context-provider error", () => {
  const providerErrors = rendererErrors.filter((message) => /context must be used within a context provider/i.test(message))
  expect(providerErrors).toEqual([])
})
