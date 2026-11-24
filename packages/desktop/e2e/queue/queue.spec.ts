import { expect, test } from "@playwright/test"
import path from "node:path"
import { createQuoteHarness, type QuoteHarness, type SessionMessageView } from "../quote/harness"
import { createProviderFixture, type QuoteProvider } from "../support/quote-provider"

/**
 * The Message Queue in the real Electron application.
 *
 * Each scenario submits through the production composer, reads the production API and inspects the
 * rendered queue. The only scripted part is the model: a held reply keeps the running turn open so
 * prompts can be queued behind it, and the profile follows up with Queue instead of Steer.
 */

let provider: QuoteProvider
let app: QuoteHarness

const project = "Message Queue"

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  provider = createProviderFixture()
  await provider.start()
  app = createQuoteHarness(provider, { artifacts: path.join(import.meta.dirname, "artifacts") })
  await app.launch()
  // The product refuses a new chat in a project without a workspace folder, so the fixture needs
  // one: a project created through the dialog alone has no root to open a session in.
  await app.createProjectAt(project, path.join(import.meta.dirname, "artifacts", "project"))
  await preferQueue()
})

test.afterEach(() => {
  provider.releaseChat()
  provider.setChat("Recorded.")
})

test.afterAll(async () => {
  provider.releaseChat()
  await app?.close()
  provider?.stop()
})

const page = () => app.page!
const editor = () => page().locator('[data-component="composer-editor"]')
const panel = () => page().locator('[data-component="session-queue-panel"]')
const rows = () => page().locator('[data-component="session-queue-row"]')
const runningRow = () => page().locator('[data-component="session-queue-running-row"]')
const alternate = () => page().locator('[data-action="composer-alternate-delivery"]')

const messageText = (message: SessionMessageView) =>
  message.text ??
  (message.content ?? []).flatMap((part) => (part.type === "text" && part.text ? [part.text] : [])).join("\n")

/**
 * Types into the production composer through the shared harness helper, which also proves the
 * composer is wired to the fixture provider: a draft that silently fell back to a real provider
 * accepts the text and then never starts a turn.
 */
async function type(text: string) {
  await editor().click()
  await page().keyboard.press("ControlOrMeta+a")
  await page().keyboard.press("Backspace")
  await expect(editor()).toHaveText("", { timeout: 30_000 })
  await app.type(text)
}

/** Submits the current prompt. */
async function submit(text: string) {
  await type(text)
  await app.send()
}

/** Submits a follow-up while a turn runs; the seeded preference queues it. */
async function enqueue(text: string) {
  await type(text)
  await editor().press("Enter")
}

/** The follow-up preference is renderer settings, so it is changed through the Settings UI. */
async function preferQueue() {
  await page().getByRole("button", { name: "Settings", exact: true }).click()
  await page().getByRole("tab", { name: "General", exact: true }).click()
  const trigger = page().locator('[data-action="settings-follow-up-behavior"]')
  await expect(trigger).toBeVisible({ timeout: 60_000 })
  await trigger.click()
  await page().getByRole("option", { name: "Queue", exact: true }).click()
  await expect(trigger).toContainText("Queue")
  // The suite starts on the projects view, where no composer is mounted to wait for.
  await page().getByRole("button", { name: "Back to app", exact: true }).click()
  await expect(page().locator('[data-slot="sidebar-rail"]')).toBeVisible({ timeout: 60_000 })
}

/** Opens the profile's only conversation through its project sidebar row after a restart. */
async function openOnlyConversation() {
  const row = page().getByRole("button", { name: /(ago|Just now)$/ }).first()
  await expect(row).toBeVisible({ timeout: 120_000 })
  await row.click()
  await expect(editor()).toBeVisible({ timeout: 60_000 })
}

/** The project sidebar lists conversations newest first. */
const conversationRows = () =>
  page()
    .locator('nav[aria-label="Projects"] button[title]')
    .filter({ hasText: /(ago|Just now)$/ })

async function openConversationAt(index: number) {
  const row = conversationRows().nth(index)
  await expect(row).toBeVisible({ timeout: 120_000 })
  await row.click()
  await expect(editor()).toBeVisible({ timeout: 60_000 })
}

async function texts(sessionID: string) {
  // The message API answers newest first; FIFO reads chronologically.
  return (await app.messages(sessionID))
    .slice()
    .reverse()
    .map((message) => ({ type: message.type, text: messageText(message) }))
}

test("keeps the queued prompts, and their order, across a restart", async () => {
  const session = await app.openNewSession(project)

  provider.holdChat()
  await submit("Survives restart")
  // No queue yet: the panel is about waiting prompts, not every running turn.
  await expect(panel()).toBeHidden()
  // The alternate delivery control only exists while a turn runs and the composer holds text.
  await type("First after restart")
  await expect(alternate()).toBeVisible({ timeout: 60_000 })
  await editor().press("Enter")
  await enqueue("Second after restart")
  await expect(rows()).toHaveCount(2)
  await expect(rows().locator('[data-slot="session-queue-position"]')).toHaveText(["#1", "#2"])

  await app.restart()
  // The restart returns to the project view; this profile holds one conversation to reopen. The
  // resumed turn stays held, so the restored queue is observable before it drains.
  await openOnlyConversation()

  await expect(rows()).toHaveCount(2, { timeout: 120_000 })
  await expect(rows().locator('[data-action="session-queue-edit"]')).toHaveText([
    "First after restart",
    "Second after restart",
  ])
  await app.capture("queue-01-restored-after-restart")

  provider.releaseChat()
  // Recovery may resume the interrupted turn; otherwise the parked first prompt is sent explicitly.
  if ((await runningRow().count()) === 0)
    await rows().nth(0).locator('[data-action="session-queue-steer"]').click()

  await expect(panel()).toBeHidden({ timeout: 180_000 })
  const stored = await texts(session)
  const users = stored.filter((message) => message.type === "user").map((message) => message.text)

  expect(users).toEqual(["Survives restart", "First after restart", "Second after restart"])
})

test("runs two queued prompts FIFO behind a running turn and reports their status", async () => {
  const session = await app.openNewSession(project)

  provider.holdChat()
  await submit("First running request")
  await expect(alternate()).toBeVisible({ timeout: 60_000 })
  await enqueue("Second queued request")
  await enqueue("Third queued request")

  await expect(panel()).toBeVisible()
  await expect(page().locator('[data-slot="session-queue-title"]')).toHaveText("Message Queue")
  await expect(page().locator('[data-slot="session-queue-count"]')).toHaveText("2 queued")
  await expect(page().locator('[data-slot="session-queue-running-status"]')).toHaveText("1 running")
  await expect(runningRow()).toContainText("First running request")
  await expect(page().locator('[data-slot="session-queue-running-badge"]')).toHaveText("Running")
  await expect(rows()).toHaveCount(2)
  await expect(rows().locator('[data-slot="session-queue-position"]')).toHaveText(["#1", "#2"])
  await expect(rows().locator('[data-slot="session-queue-queued-badge"]')).toHaveText(["Queued", "Queued"])

  await app.openAppearance()
  await app.selectScheme("dark")
  await app.closeSettings()
  await app.capture("queue-02-running-and-two-queued-dark")
  await app.openAppearance()
  await app.selectScheme("light")
  await app.closeSettings()
  await expect(rows()).toHaveCount(2)
  await app.capture("queue-03-running-and-two-queued-light")
  await app.openAppearance()
  await app.selectScheme("dark")
  await app.closeSettings()

  provider.releaseChat()
  await expect(panel()).toBeHidden({ timeout: 180_000 })

  const stored = await texts(session)
  expect(stored.filter((message) => message.type === "user").map((message) => message.text)).toEqual([
    "First running request",
    "Second queued request",
    "Third queued request",
  ])
  // Each prompt ran after the previous reply, which is FIFO and no duplicate execution.
  const second = stored.findIndex((message) => message.type === "user" && message.text === "Second queued request")
  const third = stored.findIndex((message) => message.type === "user" && message.text === "Third queued request")
  expect(stored.slice(second, third).some((message) => message.type === "assistant")).toBe(true)
})

test("edits and removes queued prompts before they run", async () => {
  const session = await app.openNewSession(project)

  provider.holdChat()
  await submit("Running while editing")
  await expect(alternate()).toBeVisible({ timeout: 60_000 })
  await enqueue("Draft queued prompt")
  await enqueue("Removable queued prompt")
  await expect(rows()).toHaveCount(2)

  await rows().nth(0).locator('[data-action="session-queue-edit"]').click()
  await expect(editor()).toContainText("Draft queued prompt")
  await type("Edited queued prompt")
  await editor().press("Enter")
  await expect(rows().locator('[data-action="session-queue-edit"]')).toHaveText(
    ["Edited queued prompt", "Removable queued prompt"],
    { timeout: 60_000 },
  )

  await rows().nth(1).locator('[data-action="session-queue-remove"]').click()
  await expect(rows()).toHaveCount(1)
  await expect(rows().locator('[data-action="session-queue-edit"]')).toHaveText(["Edited queued prompt"])
  await app.capture("queue-04-edited-and-removed")

  provider.releaseChat()
  await expect(panel()).toBeHidden({ timeout: 180_000 })

  const users = (await texts(session)).filter((message) => message.type === "user").map((message) => message.text)
  expect(users).toEqual(["Running while editing", "Edited queued prompt"])
})

test("stops the running prompt and leaves the queued prompts parked", async () => {
  await app.openNewSession(project)

  provider.holdChat()
  await submit("Long running request")
  await expect(alternate()).toBeVisible({ timeout: 60_000 })
  await enqueue("Parked queued request")
  await expect(runningRow()).toBeVisible()
  await page().locator('[data-action="session-queue-stop"]').click()

  await expect(runningRow()).toBeHidden({ timeout: 60_000 })
  await expect(rows()).toHaveCount(1)
  // A stopped run never silently starts the prompt behind it: it stays queued and offers Send.
  await expect(rows().locator('[data-action="session-queue-steer"]')).toHaveText("Send")
  await page().waitForTimeout(2000)
  await expect(rows()).toHaveCount(1)
  await expect(rows().locator('[data-action="session-queue-edit"]')).toHaveText(["Parked queued request"])
  await app.capture("queue-05-stopped-with-parked-prompt")
})

test("associates a plan with the queued complex request, not the simple one", async () => {
  const session = await app.openNewSession(project)

  provider.holdChat()
  await submit("Say hello")
  await expect(alternate()).toBeVisible({ timeout: 60_000 })
  await enqueue("Implement the Employee REST API with Java 17")
  await expect(rows()).toHaveCount(1)
  // The simple running request produces no plan.
  await expect(page().locator('[data-component="todo-checklist"]')).toHaveCount(0)

  provider.releaseChat()
  await expect(panel()).toBeHidden({ timeout: 180_000 })
  const checklist = page().locator('[data-component="todo-checklist"]')
  await expect(checklist).toHaveCount(1, { timeout: 180_000 })
  // A finished checklist collapses: its tasks render only once it is expanded.
  await checklist.getByRole("button", { name: "Expand to-do checklist" }).click()
  await expect(checklist).toContainText("Scaffold the Spring Boot 3 project on Java 17")
  await expect(checklist).toContainText("Implement the Employee CRUD REST endpoints")
  await app.capture("queue-06-queued-request-plan")

  const users = (await texts(session)).filter((message) => message.type === "user").map((message) => message.text)
  expect(users).toEqual(["Say hello", "Implement the Employee REST API with Java 17"])
})

test("keeps each conversation's queue separate when switching", async () => {
  await app.openNewSession(project)
  provider.holdChat()
  await submit("Conversation one running")
  await expect(alternate()).toBeVisible({ timeout: 60_000 })
  await enqueue("Conversation one queued")
  await expect(rows()).toHaveCount(1)

  const second = await app.openNewSession(project)
  await expect(panel()).toBeHidden()

  // The second conversation is newest; the running one with the queue is next in the sidebar.
  await openConversationAt(1)
  await expect(rows()).toHaveCount(1)
  await expect(rows().locator('[data-action="session-queue-edit"]')).toHaveText(["Conversation one queued"])
  await app.capture("queue-07-switched-back-to-queued-conversation")

  provider.releaseChat()
  await expect(panel()).toBeHidden({ timeout: 180_000 })
  // The other conversation never received the queued prompt.
  expect(await texts(second)).toEqual([])
})
