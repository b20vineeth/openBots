/**
 * Real Electron verification for project workspace resolution (P0).
 *
 * Every scenario runs the shipped renderer against an isolated backend, so the project folder, the
 * conversation directory and the workspace header all come from production code. Only the model is a
 * fixture. Screenshots land in `e2e/sidebar/artifacts/workspace-*.png`.
 */
import { expect, test } from "@playwright/test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"
import { createProviderFixture, type QuoteProvider } from "../support/quote-provider"

const artifacts = path.join(import.meta.dirname, "artifacts")
const primaryProject = "Workspace Primary"
const multiProject = "Workspace Multi"
const emptyProject = "Workspace Empty"
// Long enough that the recorded prompt wraps past the timeline viewport, so the scroll check has
// something real to scroll instead of passing on an empty region.
const request = `Workspace resolution check. ${"The quick brown fox jumps over the lazy dog. ".repeat(30)}`

let provider: QuoteProvider
let harness: QuoteHarness
let primaryDirectory = ""
let primarySession = ""
let multiDirectory = ""
let multiSession = ""

const page = () => harness.page!
const trigger = () => page().locator('[data-slot="session-project-trigger"]')
const workspace = () => page().locator('[data-slot="session-workspace"]')
const composer = () => page().locator('[data-component="composer-editor"]')
const panel = () => page().locator('[data-component="projects-sidebar"]')

type SessionRecord = { readonly id: string; readonly location?: { readonly directory?: string } }

/** The directory the backend actually recorded for a conversation, not what the UI is showing. */
async function sessionDirectory(sessionID: string) {
  const reply = await harness.client().get(`/api/session/${sessionID}`)
  const body = reply.body as { data?: SessionRecord } | undefined
  return body?.data?.location?.directory
}

/**
 * Reopens the conversation the sidebar lists under a project.
 *
 * A fresh conversation has no stored title, so the sidebar shows its "New Chat" fallback. Address the
 * row by project instead of by title: that stays unambiguous when several projects hold a new chat.
 */
async function openConversationIn(project: string, sessionID: string) {
  const back = page().getByRole("button", { name: "Back to app", exact: true })
  if (await back.isVisible().catch(() => false)) await back.click()

  // An open conversation is also a tab, which names its session: the shortest path back to it.
  const tab = page().locator(`a[href$="/session/${sessionID}"]`)
  if ((await tab.count()) > 0) {
    await tab.first().click()
    await expect(page().locator("[data-session-title]")).toBeVisible({ timeout: 60_000 })
    return
  }

  if ((await panel().count()) === 0)
    await page().getByRole("button", { name: "Toggle sidebar", exact: true }).click()
  const row = panel().locator("[data-project-row]").filter({ hasText: project })
  await expect(row).toBeVisible({ timeout: 60_000 })
  const item = row.locator('button[title]:not([aria-label])').filter({ hasText: /\S/ }).first()
  if ((await item.count()) === 0) {
    // Only expand: the toggle collapses an already expanded project, which would hide the row again.
    const toggle = row.locator("button[title][aria-label]").first()
    if ((await toggle.getAttribute("aria-label"))?.toLowerCase().startsWith("expand") === true) await toggle.click()
  }
  await expect(item).toBeVisible({ timeout: 60_000 })
  await item.click()
  await expect(page().locator("[data-session-title]")).toBeVisible({ timeout: 60_000 })
}

test.describe.configure({ mode: "serial", timeout: 600_000 })

test.beforeAll(async () => {
  provider = createProviderFixture()
  await provider.start()
  harness = createQuoteHarness(provider, { artifacts })
  await harness.launch()
})

test.afterAll(async () => {
  await harness?.close()
  provider?.stop()
})

test("creates a chat in the project's folder and shows that workspace in the header", async () => {
  primaryDirectory = mkdtempSync(path.join(tmpdir(), "openbots-workspace-primary-"))
  await harness.createProjectAt(primaryProject, primaryDirectory)
  primarySession = await harness.openNewSession(primaryProject)

  await expect(composer()).toBeVisible({ timeout: 60_000 })
  await expect(trigger()).toContainText(primaryProject, { timeout: 30_000 })
  await expect(workspace()).toHaveText(primaryDirectory, { timeout: 30_000 })
  expect(await sessionDirectory(primarySession)).toBe(primaryDirectory)
  await harness.capture("workspace-primary-light")
})

test("uses the stored primary folder of a multi-folder project", async () => {
  multiDirectory = mkdtempSync(path.join(tmpdir(), "openbots-workspace-multi-"))
  const secondary = mkdtempSync(path.join(tmpdir(), "openbots-workspace-secondary-"))
  const created = await harness
    .client()
    .post("/api/project-v2", { name: multiProject, roots: [secondary, multiDirectory], defaultRoot: multiDirectory })
  expect(created.status).toBe(200)

  multiSession = await harness.openNewSession(multiProject)
  await expect(workspace()).toHaveText(multiDirectory, { timeout: 30_000 })
  expect(await sessionDirectory(multiSession)).toBe(multiDirectory)
  await harness.capture("workspace-multi-root")
})

test("asks for a folder in a project without one and creates no chat when cancelled", async () => {
  const created = await harness.client().post("/api/project-v2", { name: emptyProject, roots: [], defaultRoot: null })
  expect(created.status).toBe(200)
  await page().reload()
  await expect(page().locator('[data-slot="titlebar-v2"]')).toBeVisible({ timeout: 120_000 })

  const row = panel().locator("[data-project-row]").filter({ hasText: emptyProject })
  await expect(row).toBeVisible({ timeout: 60_000 })
  const before = await harness.sessionIDs()
  await row.getByRole("button", { name: `New chat in ${emptyProject}`, exact: true }).click()

  // A chat cannot run without a folder, so the user is asked for one before anything is created.
  const dialog = page().getByRole("dialog", { name: "Project Folder Required", exact: true })
  await expect(dialog).toBeVisible({ timeout: 60_000 })
  await expect(dialog).toContainText(
    "A workspace folder has not been configured for this project. Please configure a folder before creating a new chat.",
  )
  await dialog.getByRole("button", { name: "Cancel", exact: true }).click()
  await expect(dialog).toBeHidden()
  expect(await harness.sessionIDs()).toEqual(before)
  await harness.capture("workspace-folderless")
})

test("resumes the new chat in the folder chosen from that dialog", async () => {
  const chosen = mkdtempSync(path.join(tmpdir(), "openbots-workspace-chosen-"))
  await harness.application.evaluate(({ dialog }, directory) => {
    dialog.showOpenDialog = async () => ({ canceled: false, filePaths: [directory] })
  }, chosen)

  const row = panel().locator("[data-project-row]").filter({ hasText: emptyProject })
  await expect(row).toBeVisible({ timeout: 60_000 })
  const before = await harness.sessionIDs()
  await row.getByRole("button", { name: `New chat in ${emptyProject}`, exact: true }).click()

  const dialog = page().getByRole("dialog", { name: "Project Folder Required", exact: true })
  await expect(dialog).toBeVisible({ timeout: 60_000 })
  await dialog.getByRole("button", { name: "Configure Folder", exact: true }).click()

  await expect(composer()).toBeVisible({ timeout: 60_000 })
  await expect(workspace()).toHaveText(chosen, { timeout: 30_000 })
  const after = await harness.sessionIDs()
  // Exactly one chat: choosing the folder resumed the request the user already made.
  expect(after.length).toBe(before.length + 1)
  const session = after.find((id) => !before.includes(id))!
  expect(await sessionDirectory(session)).toBe(chosen)
  await harness.capture("workspace-folder-chosen")
})

test("keeps each conversation in its own project folder while switching projects", async () => {
  await openConversationIn(primaryProject, primarySession)
  await expect(workspace()).toHaveText(primaryDirectory, { timeout: 30_000 })

  await openConversationIn(multiProject, multiSession)
  await expect(workspace()).toHaveText(multiDirectory, { timeout: 30_000 })

  await openConversationIn(primaryProject, primarySession)
  await expect(workspace()).toHaveText(primaryDirectory, { timeout: 30_000 })
  expect(await sessionDirectory(primarySession)).toBe(primaryDirectory)
  expect(await sessionDirectory(multiSession)).toBe(multiDirectory)
  await harness.capture("workspace-switch")
})

test("runs a prompt in the workspace, keeps the composer usable and the timeline scrollable", async () => {
  await harness.type(request)
  await harness.send()
  await expect
    .poll(
      async () =>
        (await harness.messages(primarySession)).some(
          (message) => message.type === "assistant" && (message.text ?? "").includes(provider.reply),
        ),
      { timeout: 180_000 },
    )
    .toBe(true)

  await expect(composer()).toBeVisible({ timeout: 60_000 })
  // A shorter window makes the conversation taller than the viewport, so the scroll check has real
  // distance to travel instead of passing on a region that happens to fit.
  await harness.resize(900, 600)
  const scrolled = await page().evaluate(() => {
    // The virtualized conversation content is the timeline's inner block; its parent is the region
    // the user actually scrolls.
    const content = document.querySelector<HTMLElement>("[data-timeline-virtual-content]")
    const target = content?.parentElement
    if (!target) return undefined
    const scrollable = target.scrollHeight > target.clientHeight
    target.scrollTop = target.scrollHeight
    return { scrollable, moved: target.scrollTop > 0, height: target.scrollHeight, viewport: target.clientHeight }
  })
  expect(scrolled?.moved).toBe(true)
  expect(await sessionDirectory(primarySession)).toBe(primaryDirectory)
  await harness.capture("workspace-message")
})

test("shows the workspace in dark theme and keeps the sidebar intact when narrow", async () => {
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await openConversationIn(primaryProject, primarySession)
  await expect(workspace()).toHaveText(primaryDirectory, { timeout: 60_000 })
  await harness.capture("workspace-dark")

  await harness.resize(900, 700)
  await expect(panel()).toBeVisible()
  const overflow = await panel().evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  await harness.capture("workspace-dark-narrow")
})

test("restores the conversation and its workspace after a restart", async () => {
  await harness.restart()
  await expect(page().locator('[data-slot="titlebar-v2"]')).toBeVisible({ timeout: 120_000 })
  // A restart may reopen a different conversation, so reach the first one through the sidebar by the
  // title its prompt produced; the tab strip is not restored with the window.
  const expand = page().getByRole("button", { name: `Expand project ${primaryProject}`, exact: true })
  if (await expand.isVisible().catch(() => false)) await expand.click()
  const item = page().getByRole("button", { name: /^Workspace resolution check\./ }).first()
  await expect(item).toBeVisible({ timeout: 60_000 })
  await item.click()
  await expect(page().locator("[data-session-title]")).toBeVisible({ timeout: 60_000 })
  await expect(workspace()).toHaveText(primaryDirectory, { timeout: 60_000 })
  expect(await sessionDirectory(primarySession)).toBe(primaryDirectory)
  await harness.capture("workspace-restart")
  if (harness.logs.length > 0) console.log(`[workspace-e2e] renderer errors: ${harness.logs.join(" | ")}`)
})
