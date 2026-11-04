import { expect, test, type Page } from "@playwright/test"
import type { OpenCodeEvent, WorktreeDirectory } from "@openbots/client/promise"
import { NO_PROVIDER, REMOTE_SERVER, SERVER, holdRoute, project, session, sessionHref } from "../utils/app"
import { mockMissingLocation, mockOpenCodeServer } from "../utils/mock-server"
import { mockRemoteServer, mockWorkspace, openSettings, type WorkspaceInput } from "../utils/workspace"

const directory = "C:/Projects/settings-demo"

const projectID = "proj_settings_demo"

const sandboxes = Array.from({ length: 12 }, (_, index) => `${directory}/workspace-${index + 1}`)

const override =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16'%3E%3Crect width='16' height='16' fill='red'/%3E%3C/svg%3E"

const contributors = "https://api.github.com/repos/anomalyco/opencode/contributors?anon=1&per_page=1"

test.use({ serviceWorkers: "block" })

// One project with 12 worktrees, each with one session, and a configured zsh shell.
function open(page: Page, input: Partial<WorkspaceInput> = {}) {
  return openSettings(page, {
    name: "Settings demo",
    directory,
    project: { icon: { color: "orange", override }, commands: { start: "echo setup" }, sandboxes },
    provider: NO_PROVIDER,
    configEntries: [
      { type: "document", path: "/home/test/.config/opencode/opencode.jsonc", info: { shell: "/bin/zsh" } },
      { type: "directory", path: "/home/test/.config/opencode" },
    ],
    shells: [
      { path: "/bin/zsh", name: "zsh", acceptable: true },
      { path: "/bin/bash", name: "bash", acceptable: true },
    ],
    sessions: sandboxes.map((item, index) => ({
      id: `ses_settings_${index + 1}`,
      title: `Workspace ${index + 1} session`,
      directory: item,
    })),
    ...input,
    seed: { tabs: [], ...input.seed },
  })
}

// Global Settings no longer lists projects, so the project screen answers its own route.
async function openProject(page: Page, name = "Settings demo") {
  const settings = page.getByTestId("settings-screen")
  await page.goto(`/settings?${new URLSearchParams({ server: SERVER, project: directory })}`)
  await expect(settings.getByRole("button", { name: "Back to chat", exact: true })).toBeVisible()
  await expect(settings.getByRole("textbox", { name: "Project name", exact: true })).toHaveValue(name)
}

const patched = (page: Page) =>
  page.waitForRequest(
    (request) => request.method() === "PATCH" && new URL(request.url()).pathname === `/api/project/${projectID}`,
  )

test("settings has its own route and returns through app history", async ({ page }) => {
  const { settings } = await open(page)
  await expect(page).toHaveURL("/settings")
  await settings.getByRole("button", { name: "Back to app", exact: true }).click()
  await expect(page).toHaveURL("/")
  await expect(settings).toBeHidden()
  await page.keyboard.press("Control+]")
  await expect(page).toHaveURL("/settings")
  await expect(settings).toBeVisible()
  await settings.getByRole("button", { name: "Back to app", exact: true }).click()
  await expect(page).toHaveURL("/")
  await expect(settings).toBeHidden()
})

test("Ctrl+, opens settings from a conversation", async ({ page }) => {
  const { sessions } = await mockWorkspace(page, {
    name: "Settings demo",
    directory,
    provider: NO_PROVIDER,
    sessions: [{ id: "ses_settings_shortcut", title: "Shortcut conversation" }],
    seed: { tabs: [] },
  })
  await page.goto(sessionHref(sessions[0]!.id))
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable({ timeout: 30_000 })
  await page.keyboard.press("Control+,")
  await expect(page.getByTestId("settings-screen")).toBeVisible()
  await expect(page).toHaveURL("/settings")
})

test("a settings page survives refresh", async ({ page }) => {
  const { settings } = await open(page)
  const appearance = settings.getByRole("tab", { name: "Appearance", exact: true })
  await appearance.click()
  await expect(page).toHaveURL("/settings?tab=appearance")
  await page.reload()
  await expect(appearance).toHaveAttribute("aria-selected", "true")
  await expect(page).toHaveURL("/settings?tab=appearance")
})

test("another server's settings page survives refresh", async ({ page }) => {
  await mockRemoteServer(page, { directory: "/remote/settings-demo" })
  const { settings } = await open(page)

  const url = (value: URL) => value.pathname === "/settings"

  await page.goto(`/settings?server=${encodeURIComponent(REMOTE_SERVER)}&tab=providers`)
  // Several servers open scoped pages through the server group rather than a root tab, so the URL and the
  // available Providers page are what persist across refresh.
  await expect(settings.getByRole("tab", { name: "Providers", exact: true })).toBeVisible()
  await expect(page).toHaveURL(url)
  await page.reload()
  await expect(settings.getByRole("tab", { name: "Providers", exact: true })).toBeVisible()
  await expect(page).toHaveURL(url)
})

test("single-server settings expose scoped pages without a server picker", async ({ page }) => {
  const { settings } = await open(page)
  await expect(settings.getByRole("tab", { name: "Worktrees", exact: true })).toBeVisible()
  await expect(settings.getByRole("tab", { name: "Servers", exact: true })).toHaveCount(0)

  await expect(settings.getByRole("tab", { name: "Projects", exact: true })).toHaveCount(0)

  // With one server its pages are scoped directly instead of behind a server picker.
  for (const name of ["Providers", "Plugins"]) {
    const tab = settings.getByRole("tab", { name, exact: true }).first()
    await tab.click()
    await expect(tab).toHaveAttribute("aria-selected", "true")
    await expect(settings.locator('[data-action="settings-server-select"]')).toHaveCount(0)
  }
})

test("project settings open as a nested view that keeps its route", async ({ page }) => {
  const { settings } = await open(page)
  // Projects is not global Settings navigation any more; project settings open from the chat sidebar.
  await expect(settings.getByRole("tab", { name: "Projects", exact: true })).toHaveCount(0)
  await expect(settings.getByRole("tab", { name: "Worktrees", exact: true })).toBeVisible()
  await openProject(page)
  await expect(settings.getByRole("tab", { name: "General", exact: true })).toBeVisible()
  await expect(settings.getByRole("tab", { name: "Skills", exact: true })).toBeVisible()
  await expect(settings.getByRole("tab", { name: "Scripts", exact: true })).toHaveCount(0)
  const menu = page.getByRole("menu")
  await settings.locator(".settings-tab-header").getByRole("button", { name: "More options", exact: true }).click()
  await expect(menu.getByRole("menuitem")).toHaveText(["Clear notifications", "Close"])
  // Escape must reach the menu, not the settings screen behind it.
  await expect.poll(() => menu.evaluate((element) => element.contains(document.activeElement))).toBe(true)
  await page.keyboard.press("Escape")
  await expect(menu).toBeHidden()
  await expect(settings.getByRole("button", { name: "Back to chat", exact: true })).toBeVisible()

  // The project sidebar no longer offers Worktrees, and a saved route for it opens General instead of
  // dropping the project screen.
  await expect(settings.getByRole("tab", { name: "Worktrees", exact: true })).toHaveCount(0)
  for (const name of ["General", "Permissions", "Activity", "Skills"])
    await expect(settings.getByRole("tab", { name, exact: true })).toBeVisible()

  await page.goto(`/settings?${new URLSearchParams({ server: SERVER, project: directory, tab: "workspaces" })}`)
  await expect(settings.getByRole("textbox", { name: "Project name", exact: true })).toBeVisible()
  await expect(settings.getByRole("tab", { name: "Worktrees", exact: true })).toHaveCount(0)
  await page.keyboard.press("Escape")
  await expect(settings).toBeHidden()
  await expect(page).toHaveURL("/")
})

test("project permissions show the stored policy and save the revision they read", async ({ page }) => {
  const saves: { projectID: string; body: unknown }[] = []
  const { settings } = await open(page, {
    approval: { mode: "custom", categories: { file_delete: "deny", destructive_git: "ask" }, revision: 7 },
    onApprovalUpdate: (input) => saves.push(input),
  })
  await openProject(page)
  await settings.getByRole("tab", { name: "Permissions", exact: true }).click()

  // The pane shows the stored policy, not a frontend default: custom mode with its category answers.
  await expect(settings.getByRole("radio", { name: /Custom Permissions/ })).toBeChecked()
  await expect(settings.getByRole("radio", { name: /Ask Before Critical Actions/ })).not.toBeChecked()
  const fileDelete = settings.locator('[data-action="settings-project-permission-file_delete"]')
  await expect(fileDelete.getByRole("radio", { name: "Deny", exact: true })).toBeChecked()
  await expect(fileDelete.getByRole("radio", { name: "Ask", exact: true })).not.toBeChecked()
  const git = settings.locator('[data-action="settings-project-permission-destructive_git"]')
  await expect(git.getByRole("radio", { name: "Ask", exact: true })).toBeChecked()

  // Turning Allow on is a security decision, so the save waits for the warning to be confirmed. The
  // input itself is visually hidden, so the label is what a person clicks.
  await settings.getByText("Allow Critical Actions", { exact: true }).click()
  const saved = page.waitForRequest(
    (request) =>
      request.method() === "PUT" && new URL(request.url()).pathname === `/api/project/${projectID}/approval`,
  )
  await settings.getByRole("button", { name: "Save Changes", exact: true }).click()
  await expect(page.getByRole("heading", { name: "Allow critical actions?", exact: true })).toBeVisible()
  expect(saves).toEqual([])
  await page.getByRole("button", { name: "Allow critical actions", exact: true }).click()

  // The save carries the revision the page read, so it cannot overwrite a policy it never saw.
  expect((await saved).postDataJSON()).toMatchObject({ mode: "allow", expectedRevision: 7 })
  await expect(page.getByText("Project permission settings saved", { exact: true })).toBeVisible()
  await expect(settings.getByRole("radio", { name: /Allow Critical Actions/ })).toBeChecked()
  expect(saves).toHaveLength(1)
})

test("project skills show their assignments and stay on the selected project", async ({ page }) => {
  const now = Date.now()
  const { settings } = await open(page, {
    projectV2s: [
      {
        id: projectID,
        name: "Settings demo",
        roots: [directory],
        defaultRoot: directory,
        isPinned: false,
        time: { created: now, updated: now, active: now },
        preferences: {
          skills: [
            { id: "skill_review", enabled: true },
            { id: "skill_tests", enabled: false },
          ],
        },
      },
    ],
  })
  await openProject(page)
  await settings.getByRole("tab", { name: "Skills", exact: true }).click()

  await expect(settings.getByRole("heading", { name: "Skills", exact: true })).toBeVisible()
  // Assignments show the stored skill ID even when the folder no longer installs that skill.
  await expect(settings.getByText("skill_review", { exact: true })).toBeVisible()
  await expect(settings.getByText("skill_tests", { exact: true })).toBeVisible()
  await expect(settings.getByText("Enabled", { exact: true })).toBeVisible()
  await expect(settings.getByText("Disabled", { exact: true })).toBeVisible()
  await expect(settings.getByRole("button", { name: "Remove skill", exact: true })).toHaveCount(2)
  await settings.getByRole("button", { name: "Back to chat", exact: true }).click()
  await expect(page).toHaveURL("/")
})

test("project instructions load from and save to the project record", async ({ page }) => {
  const { settings } = await open(page, {
    projectV2s: [
      {
        id: "prj_settings_demo",
        name: "Settings demo",
        instructions: "Keep the existing module layout.",
        roots: [directory],
        defaultRoot: directory,
        isPinned: false,
        time: { created: 1735689600000, updated: 1735689600000, active: 1735689600000 },
      },
    ],
  })
  await openProject(page)

  const instructions = settings.getByRole("textbox", { name: "Project instructions", exact: true })
  await expect(instructions).toHaveValue("Keep the existing module layout.")

  const saved = page.waitForRequest(
    (request) =>
      request.method() === "PATCH" && new URL(request.url()).pathname === "/api/project-v2/prj_settings_demo",
  )
  await instructions.fill("Run focused tests before committing.")
  await instructions.blur()
  expect((await saved).postDataJSON()).toEqual({ instructions: "Run focused tests before committing." })
})

test("project activity lists this project's decisions apart from their execution", async ({ page }) => {
  const row = (id: string, overrides: Record<string, unknown>) => ({
    id,
    projectID,
    sessionID: "ses_settings_1",
    action: "shell",
    mode: "custom",
    policyRevision: 3,
    execution: "not_started",
    time: { created: 1735689600000, updated: 1735689600000 },
    ...overrides,
  })
  const { settings } = await open(page, {
    audit: [
      row("pau_denied", { category: "file_delete", decision: "denied", reason: "policy_denied" }),
      row("pau_ran", {
        category: "destructive_git",
        decision: "allowed",
        reason: "policy_allowed",
        execution: "completed",
      }),
    ],
  })
  await openProject(page)
  await settings.getByRole("tab", { name: "Activity", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Permission activity", exact: true })).toBeVisible()

  const rows = settings.locator('[data-component="project-activity"] [data-decision]')
  await expect(rows).toHaveCount(2)
  // A denied operation never ran; an allowed one is shown with the outcome that followed it.
  await expect(rows.first()).toHaveAttribute("data-decision", "denied")
  await expect(rows.first()).toContainText("File deletion")
  await expect(rows.first()).toContainText("Denied by this project's policy")
  await expect(rows.first()).toContainText("Did not run")
  await expect(rows.last()).toHaveAttribute("data-execution", "completed")
  await expect(rows.last()).toContainText("Allowed by this project's policy")
  await expect(rows.last()).toContainText("Execution completed")
})

// The desktop app reopens its last settings URL on launch, so a crash on this page would repeat on every restart.
test("a project whose folder is gone opens its settings with a notice", async ({ page }) => {
  await mockWorkspace(page, {
    name: "Settings demo",
    directory,
    provider: NO_PROVIDER,
    sessions: [],
    seed: { tabs: [] },
  })
  await mockMissingLocation(page, directory)

  await page.goto(
    `/settings?server=${encodeURIComponent(SERVER)}&project=${encodeURIComponent(directory)}&tab=skills`,
  )
  const settings = page.getByTestId("settings-screen")
  // The project still opens on its deep link instead of dropping the screen.
  await expect(settings.getByRole("heading", { name: "Skills", exact: true })).toBeVisible()
  await expect(settings.getByText("No skills assigned", { exact: true })).toBeVisible()

  // The missing-folder notice belongs to the General project page.
  await settings.getByRole("tab", { name: "General", exact: true }).click()
  await expect(settings.getByRole("textbox", { name: "Project name", exact: true })).toBeVisible()
  await expect(settings.getByRole("status").filter({ hasText: "Project folder not found" })).toContainText(directory)
})

for (const field of [
  {
    name: "color",
    label: "",
    initial: "orange",
    next: "blue",
    patches: [{ icon: { color: "blue", override: "" } }, { icon: { color: "orange", override: "" } }],
  },
  {
    name: "name",
    label: "Project name",
    initial: "Settings demo",
    next: "Renamed project",
    patches: [{ name: "Renamed project" }, { name: "Settings demo" }],
  },
]) {
  test(`project autosave keeps the final ${field.name} when reverting during a save`, async ({ page }) => {
    const { settings } = await open(page, {
      project: { icon: { color: "orange" }, commands: { start: "echo setup" }, sandboxes },
    })

    await openProject(page)
    const hold = await holdRoute(page, (url) => url.pathname === `/api/project/${projectID}`, { method: "PATCH" })

    const edit = async (value: string) => {
      if (field.name === "color") {
        await settings.getByRole("button", { name: `Select ${value} color`, exact: true }).click()

        return
      }

      const input = settings.getByRole("textbox", { name: field.label, exact: true })
      await input.fill(value)
      await input.blur()
    }

    await edit(field.next)
    await hold.arrived
    await edit(field.initial)
    expect(hold.requests.map((request) => request.postDataJSON())).toEqual([field.patches[0]])
    hold.release()
    await expect.poll(() => hold.requests.map((request) => request.postDataJSON())).toEqual(field.patches)
    await expect(settings.locator('[aria-busy="true"]')).toHaveCount(0)

    await settings.getByRole("tab", { name: "Permissions", exact: true }).click()
    await settings.getByRole("tab", { name: "General", exact: true }).click()

    if (field.name === "color") {
      await expect(settings.getByRole("button", { name: "Select orange color", exact: true })).toHaveAttribute(
        "aria-pressed",
        "true",
      )

      return
    }

    await expect(settings.getByRole("textbox", { name: field.label, exact: true })).toHaveValue(field.initial)
  })
}

test("clearing project fields sends explicit removal values", async ({ page }) => {
  const { settings } = await open(page)
  await openProject(page)
  const icon = settings.getByRole("button", { name: "Project icon", exact: true })
  await expect(icon.locator("img")).toHaveCount(1)
  const color = settings.getByRole("button", { name: "Select orange color", exact: true })

  for (const step of [
    { act: () => icon.click(), patch: { icon: { color: "orange", override: "" } } },
    {
      act: async () => {
        await expect(color).toHaveAttribute("aria-pressed", "true")
        await color.click()
      },
      patch: { icon: { color: "", override: "" } },
    },
  ]) {
    const saved = patched(page)
    await step.act()
    expect((await saved).postDataJSON()).toEqual(step.patch)
    await expect(settings.locator('[aria-busy="true"]')).toHaveCount(0)
  }
})

test("the new session shortcut persists and a conversation opens from the project sidebar", async ({ page }) => {
  const { settings } = await open(page)
  await settings.getByRole("tab", { name: "Shortcuts", exact: true }).click()
  const binding = settings.locator('[data-keybind-id="tab.new"]')
  await binding.click()
  await expect(binding).toHaveText("Press keys")
  // Ctrl+T is reserved by Chromium, so record a binding the browser forwards to the app.
  await page.keyboard.press("Control+Shift+Y")
  await expect(binding).toHaveAccessibleName("Ctrl Shift Y")
  await expect(page).toHaveURL("/settings?tab=shortcuts")
  await expect(page.locator("[data-titlebar-tab]")).toHaveCount(0)

  await settings.getByRole("button", { name: "Back to app", exact: true }).click()
  await expect(settings).toBeHidden()
  await page.reload()
  await expect(page.getByRole("navigation", { name: "Projects" })).toBeVisible()

  // The binding survives a client restart.
  await page.getByRole("button", { name: "Settings", exact: true }).click()
  const reopened = page.getByTestId("settings-screen")
  await expect(reopened).toBeVisible()
  await reopened.getByRole("tab", { name: "Shortcuts", exact: true }).click()
  await expect(reopened.locator('[data-keybind-id="tab.new"]')).toHaveAccessibleName("Ctrl Shift Y")
  await reopened.getByRole("button", { name: "Back to app", exact: true }).click()
  await expect(reopened).toBeHidden()

  // The project-first overview starts conversations from its sidebar action.
  await page.getByRole("button", { name: "New conversation in Settings demo", exact: true }).first().click()
  await expect(page.locator('[data-component="composer-editor"]')).toBeEditable()
  await expect(page.locator('[data-titlebar-tab][data-active="true"]')).toHaveCount(1)
})

test.describe("pages open before slow data", () => {
  test("worktrees", async ({ page }) => {
    const { settings } = await open(page)
    const inventory = await holdRoute(page, (url) => url.pathname === "/api/worktree", { method: "GET" })

    const sessions = await holdRoute(
      page,
      (url) => url.pathname === "/api/session" && url.searchParams.has("directory"),
    )

    await settings.getByRole("tab", { name: "Worktrees", exact: true }).click()
    await inventory.arrived
    await expect(settings.getByRole("heading", { name: "Worktrees", exact: true })).toBeVisible()
    await expect(settings.getByRole("button", { name: "Back to app" })).toBeVisible()
    await expect(settings.getByText("No worktrees", { exact: true })).toHaveCount(0)

    inventory.release()
    await expect(settings.getByText(sandboxes[0]!, { exact: true })).toBeVisible()
    await expect(settings.getByText("12 worktrees", { exact: true })).toBeVisible()
    await expect(settings.getByRole("button", { name: "Back to app" })).toBeVisible()
    sessions.release()
  })

  test("plugins", async ({ page }) => {
    const { settings } = await open(page, { plugins: [{ name: "demo-plugin" }] })
    const tab = settings.getByRole("tab", { name: "Plugins", exact: true }).first()
    await tab.click()
    await expect(tab).toHaveAttribute("aria-selected", "true")
    await expect(settings.getByRole("button", { name: "Back to app" })).toBeVisible()
  })

})

  // About left the sidebar when settings became project-first; its contributor panel no longer has a
  // reachable page, so the MIT/contributor fallback coverage is obsolete.

test("providers: retired OpenCode-hosted sign-ins stay out of Settings and the picker", async ({ page }) => {
  const { settings } = await open(page, {
    provider: {
      all: [
        {
          id: "opencode",
          name: "OpenCode Zen",
          models: { "claude-sonnet-4-6": { id: "claude-sonnet-4-6", name: "Claude Sonnet 4.6", cost: { input: 3, output: 0 } } },
        },
      ],
      connected: ["opencode"],
      default: {},
    },
    integrations: [
      {
        id: "opencode",
        name: "OpenCode Console",
        methods: [
          { id: "device", type: "oauth", label: "OpenCode Console account" },
          { type: "key", label: "API key (service account)" },
        ],
        connections: [],
      },
      { id: "opencode-go", name: "OpenCode Go", methods: [{ type: "key" }], connections: [] },
      { id: "anthropic", name: "Anthropic", methods: [{ type: "key" }], connections: [] },
    ],
  })

  await settings.getByRole("tab", { name: "Providers", exact: true }).click()
  await expect(settings.getByRole("heading", { name: "Popular providers" })).toBeVisible()
  await expect(settings.getByText("No connected providers")).toBeVisible()
  // Anthropic only exists in the integration fixture, so its row proves the integration list has loaded.
  await expect(settings.getByText("Anthropic", { exact: true })).toBeVisible()
  await expect(settings.getByText("OpenCode Console", { exact: true })).toHaveCount(0)
  await expect(settings.getByText("OpenCode Go", { exact: true })).toHaveCount(0)

  await settings.getByRole("button", { name: "Show more providers", exact: true }).click()
  const picker = page.getByRole("dialog")
  await expect(picker.locator('[data-provider-id="anthropic"]')).toBeVisible()
  await expect(picker.locator('[data-provider-id="opencode"]')).toHaveCount(0)
  await expect(picker.locator('[data-provider-id="opencode-go"]')).toHaveCount(0)
})

test("providers: the connect dialog lists connected providers and manages their accounts", async ({ page }) => {
  const accounts = [
    { type: "credential", id: "cred_work", label: "Work", method: "key" },
    { type: "credential", id: "cred_personal", label: "Personal", method: "key" },
  ]

  const state = { active: "cred_work" }
  const activated: string[] = []

  const { settings } = await open(page, {
    integrations: () => [
      {
        id: "openai",
        name: "OpenAI",
        methods: [{ type: "key", label: "API key" }],
        connections: accounts.toSorted((a, b) => Number(b.id === state.active) - Number(a.id === state.active)),
      },
      { id: "anthropic", name: "Anthropic", methods: [{ type: "key", label: "API key" }], connections: [] },
    ],
    onCredentialActivate: (credentialID) => {
      activated.push(credentialID)
      state.active = credentialID
    },
    onCredentialUpdate: (credentialID, body) => {
      const account = accounts.find((item) => item.id === credentialID)

      if (account && body.label) account.label = body.label
    },
  })

  await settings.getByRole("tab", { name: "Providers", exact: true }).click()
  await settings.getByRole("button", { name: "Show more providers", exact: true }).click()
  const dialog = page.getByRole("dialog")
  const openai = dialog.locator('[data-provider-id="openai"]')
  const count = openai.locator('[data-component="tag"]')
  await expect(count).toHaveText("2")
  await expect(count).toHaveAttribute("aria-label", "2 accounts")
  await expect(dialog.locator('[data-provider-id="anthropic"]').locator('[data-component="tag"]')).toHaveCount(0)
  await openai.click()

  await expect(page.getByRole("dialog", { name: "OpenAI", exact: true })).toBeVisible()
  const list = dialog.getByRole("radiogroup", { name: "Connected accounts", exact: true })
  await expect(list.getByRole("radio", { name: "Work", exact: true })).toHaveAttribute("aria-checked", "true")
  // Rows keep their order when the active account changes.
  await expect(list.getByRole("radio")).toHaveText(["Personal", "Work"])
  await list.getByRole("radio", { name: "Personal", exact: true }).click()
  await expect(list.getByRole("radio", { name: "Personal", exact: true })).toHaveAttribute("aria-checked", "true")
  await expect(list.getByRole("radio")).toHaveText(["Personal", "Work"])
  expect(activated).toEqual(["cred_personal"])

  await list.getByRole("button", { name: "Personal options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click()
  const name = list.getByRole("textbox", { name: "Account name", exact: true })
  await expect(name).toBeFocused()
  await expect(name).toHaveValue("Personal")
  await name.fill("Home")
  await name.press("Enter")
  await expect(list.getByRole("radio")).toHaveText(["Home", "Work"])
  await expect(list.getByRole("radio", { name: "Home", exact: true })).toHaveAttribute("aria-checked", "true")

  await list.getByRole("button", { name: "Home options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click()
  await name.fill("Ignored")
  await name.press("Escape")
  await expect(list.getByRole("radio")).toHaveText(["Home", "Work"])
  await expect(page.getByRole("dialog", { name: "OpenAI", exact: true })).toBeVisible()

  await list.getByRole("button", { name: "Work options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Remove", exact: true }).click()
  await expect(dialog.getByText("Remove Work?", { exact: true })).toBeVisible()

  const removed = page.waitForRequest(
    (request) => request.method() === "DELETE" && new URL(request.url()).pathname === "/api/credential/cred_work",
  )

  await dialog.getByRole("button", { name: "Remove", exact: true }).click()
  await removed

  await dialog.getByRole("button", { name: "Add another account", exact: true }).click()
  await expect(dialog.getByPlaceholder("API key")).toBeVisible()
  await dialog.getByRole("button", { name: "Navigate back", exact: true }).click()
  await expect(list).toBeVisible()
})

test("providers: the account options rename and remove the active account", async ({ page }) => {
  const account = { type: "credential", id: "cred_work", label: "Work", method: "key" }
  const other = { type: "credential", id: "cred_personal", label: "Personal", method: "key" }
  const removed: string[] = []

  const { settings } = await open(page, {
    provider: { all: [{ id: "openai", name: "OpenAI", models: {} }], connected: ["openai"], default: {} },
    integrations: () => [
      {
        id: "openai",
        name: "OpenAI",
        methods: [{ type: "key", label: "API key" }],
        connections: [account, other].filter((item) => !removed.includes(item.id)),
      },
    ],
    onCredentialUpdate: (credentialID, body) => {
      const target = [account, other].find((item) => item.id === credentialID)

      if (target && body.label) target.label = body.label
    },
  })

  page.on("request", (request) => {
    const path = new URL(request.url()).pathname

    if (request.method() === "DELETE" && path.startsWith("/api/credential/")) removed.push(path.split("/").at(-1)!)
  })

  await settings.getByRole("tab", { name: "Providers", exact: true }).click()
  const trigger = settings.getByRole("button", { name: "Manage OpenAI accounts", exact: true })
  await expect(trigger).toHaveText("Work")

  await trigger.click()
  await expect(page.getByRole("menuitemradio", { name: "Work", exact: true })).toHaveAttribute("aria-checked", "true")
  await expect(page.getByRole("menuitem", { name: "Add account", exact: true })).toBeVisible()
  await page.keyboard.press("Escape")

  const options = settings.getByRole("button", { name: "Work options", exact: true })
  await expect(options).toHaveCSS("height", "28px")
  await options.click()
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click()
  const name = settings.getByRole("textbox", { name: "Account name", exact: true })
  await expect(name).toBeFocused()
  await expect(name).toHaveValue("Work")
  await name.fill("Team")
  await name.press("Enter")
  await expect(trigger).toHaveText("Team")
  expect(other.label).toBe("Personal")

  await settings.getByRole("button", { name: "Team options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click()
  await name.fill("Ignored")
  await name.press("Escape")
  await expect(trigger).toHaveText("Team")

  await settings.getByRole("button", { name: "Team options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Rename", exact: true }).click()
  await name.fill("Shared")
  await settings.getByRole("tab", { name: "Providers", exact: true }).click()
  await expect(trigger).toHaveText("Shared")

  await settings.getByRole("button", { name: "Shared options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Remove", exact: true }).click()
  await expect.poll(() => removed).toEqual(["cred_work"])
})

test("the add server dialog keeps focus above fullscreen settings", async ({ page }) => {
  await mockRemoteServer(page, { directory: "/remote/settings-demo" })
  const { settings } = await open(page)
  await expect(page.getByRole("dialog")).toHaveCount(0)
  await settings.locator('[data-component="settings-nav-group-header"]').filter({ hasText: "Servers" }).hover()
  await settings.getByRole("button", { name: "Add server" }).click()

  const editor = page.getByRole("dialog", { name: "Add server" })
  await expect(editor.getByLabel("Pairing link", { exact: true })).toBeFocused()
  await expect(editor.getByPlaceholder("password")).toHaveCount(0)
  await editor.getByRole("button", { name: "Use password", exact: true }).click()
  await expect(editor.getByPlaceholder("username")).toHaveCount(0)
  const name = editor.getByPlaceholder("Localhost", { exact: true })
  await name.click()
  await name.fill("Remote")
  await page.keyboard.press("Tab")
  await expect(editor.getByPlaceholder("password")).toBeFocused()
  await page.keyboard.press("Escape")
  await expect(editor).toBeHidden()
  await expect(settings).toBeVisible()
})

test("the add server dialog pairs from a one-time link and explains a spent one", async ({ page }) => {
  const paired = "http://127.0.0.1:4098"
  await mockRemoteServer(page, { directory: "/remote/settings-demo" })
  await mockOpenCodeServer(page, {
    server: paired,
    directory: "/remote/paired",
    project: project({ id: "proj_paired", directory: "/remote/paired" }),
    provider: NO_PROVIDER,
    sessions: [],
    pageMessages: () => ({ items: [] }),
    password: "session-token",
    pairing: { code: "one-time-code", token: "session-token" },
  })
  const { settings } = await open(page)
  const link = `${paired}/auth/connect/one-time-code`

  const addServer = async () => {
    await settings.locator('[data-component="settings-nav-group-header"]').filter({ hasText: "Servers" }).hover()
    await settings.getByRole("button", { name: "Add server" }).click()
    const editor = page.getByRole("dialog", { name: "Add server" })
    await editor.getByLabel("Pairing link", { exact: true }).fill(link)
    await editor.getByRole("button", { name: "Add server", exact: true }).click()

    return editor
  }

  const added = await addServer()
  await expect(added).toBeHidden()
  await expect(settings.getByText(paired, { exact: true })).toBeVisible()
  await settings.getByRole("button", { name: "Back to settings" }).click()

  const spent = await addServer()
  await expect(spent.getByRole("alert")).toHaveText(
    "This pairing link expired or was already used. Run opencode pair to get a new one.",
  )
})

test("a pairing code with several addresses keeps the first one that works with its token", async ({ page }) => {
  // Both addresses reach one server. The second spends the code first, so the first answers 401, and the token works on
  // it as on every address of that server.
  const first = "http://127.0.0.1:4098"
  const second = "http://127.0.0.1:4099"
  await mockRemoteServer(page, { directory: "/remote/settings-demo" })

  for (const [server, pairing] of [
    [first, { code: "spent-by-the-other-address", token: "session-token" }],
    [second, { code: "one-time-code", token: "session-token" }],
  ] as const) {
    await mockOpenCodeServer(page, {
      server,
      directory: "/remote/paired",
      project: project({ id: "proj_paired", directory: "/remote/paired" }),
      provider: NO_PROVIDER,
      sessions: [],
      pageMessages: () => ({ items: [] }),
      password: "session-token",
      pairing,
    })
  }

  const { settings } = await open(page)
  await settings.locator('[data-component="settings-nav-group-header"]').filter({ hasText: "Servers" }).hover()
  await settings.getByRole("button", { name: "Add server" }).click()
  const editor = page.getByRole("dialog", { name: "Add server" })
  await editor
    .getByLabel("Pairing link", { exact: true })
    .fill(JSON.stringify({ code: "one-time-code", urls: [first, second] }))
  await editor.getByRole("button", { name: "Add server", exact: true }).click()

  await expect(editor).toBeHidden()
  await expect(settings.getByText(first, { exact: true })).toBeVisible()
  await expect(settings.getByText(second, { exact: true })).toHaveCount(0)
})

// The horizontal/vertical titlebar tab preference and the Preferences page were removed with the
// project-first shell, so this verifies the replacement: Settings keeps the project context and returns to it.
test("project settings keep their context and return to the project-first overview", async ({ page }) => {
  const { settings } = await open(page)
  await openProject(page)
  await settings.getByRole("tab", { name: "Skills", exact: true }).click()
  await expect(page).toHaveURL(/tab=skills/)
  await settings.getByRole("button", { name: "Back to chat", exact: true }).click()
  await expect(settings).toBeHidden()
  await expect(page).toHaveURL("/")
  await expect(page.getByRole("navigation", { name: "Projects" })).toBeVisible()
})

for (const viewport of [
  { name: "desktop", width: 1280, height: 720, bottom: false },
  { name: "mobile", width: 390, height: 844, bottom: true },
]) {
  test(`settings layout (${viewport.name}): every page scrolls inside its panel with room below`, async ({ page }) => {
    await page.route("https://api.github.com/repos/anomalyco/opencode/contributors?*", (route) =>
      route.fulfill({ json: [] }),
    )
    const { settings } = await open(page)
    await page.setViewportSize(viewport)
    const panel = settings.locator(".settings-content > .settings-panel:visible")
    const main = page.getByRole("main")

    // Wheel over the outer gutter must not move the entire settings screen.
    await main.hover({ position: { x: 1, y: 200 } })
    await page.mouse.wheel(0, 10000)
    await expect(main).toHaveJSProperty("scrollTop", 0)

    // Current root navigation: client pages, the server's Worktrees and Providers, then extension pages.
    const pages = [
      "General",
      "Appearance",
      "Notifications",
      "Shortcuts",
      "Worktrees",
      "Providers",
      "Plugins",
      "Skills",
    ]

    for (const [index, name] of pages.entries()) {
      if (viewport.width >= 816)
        await settings
          .getByRole("tab", { name, exact: true })
          .first()
          .click()

      if (viewport.width < 816) {
        await settings.getByRole("button", { name: pages[Math.max(0, index - 1)], exact: true }).click()
        await page.getByRole("menuitemradio", { name, exact: true }).click()
      }

      const heading = { General: "General Settings", Shortcuts: "Keyboard shortcuts" }

      if (!["MCP Servers", "Plugins", "Skills"].includes(name))
        await expect(
          panel.getByRole("heading", { name: heading[name as keyof typeof heading] ?? name, exact: true }),
        ).toBeVisible()

      if (name === "Worktrees") {
        const last = settings.getByText("Workspace 12 session", { exact: true })
        await last.scrollIntoViewIfNeeded()
        await expect(last).toBeInViewport()

        if (!viewport.bottom) await expect(settings.getByRole("button", { name: "Back to app" })).toBeInViewport()
      }

      await panel.hover()
      await page.mouse.wheel(0, 10000)
      await expect
        .poll(() => panel.evaluate((element) => element.scrollHeight - element.clientHeight - element.scrollTop))
        .toBeLessThanOrEqual(1)
      // General is a short form page without the scroll body the other pages use.
      if (name !== "General")
        await expect
          .poll(
            () =>
              panel.evaluate((element) => {
                const body = element.querySelector(".settings-tab-body, .settings-about-content")!

                return element.getBoundingClientRect().bottom - body.lastElementChild!.getBoundingClientRect().bottom
              }),
            { message: `${name} bottom clearance` },
          )
          // Current page padding leaves about 24px below the last element.
          .toBeGreaterThanOrEqual(20)
      await expect(main).toHaveJSProperty("scrollTop", 0)
      await expect
        .poll(() => main.evaluate((element) => element.scrollWidth - element.clientWidth))
        .toBeLessThanOrEqual(1)
    }
  })
}
