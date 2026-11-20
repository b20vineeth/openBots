import { expect, test, type Page } from "@playwright/test"
import { SERVER, holdRoute, seed, session, provider } from "../utils/app"
import { mockOpenCodeServer, type MockSession } from "../utils/mock-server"

test.use({ viewport: { width: 1440, height: 900 } })

const DIRECTORY = "C:/OpenCode/SidebarQa"
// Recent relative to the run, so timestamps render as short "Xm ago" labels rather than old dates.
const T0 = Date.now()

// The sidebar's accessible name carries the timestamp, so titles stay zero-padded to keep substrings unique.
const ALPHA = "proj_sidebar_alpha"
const BETA = "proj_sidebar_beta"

const v2Project = (id: string, name: string, extra: Record<string, unknown> = {}) => ({
  id,
  name,
  roots: [],
  defaultRoot: null,
  isPinned: false,
  time: { created: T0, updated: T0, active: T0 },
  ...extra,
})

// Oldest first; the list endpoint reverses, so the sidebar shows the newest conversations first.
const conversations = (count: number, prefix: string, projectV2ID: string): MockSession[] =>
  Array.from({ length: count }, (_, index) =>
    session({
      id: `ses_${prefix}_${String(index + 1).padStart(2, "0")}`,
      directory: DIRECTORY,
      title: `Conversation ${prefix} ${String(index + 1).padStart(2, "0")}`,
      projectV2ID,
      created: T0 - (count - index) * 60_000,
    }) as MockSession,
  )

async function bootSidebar(
  page: Page,
  input: { primary: string; projectV2s: unknown[]; sessions: MockSession[]; approval?: unknown },
) {
  await mockOpenCodeServer(page, {
    provider: provider(),
    pageMessages: () => ({ items: [] }),
    directory: DIRECTORY,
    project: { id: "proj_sidebar_legacy", directory: DIRECTORY, name: "SidebarQa" },
    sessions: input.sessions,
    projectV2s: input.projectV2s,
    approval: input.approval ?? {},
  })
  await seed(page, { servers: [SERVER] })
  await page.goto("/")

  const sidebar = page.getByRole("navigation", { name: "Projects" })
  await expect(sidebar).toBeVisible()
  await expect(sidebar.getByRole("button", { name: `Collapse project ${input.primary}`, exact: true })).toBeVisible()
  return sidebar
}

test("shows six conversations with See all's real total and Show less restores the preview", async ({ page }) => {
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project"), v2Project(BETA, "Beta project")],
    sessions: [...conversations(8, "alpha", ALPHA), ...conversations(2, "beta", BETA)],
  })

  // Six newest first: conversations 03-08.
  await expect(sidebar.getByRole("button", { name: "Conversation alpha 03" })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "Conversation alpha 08" })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "Conversation alpha 02" })).toHaveCount(0)

  await expect(sidebar.getByRole("button", { name: "See all (8)", exact: true })).toBeVisible()
  await sidebar.getByRole("button", { name: "See all (8)", exact: true }).click()
  await expect(sidebar.getByRole("button", { name: "Conversation alpha 01" })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: /^Conversation alpha/ })).toHaveCount(8)

  await sidebar.getByRole("button", { name: "Show less", exact: true }).click()
  await expect(sidebar.getByRole("button", { name: "Conversation alpha 01" })).toHaveCount(0)
  await expect(sidebar.getByRole("button", { name: /^Conversation alpha/ })).toHaveCount(6)
})

test("the button row expands and collapses a project and the count stays six after reload", async ({ page }) => {
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project")],
    sessions: conversations(3, "alpha", ALPHA),
  })

  const row = sidebar.getByRole("button", { name: "Collapse project Alpha project", exact: true })
  await expect(row).toHaveAttribute("aria-expanded", "true")
  await expect(row.locator('use[href="#openbots-v2-icon-folder-open"]')).toHaveCount(1)
  await expect(row.locator('use[href="#openbots-v2-icon-chevron-down"]')).toHaveCount(1)

  await row.click()
  const collapsed = sidebar.getByRole("button", { name: "Expand project Alpha project", exact: true })
  await expect(collapsed).toBeVisible()
  await expect(sidebar.getByRole("button", { name: /^Conversation alpha/ })).toHaveCount(0)
  // The folder and chevron describe the collapsed row as soon as it closes.
  await expect(collapsed.locator('use[href="#openbots-v2-icon-folder"]')).toHaveCount(1)
  await expect(collapsed.locator('use[href="#openbots-v2-icon-chevron-right"]')).toHaveCount(1)

  await collapsed.click()
  await expect(sidebar.getByRole("button", { name: /^Conversation alpha/ })).toHaveCount(3)
  await expect(row.locator('use[href="#openbots-v2-icon-folder-open"]')).toHaveCount(1)
  await expect(row.locator('use[href="#openbots-v2-icon-chevron-down"]')).toHaveCount(1)

  await page.reload()
  await expect(sidebar.getByRole("button", { name: "Collapse project Alpha project", exact: true })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: /^Conversation alpha/ })).toHaveCount(3)
})

test("same-named projects keep separate states and the active chat's project reopens", async ({ page }) => {
  const first = "proj_sidebar_same_first"
  const second = "proj_sidebar_same_second"
  const name = "Same name"
  await mockOpenCodeServer(page, {
    provider: provider(),
    pageMessages: () => ({ items: [] }),
    directory: DIRECTORY,
    project: { id: "proj_sidebar_legacy", directory: DIRECTORY, name: "SidebarQa" },
    sessions: [...conversations(1, "first", first), ...conversations(1, "second", second)],
    projectV2s: [v2Project(first, name), v2Project(second, name)],
  })
  await seed(page, { servers: [SERVER] })
  await page.goto("/")

  const sidebar = page.getByRole("navigation", { name: "Projects" })
  const firstRow = sidebar.locator(`[data-project-row="${first}"]`)
  const secondRow = sidebar.locator(`[data-project-row="${second}"]`)
  const openFolder = 'use[href="#openbots-v2-icon-folder-open"]'
  const closedFolder = 'use[href="#openbots-v2-icon-folder"]'

  await expect(firstRow).toBeVisible()
  await expect(firstRow.locator(openFolder)).toHaveCount(1)
  await expect(secondRow.locator(openFolder)).toHaveCount(1)

  // The shared name must not merge the two rows' preferences: only the clicked project closes.
  await firstRow.getByRole("button", { name: `Collapse project ${name}`, exact: true }).click()
  await expect(firstRow.locator(closedFolder)).toHaveCount(1)
  await expect(sidebar.getByRole("button", { name: "Conversation first 01" })).toHaveCount(0)
  await expect(secondRow.locator(openFolder)).toHaveCount(1)
  await expect(sidebar.getByRole("button", { name: "Conversation second 01" })).toBeVisible()

  // Opening a chat and collapsing its project, then reloading, reveals the project the chat lives in.
  await sidebar.getByRole("button", { name: "Conversation second 01" }).click()
  await expect(page).toHaveURL(/\/session\/ses_second_01/)
  await secondRow.getByRole("button", { name: `Collapse project ${name}`, exact: true }).click()
  await expect(secondRow.locator(closedFolder)).toHaveCount(1)

  await page.reload()
  await expect(secondRow.locator(openFolder)).toHaveCount(1)
  await expect(sidebar.getByRole("button", { name: "Conversation second 01" })).toBeVisible()
  await expect(firstRow.locator(closedFolder)).toHaveCount(1)
  await expect(sidebar.getByRole("button", { name: "Conversation first 01" })).toHaveCount(0)
})

test("plus creates exactly one conversation in the project and opens it", async ({ page }) => {
  let creates = 0
  page.on("request", (request) => {
    if (request.method() === "POST" && new URL(request.url()).pathname === "/api/session") creates += 1
  })

  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project")],
    sessions: conversations(1, "alpha", ALPHA),
  })

  await sidebar.getByRole("button", { name: "New chat in Alpha project", exact: true }).click()
  await expect(page).toHaveURL(/\/session\/ses_mock_created/)
  await expect(sidebar.getByRole("button", { name: "New session" })).toBeVisible()
  expect(creates).toBe(1)
})

test("the chat context menu uses chat labels", async ({ page }) => {
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project")],
    sessions: conversations(1, "alpha", ALPHA),
  })

  const row = sidebar.getByRole("button", { name: "Conversation alpha 01" }).locator("xpath=..")
  await row.getByRole("button", { name: "More options", exact: true }).click()

  const menu = page.getByRole("menu")
  await expect(menu).toBeVisible()
  for (const item of ["Open Chat", "Rename", "Copy Title", "Delete Chat"]) {
    await expect(menu.getByRole("menuitem", { name: item, exact: true })).toBeVisible()
  }
})

test("the project context menu offers Project Settings instead of Edit Project and Escape dismisses", async ({ page }) => {
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project", { defaultRoot: DIRECTORY, roots: [DIRECTORY] })],
    sessions: conversations(1, "alpha", ALPHA),
  })

  const row = sidebar
    .getByRole("button", { name: "Collapse project Alpha project", exact: true })
    .locator("xpath=..")

  // Hover/focus path first: the row's three-dot trigger.
  await row.getByRole("button", { name: "More options", exact: true }).click()

  const menu = page.getByRole("menu")
  await expect(menu).toBeVisible()
  for (const item of ["New Chat", "Project Settings", "Pin Project", "Remove Project"]) {
    await expect(menu.getByRole("menuitem", { name: item, exact: true })).toBeVisible()
  }
  await expect(menu.getByRole("menuitem", { name: "Edit Project", exact: true })).toHaveCount(0)

  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)

  // Right-click on the row opens the same menu.
  await row.click({ button: "right" })
  await expect(menu).toBeVisible()
  await page.keyboard.press("Escape")
  await expect(menu).toHaveCount(0)
})

test("Project Settings opens the project screen on the General tab", async ({ page }) => {
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project", { defaultRoot: DIRECTORY, roots: [DIRECTORY] })],
    sessions: conversations(1, "alpha", ALPHA),
  })

  const row = sidebar
    .getByRole("button", { name: "Collapse project Alpha project", exact: true })
    .locator("xpath=..")

  await row.getByRole("button", { name: "More options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Project Settings", exact: true }).click()

  await expect(page.getByTestId("settings-screen")).toBeVisible()
  await expect(page).toHaveURL(/project=/)
  await expect(page.getByRole("heading", { name: "Edit project" })).toBeVisible()
  await expect(page.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true")
})

test("Project Settings tabs switch and Back to chat restores the previous conversation", async ({ page }) => {
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project", { defaultRoot: DIRECTORY, roots: [DIRECTORY] })],
    sessions: conversations(1, "alpha", ALPHA),
    approval: { mode: "ask", categories: {}, revision: 1 },
  })

  await sidebar.getByRole("button", { name: "Conversation alpha 01" }).click()
  await expect(page).toHaveURL(/\/session\/ses_alpha_01/)
  const conversation = page.url()

  const row = sidebar
    .getByRole("button", { name: "Collapse project Alpha project", exact: true })
    .locator("xpath=..")

  await row.getByRole("button", { name: "More options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Project Settings", exact: true }).click()

  const settings = page.getByTestId("settings-screen")
  const selected = (name: string) =>
    expect(settings.getByRole("tab", { name, exact: true })).toHaveAttribute("aria-selected", "true")

  await selected("General")

  await settings.getByRole("tab", { name: "Permissions", exact: true }).click()
  await selected("Permissions")
  await expect(settings.getByRole("heading", { name: "AI Action Permissions", exact: true })).toBeVisible()

  await settings.getByRole("tab", { name: "Activity", exact: true }).click()
  await selected("Activity")
  await expect(settings.getByRole("heading", { name: "Permission activity", exact: true })).toBeVisible()

  await settings.getByRole("tab", { name: "Skills", exact: true }).click()
  await selected("Skills")
  await expect(settings.getByRole("heading", { name: "Skills", exact: true })).toBeVisible()

  await settings.getByRole("button", { name: "Back to chat", exact: true }).click()
  await expect(page).toHaveURL(conversation)
})

test("Project Settings opens the screen for a project that has no folder yet", async ({ page }) => {
  // A project created before any source folder exists still opens its own screen, never global settings.
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project")],
    sessions: [],
  })

  const row = sidebar
    .getByRole("button", { name: "Collapse project Alpha project", exact: true })
    .locator("xpath=..")

  await row.getByRole("button", { name: "More options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Project Settings", exact: true }).click()

  const settings = page.getByTestId("settings-screen")
  await expect(settings).toBeVisible()
  await expect(page).toHaveURL(/projectID=/)
  await expect(settings.getByRole("heading", { name: "Edit project" })).toBeVisible()
  await expect(settings.getByRole("tab", { name: "General" })).toHaveAttribute("aria-selected", "true")
  await expect(settings.getByRole("textbox", { name: "Project name", exact: true })).toHaveValue("Alpha project")
  // The global settings page must not be what opens.
  await expect(settings.getByRole("heading", { name: "General Settings", exact: true })).toHaveCount(0)
  await expect(settings.getByRole("button", { name: "Back to chat", exact: true })).toBeVisible()
})

test("Project Settings stays available in compact layouts and follows the selected project", async ({ page }) => {
  await page.setViewportSize({ width: 900, height: 800 })
  const betaDirectory = "C:/OpenCode/SidebarQaBeta"
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [
      v2Project(ALPHA, "Alpha project", { defaultRoot: DIRECTORY, roots: [DIRECTORY] }),
      v2Project(BETA, "Beta project", { defaultRoot: betaDirectory, roots: [betaDirectory] }),
    ],
    sessions: [],
  })

  const settings = page.getByTestId("settings-screen")
  const openSettings = async (name: string) => {
    const nav = page.getByRole("navigation", { name: "Projects" })
    await nav
      .getByRole("button", { name: `Collapse project ${name}`, exact: true })
      .locator("xpath=..")
      .getByRole("button", { name: "More options", exact: true })
      .click()
    await page.getByRole("menuitem", { name: "Project Settings", exact: true }).click()
    await expect(settings).toBeVisible()
    await expect(settings.getByRole("heading", { name: "Edit project", exact: true })).toBeVisible()
    await expect(settings.getByRole("tab", { name: "General", exact: true })).toHaveAttribute("aria-selected", "true")
    await expect(settings.getByRole("textbox", { name: "Project name", exact: true })).toHaveValue(name)
  }

  await expect(sidebar).toBeVisible()
  await openSettings("Alpha project")
  await settings.getByRole("button", { name: "Back to chat", exact: true }).click()
  await expect(settings).toBeHidden()

  await openSettings("Beta project")
  // The project screen survives a client restart with the selected project's data.
  await page.reload()
  await expect(settings.getByRole("heading", { name: "Edit project", exact: true })).toBeVisible()
  await expect(settings.getByRole("textbox", { name: "Project name", exact: true })).toHaveValue("Beta project")
  await expect(settings.getByRole("tab", { name: "General", exact: true })).toHaveAttribute("aria-selected", "true")
})

test("filter narrows every project's conversations and unassigned stays out of projects", async ({ page }) => {
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project"), v2Project(BETA, "Beta project")],
    sessions: [
      ...conversations(2, "alpha", ALPHA),
      ...conversations(2, "beta", BETA),
      session({
        id: "ses_sidebar_stray",
        directory: DIRECTORY,
        title: "Conversation stray 01",
        created: T0 - 60_000,
      }) as MockSession,
    ],
  })

  await expect(sidebar.getByText("Unassigned", { exact: true })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "Conversation stray 01" })).toBeVisible()

  // Header actions live beside the navigation, not inside it.
  await page.getByRole("button", { name: "Search chats", exact: true }).click()
  await page.getByRole("searchbox", { name: "Filter chats" }).fill("alpha")
  await expect(sidebar.getByRole("button", { name: /^Conversation alpha/ })).toHaveCount(2)
  await expect(sidebar.getByRole("button", { name: "Conversation beta 01" })).toHaveCount(0)
  await expect(sidebar.getByRole("button", { name: "Conversation stray 01" })).toHaveCount(0)
})

test("zero projects shows the compact empty state without chat controls", async ({ page }) => {
  await mockOpenCodeServer(page, {
    provider: provider(),
    pageMessages: () => ({ items: [] }),
    directory: DIRECTORY,
    project: { id: "proj_sidebar_legacy", directory: DIRECTORY, name: "SidebarQa" },
    sessions: [],
    projectV2s: [],
  })
  await seed(page, { servers: [SERVER] })
  await page.goto("/")

  const sidebar = page.locator('[data-component="projects-sidebar"]')
  await expect(sidebar.getByRole("heading", { name: "No projects yet", exact: true })).toBeVisible()
  await expect(
    sidebar.getByText("Create a new project or open an existing folder to get started.", { exact: true }),
  ).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "New Project", exact: true })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "Open Folder", exact: true })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "New chat", exact: true })).toHaveCount(0)
  await expect(sidebar.getByText("Pinned", { exact: true })).toHaveCount(0)
  await expect(sidebar.getByText("Pin a project to keep it here.", { exact: true })).toHaveCount(0)
  await expect(sidebar.locator('[data-slot="sidebar-loading"]')).toHaveCount(0)
})

test("project loading keeps New chat and Pinned hidden until the inventory resolves", async ({ page }) => {
  await mockOpenCodeServer(page, {
    provider: provider(),
    pageMessages: () => ({ items: [] }),
    directory: DIRECTORY,
    project: { id: "proj_sidebar_legacy", directory: DIRECTORY, name: "SidebarQa" },
    sessions: [],
    projectV2s: [v2Project(ALPHA, "Alpha project", { isPinned: true })],
  })
  const held = await holdRoute(page, "**/api/project-v2")
  await seed(page, { servers: [SERVER] })
  await page.goto("/")
  await held.arrived

  const sidebar = page.locator('[data-component="projects-sidebar"]')
  await expect(sidebar.locator('[data-slot="sidebar-loading"]')).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "New chat", exact: true })).toHaveCount(0)
  await expect(sidebar.getByText("Pinned", { exact: true })).toHaveCount(0)

  held.release()
  await expect(sidebar.getByRole("button", { name: "New chat", exact: true })).toBeVisible()
  await expect(sidebar.getByText("Pinned", { exact: true })).toBeVisible()
})

test("removing the last project closes its conversation and clears the chat context", async ({ page }) => {
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project", { defaultRoot: DIRECTORY, roots: [DIRECTORY] })],
    sessions: conversations(2, "alpha", ALPHA),
  })

  await sidebar.getByRole("button", { name: "Conversation alpha 02" }).click()
  await expect(page).toHaveURL(/\/session\/ses_alpha_02/)
  await expect(page.locator("[data-session-title]")).toBeVisible()
  const tab = page.locator('a[href*="/session/ses_alpha_02"]')
  await expect(tab).toBeVisible()

  const row = sidebar
    .getByRole("button", { name: "Collapse project Alpha project", exact: true })
    .locator("xpath=..")

  await row.getByRole("button", { name: "More options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Remove Project", exact: true }).click()

  const remove = page.getByRole("dialog", { name: "Remove Project", exact: true })
  await expect(remove).toContainText("Its files and saved conversations will remain on disk.")
  await remove.getByRole("button", { name: "Remove Project", exact: true }).click()
  await expect(remove).toBeHidden()

  // The open conversation belonged to the removed project, so its tab, header and composer leave with it.
  await expect(tab).toHaveCount(0)
  await expect(page.locator("[data-session-title]")).toHaveCount(0)
  await expect(page.locator('[data-component="composer"]')).toHaveCount(0)
  const projects = page.locator('[data-component="projects-sidebar"]')
  await expect(projects.getByRole("heading", { name: "No projects yet", exact: true })).toBeVisible()
  await expect(projects.getByRole("button", { name: "New Project", exact: true })).toBeVisible()
  await expect(projects.getByRole("button", { name: "Open Folder", exact: true })).toBeVisible()
  await expect(page.getByRole("heading", { name: "No project selected", exact: true })).toBeVisible()
})

test("removing another project leaves the active conversation untouched", async ({ page }) => {
  const sidebar = await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [
      v2Project(ALPHA, "Alpha project", { defaultRoot: DIRECTORY, roots: [DIRECTORY] }),
      v2Project(BETA, "Beta project", { defaultRoot: DIRECTORY, roots: [DIRECTORY] }),
    ],
    sessions: [...conversations(1, "alpha", ALPHA), ...conversations(1, "beta", BETA)],
  })

  await sidebar.getByRole("button", { name: "Conversation beta 01" }).click()
  await expect(page).toHaveURL(/\/session\/ses_beta_01/)
  const conversation = page.url()

  const row = sidebar
    .getByRole("button", { name: "Collapse project Alpha project", exact: true })
    .locator("xpath=..")

  await row.getByRole("button", { name: "More options", exact: true }).click()
  await page.getByRole("menuitem", { name: "Remove Project", exact: true }).click()

  const remove = page.getByRole("dialog", { name: "Remove Project", exact: true })
  await remove.getByRole("button", { name: "Remove Project", exact: true }).click()
  await expect(remove).toBeHidden()

  await expect(sidebar.getByRole("button", { name: "Collapse project Alpha project", exact: true })).toHaveCount(0)
  await expect(sidebar.getByRole("button", { name: "Collapse project Beta project", exact: true })).toBeVisible()
  await expect(page).toHaveURL(conversation)
  await expect(page.locator("[data-session-title]")).toBeVisible()
  await expect(page.locator('a[href*="/session/ses_beta_01"]')).toBeVisible()
})

test("Profile opens the existing profile screen and is reachable from Settings by keyboard", async ({ page }) => {
  await bootSidebar(page, {
    primary: "Alpha project",
    projectV2s: [v2Project(ALPHA, "Alpha project")],
    sessions: conversations(1, "alpha", ALPHA),
  })

  const profile = page.getByRole("button", { name: "Profile", exact: true })
  const settings = page.getByRole("button", { name: "Settings", exact: true })
  await settings.focus()
  await page.keyboard.press("ArrowDown")
  await expect(profile).toBeFocused()

  await page.keyboard.press("Enter")
  await expect(page).toHaveURL(/\/settings\?tab=profile/)
  await expect(page.getByText("Manage how OpenBots addresses you.", { exact: true })).toBeVisible()
})
