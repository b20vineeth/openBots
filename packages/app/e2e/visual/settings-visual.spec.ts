import { expect, test, type Page } from "@playwright/test"
import { SERVER, provider } from "../utils/app"
import { mockMissingLocation } from "../utils/mock-server"
import { mockWorkspace } from "../utils/workspace"

/**
 * Visual baselines for the project-management and settings screens, in both themes at the standard and
 * compact window sizes. Every screen reads the same fixtures, so a diff is a change to the interface and
 * not to its data: the project is fixed, the timestamps are fixed, and nothing in the fixtures is relative
 * to the run.
 *
 * `toHaveScreenshot` compares against the committed PNG for the running platform. Baselines exist for
 * Windows, the platform this package's screenshot suite was captured and reviewed on; a runner elsewhere
 * would compare against nothing, so the suite stays off there until that platform's set is reviewed too.
 */
const directory = "C:/OpenCode/VisualQa"
const projectID = "proj_visual_qa"
// Fixed, so relative labels and any time-derived text do not move between runs.
const T0 = 1700000000000

const themes = ["light", "dark"] as const
const windows = [
  { name: "standard", width: 1440, height: 900 },
  { name: "compact", width: 900, height: 800 },
] as const

const projectV2 = (extra: Record<string, unknown> = {}) => ({
  id: projectID,
  name: "Visual QA",
  roots: [directory],
  defaultRoot: directory,
  isPinned: false,
  time: { created: T0, updated: T0, active: T0 },
  ...extra,
})

const projectURL = (tab?: string) =>
  `/settings?${new URLSearchParams({
    server: SERVER,
    project: directory,
    ...(tab ? { tab } : {}),
  })}`

/**
 * Boots the shell with the fixtures a returning user would have. The colour scheme is seeded the way the
 * application itself stores it, so the theme is applied at boot by the real theme path instead of by
 * restyling the document after the fact.
 */
async function boot(
  page: Page,
  theme: (typeof themes)[number],
  input: { projectV2s?: unknown[]; plugins?: unknown[]; integrations?: unknown[] } = {},
) {
  await page.emulateMedia({ colorScheme: theme })
  await mockWorkspace(page, {
    name: "Visual QA",
    directory,
    provider: provider(),
    sessions: [],
    projectV2s: [projectV2()],
    ...input,
    seed: { tabs: [], storage: { "opencode-color-scheme": theme } },
  })
  await page.goto("/")
  await expect(page.getByRole("navigation", { name: "Projects" })).toBeVisible()
  await expect(page.locator("html")).toHaveAttribute("data-color-scheme", theme)
}

/** One screenshot per window size, after the layout has settled into the size it is measured at. */
async function capture(page: Page, screen: string, theme: (typeof themes)[number]) {
  for (const window of windows) {
    await page.setViewportSize({ width: window.width, height: window.height })
    await expect(page).toHaveScreenshot(`${screen}-${theme}-${window.name}.png`, {
      animations: "disabled",
      caret: "hide",
      scale: "css",
    })
  }
}

type Screen = {
  name: string
  // Reaches the screen from the booted shell and waits until it is the screen being measured.
  open: (page: Page, theme: (typeof themes)[number]) => Promise<void>
  input?: { projectV2s?: unknown[]; plugins?: unknown[]; integrations?: unknown[] }
  settle: (page: Page) => Promise<void>
}

const settingsScreen = (page: Page) => page.getByTestId("settings-screen")

const screens: Screen[] = [
  {
    name: "create-project",
    settle: async (page) => {
      await expect(page.getByRole("dialog", { name: "Create Project" })).toBeVisible()
      await expect(page.getByLabel("Project name")).toBeFocused()
    },
    open: async (page) => {
      // The sidebar header's create control opens a menu whose first item is the empty-project form.
      await page.getByRole("button", { name: "Create Project", exact: true }).click()
      await page.getByRole("menuitem", { name: "New Project", exact: true }).click()
    },
  },
  {
    name: "project-settings-general",
    settle: async (page) => {
      await expect(settingsScreen(page).getByRole("heading", { name: "Edit project", exact: true })).toBeVisible()
      await expect(settingsScreen(page).getByRole("tab", { name: "General", exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      )
    },
    open: async (page) => {
      await page.goto(projectURL())
    },
  },
  {
    name: "project-skills",
    input: {
      projectV2s: [
        projectV2({
          preferences: {
            skills: [
              { id: "skill_review", enabled: true },
              { id: "skill_tests", enabled: false },
            ],
          },
        }),
      ],
    },
    settle: async (page) => {
      await expect(settingsScreen(page).getByRole("heading", { name: "Skills", exact: true })).toBeVisible()
      await expect(settingsScreen(page).getByText("skill_review", { exact: true })).toBeVisible()
    },
    open: async (page) => {
      await page.goto(projectURL("skills"))
    },
  },
  {
    name: "ai-providers",
    input: {
      integrations: [
        {
          id: "opencode",
          name: "OpenCode",
          methods: [{ type: "key", label: "API key" }],
          connections: [],
        },
        { id: "anthropic", name: "Anthropic", methods: [{ type: "key" }], connections: [] },
      ],
    },
    settle: async (page) => {
      await expect(settingsScreen(page).getByRole("tab", { name: "Providers", exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      )
      await expect(settingsScreen(page).getByRole("heading", { name: "Popular providers" })).toBeVisible()
    },
    open: async (page) => {
      await page.goto("/settings")
      await settingsScreen(page).getByRole("tab", { name: "Providers", exact: true }).click()
    },
  },
  {
    name: "mcp-servers",
    settle: async (page) => {
      await expect(settingsScreen(page).getByRole("tab", { name: "MCP Servers", exact: true })).toHaveAttribute(
        "aria-selected",
        "true",
      )
      await expect(page.locator(".settings-extension-heading")).toHaveText("MCP Servers")
    },
    open: async (page) => {
      await page.goto("/settings")
      await settingsScreen(page).getByRole("tab", { name: "MCP Servers", exact: true }).click()
    },
  },
  {
    name: "plugins",
    input: {
      plugins: [
        {
          id: "demo-plugin",
          source: { type: "package", target: "demo-plugin", version: "1.0.0" },
          features: { server: true },
          state: { status: "active" },
          management: { enable: true, disable: true, configure: true, uninstall: true, update: true },
        },
      ],
    },
    settle: async (page) => {
      // The navigation item and the page's own subtab are both called Plugins, so the sidebar item is
      // the one under test here.
      await expect(
        settingsScreen(page).locator(".settings-nav").getByRole("tab", { name: "Plugins", exact: true }),
      ).toHaveAttribute("aria-selected", "true")
      await expect(page.locator('[data-slot="plugin-row"]')).toContainText("demo-plugin")
    },
    open: async (page) => {
      await page.goto("/settings")
      await settingsScreen(page).getByRole("tab", { name: "Plugins", exact: true }).click()
    },
  },
  {
    name: "plugins-empty",
    input: { plugins: [] },
    settle: async (page) => {
      await expect(page.getByText("No plugins installed", { exact: true })).toBeVisible()
      await expect(page.getByRole("button", { name: "Install Plugin", exact: true }).first()).toBeVisible()
    },
    open: async (page) => {
      await page.goto("/settings")
      await settingsScreen(page).locator(".settings-nav").getByRole("tab", { name: "Plugins", exact: true }).click()
    },
  },
  {
    name: "plugins-install",
    input: { plugins: [] },
    settle: async (page) => {
      const install = page.getByRole("dialog", { name: "Install a plugin" })
      await expect(install).toBeVisible()
      await expect(install.getByText("Runs inside the OpenBots server process", { exact: true })).toBeVisible()
    },
    open: async (page) => {
      await page.goto("/settings")
      await settingsScreen(page).locator(".settings-nav").getByRole("tab", { name: "Plugins", exact: true }).click()
      await page.getByRole("button", { name: "Install Plugin", exact: true }).first().click()
      const install = page.getByRole("dialog", { name: "Install a plugin" })
      await install.getByPlaceholder("@scope/openbots-plugin or github:owner/repo").fill("demo-plugin")
      await install.getByRole("button", { name: "Validate", exact: true }).click()
    },
  },
  {
    name: "error-recovery",
    settle: async (page) => {
      // The project survives a folder that is gone, and says so in place of dropping the screen.
      await expect(
        settingsScreen(page)
          .getByRole("status")
          .filter({ hasText: "Project folder not found" }),
      ).toContainText(directory)
      await expect(settingsScreen(page).getByRole("textbox", { name: "Project name", exact: true })).toBeVisible()
    },
    open: async (page) => {
      await mockMissingLocation(page, directory)
      await page.goto(projectURL())
    },
  },
]

test.skip(
  process.platform !== "win32",
  "Baselines are committed for Windows; capture and review the other platforms' set before enabling them.",
)

for (const screen of screens) {
  for (const theme of themes) {
    test(`visual: ${screen.name} (${theme})`, async ({ page }) => {
      await boot(page, theme, screen.input)
      await screen.open(page, theme)
      await screen.settle(page)
      await capture(page, screen.name, theme)
    })
  }
}

test("visual: settings and project screens keep their layout invariants at the compact window", async ({ page }) => {
  await page.setViewportSize({ width: windows[1].width, height: windows[1].height })
  await boot(page, "light")

  for (const view of [
    { name: "project-settings-general", url: projectURL() },
    { name: "project-skills", url: projectURL("skills") },
    { name: "ai-providers", url: "/settings?tab=providers" },
  ]) {
    await page.goto(view.url)
    const settings = settingsScreen(page)
    await expect(settings).toBeVisible()

    // A compact window scrolls its panel, never the page: a horizontally scrolling settings page would put
    // controls out of reach on the small window.
    await expect
      .poll(
        () => settings.evaluate((element) => element.scrollWidth - element.clientWidth),
        { message: `${view.name} horizontal overflow` },
      )
      .toBeLessThanOrEqual(1)

    // Exactly one navigation item carries the current page, and it is the visible panel's.
    await expect(settings.locator('[aria-selected="true"][role="tab"]')).toHaveCount(1)

    // A control with no accessible name is an icon a screen reader cannot identify.
    await expect
      .poll(
        () =>
          settings.evaluate((element) =>
            [...element.querySelectorAll("button")].filter(
              (button) =>
                !button.textContent?.trim() &&
                !button.getAttribute("aria-label") &&
                !button.getAttribute("aria-labelledby") &&
                !button.querySelector("img[alt]:not([alt='']),svg title"),
            ).length,
          ),
        { message: `${view.name} unnamed icon buttons` },
      )
      .toBe(0)
  }
})
