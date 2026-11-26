import { expect, test } from "@playwright/test"
import { NO_PROVIDER } from "../utils/app"
import { mockWorkspace } from "../utils/workspace"

const directory = "C:/Projects/plugin-demo"

const management = {
  enable: true,
  disable: true,
  configure: true,
  uninstall: true,
  update: true,
}

const installed = () => ({
  id: "demo-plugin",
  source: { type: "package", target: "demo-plugin", version: "1.0.0" },
  features: { server: true },
  state: { status: "active" },
  management,
})

test("installs, configures, disables, and uninstalls a plugin", async ({ page }) => {
  const plugins: unknown[] = []
  let configured: unknown

  await mockWorkspace(page, {
    name: "Plugin demo",
    directory,
    provider: NO_PROVIDER,
    sessions: [],
    plugins,
    onPluginInstall: () => plugins.push(installed()),
    onPluginEnabled: (input) => {
      const body = input as { enabled: boolean }
      plugins.splice(0, plugins.length, {
        ...installed(),
        state: { status: body.enabled ? "active" : "disabled" },
      })
    },
    onPluginConfigure: (input) => {
      configured = (input as { options: unknown }).options
    },
    onPluginRemove: () => plugins.splice(0),
  })

  await page.goto("/settings")
  const settings = page.getByTestId("settings-screen")
  await settings.locator(".settings-nav").getByRole("tab", { name: "Plugins", exact: true }).click()

  // No plugins yet: the header action and the empty state both offer installation.
  await expect(settings.getByRole("button", { name: "Install Plugin", exact: true }).first()).toBeVisible()
  await expect(settings.getByText("No plugins installed", { exact: true })).toBeVisible()
  await expect(
    settings.getByText("Install a plugin to extend OpenBots functionality.", { exact: true }),
  ).toBeVisible()

  await settings.getByRole("button", { name: "Install Plugin", exact: true }).first().click()
  const install = page.getByRole("dialog", { name: "Install a plugin" })
  await expect(install).toBeVisible()
  await expect(install.getByText("There is no plugin marketplace.", { exact: false })).toBeVisible()

  await install.getByPlaceholder("@scope/openbots-plugin or github:owner/repo").fill("demo-plugin")
  await install.getByRole("button", { name: "Validate", exact: true }).click()
  await expect(install.getByText("Runs inside the OpenBots server process", { exact: true })).toBeVisible()
  await expect(install.getByText("This plugin runs server code", { exact: false })).toBeVisible()

  const installation = page.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/plugin/install",
  )
  await install.getByRole("checkbox").check()
  await install.getByRole("button", { name: "Install", exact: true }).click()

  const payload = (await installation).postDataJSON() as { approval?: string; approve?: boolean }
  expect(payload).toMatchObject({ source: { type: "package", package: "demo-plugin" } })
  // The install spends a server-issued approval; the client no longer asserts approval itself.
  expect(typeof payload.approval).toBe("string")
  expect(payload.approve).toBeUndefined()
  await expect(install).toBeHidden()
  const row = page.locator('[data-slot="plugin-row"]')
  await expect(row).toContainText("demo-plugin")
  await expect(row.getByText("Active", { exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "Failed", exact: true }).click()
  await expect(settings.getByText("No failed plugins", { exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "All", exact: true }).click()

  // Disable writes the target's enabled state and the refreshed inventory shows it disabled.
  await row.getByRole("button", { name: "Disable", exact: true }).click()
  await expect(row.getByText("Disabled", { exact: true })).toBeVisible()
  await row.getByRole("button", { name: "Enable", exact: true }).click()
  await expect(row.getByText("Active", { exact: true })).toBeVisible()

  await row.getByRole("button", { name: "Configure", exact: true }).click()
  const configure = page.getByRole("dialog", { name: "Configure demo-plugin" })
  await expect(configure).toBeVisible()
  await configure.getByRole("textbox").fill('{"mode":"strict","retries":2}')
  await configure.getByRole("button", { name: "Save", exact: true }).click()
  await expect(configure).toBeHidden()
  expect(configured).toEqual({ mode: "strict", retries: 2 })

  await row.getByRole("button", { name: "Details", exact: true }).click()
  const details = page.getByRole("dialog", { name: "demo-plugin" })
  await expect(details.getByText("Server", { exact: true })).toBeVisible()
  await details.getByRole("button", { name: "Uninstall", exact: true }).click()
  await details.getByRole("button", { name: "Confirm uninstall", exact: true }).click()
  await expect(details).toBeHidden()
  await expect(settings.getByText("No plugins installed", { exact: true })).toBeVisible()
})

test("distinguishes empty filters from an empty inventory", async ({ page }) => {
  await mockWorkspace(page, {
    name: "Plugin demo",
    directory,
    provider: NO_PROVIDER,
    sessions: [],
    plugins: [
      installed(),
      {
        id: "broken-plugin",
        source: { type: "package", target: "broken-plugin", version: "0.4.0" },
        features: { server: true },
        state: { status: "failed", error: "Plugin failed to activate" },
        management,
      },
    ],
  })

  await page.goto("/settings")
  const settings = page.getByTestId("settings-screen")
  await settings.locator(".settings-nav").getByRole("tab", { name: "Plugins", exact: true }).click()

  await settings.getByRole("button", { name: "Active", exact: true }).click()
  await expect(page.locator('[data-slot="plugin-row"]')).toHaveCount(1)
  await expect(page.getByText("Plugin failed to activate", { exact: true })).toHaveCount(0)

  const search = settings.getByPlaceholder("Search plugins…")
  await search.focus()
  await expect(search).toBeFocused()
  await search.fill("missing")
  await expect(settings.getByText("No plugins match your search", { exact: true })).toBeVisible()

  await settings.getByRole("button", { name: "Clear filters", exact: true }).click()
  await expect(search).toHaveValue("")
  await expect(page.locator('[data-slot="plugin-row"]')).toHaveCount(2)
})
