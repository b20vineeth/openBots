import { expect, test } from "@playwright/test"
import path from "node:path"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness, type SessionMessageView } from "../quote/harness"

/**
 * The automatic To-Do Checklist in the real Electron application.
 *
 * Every scenario launches the production renderer and backend, types into the production composer,
 * reads the production API, and inspects the checklist the renderer built from persisted plan
 * state. Only the model is scripted, with the deterministic Java 17 Employee REST API request.
 */

const employeeRequest =
  "Create a Spring Boot 3 Employee REST API on Java 17 with CRUD endpoints, add MockMvc integration tests, and update the README."

const question = "How does the dependency injection wiring work?"

const provider = createProviderFixture()
let harness: QuoteHarness
let sequence = 0
let project = ""
let planSession = ""
let questionSession = ""

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider, { artifacts: path.join(import.meta.dirname, "artifacts") })
  await harness.launch()
})

test.afterAll(async () => {
  await harness?.close()
  provider?.stop()
})

const page = () => harness.page!
const checklist = () => page().locator('[data-component="todo-checklist"]')
const rows = () => checklist().locator('[data-slot="todo-checklist-item"]')
const advancedToggle = () => page().locator('[data-slot="todo-checklist-advanced"]')
const advancedPanel = () => page().locator('[data-component="task-panel"]')

/**
 * Creates a project with a real folder inside the throwaway profile.
 *
 * A project created by name alone has no workspace root, so the application refuses to open a
 * composer for it ("Project Folder Required"). The folder lives under the isolated profile's home,
 * never in the developer's own directories.
 */
async function createProject(label: string) {
  const name = `${label} ${++sequence}`
  await harness.createProjectAt(
    name,
    path.join(harness.backend.home, "projects", name.toLowerCase().replaceAll(" ", "-")),
  )
  return name
}

/** Brings the checklist into view; the timeline re-renders as plan events arrive. */
async function revealChecklist() {
  await page().evaluate(() => {
    document.querySelector('[data-component="todo-checklist"]')?.scrollIntoView({ block: "end" })
  })
}

/**
 * A plan that finishes while the conversation is open folds its checklist away, so a scenario that
 * reads the recorded rows opens it first, exactly as a reader would.
 */
async function expandChecklist() {
  if ((await checklist().getAttribute("data-open")) === "false")
    await checklist().locator('[data-slot="todo-checklist-toggle"]').click()
  await expect(checklist()).toHaveAttribute("data-open", "true")
}

const text = (message: SessionMessageView) =>
  message.text ??
  (message.content ?? []).flatMap((part) => (part.type === "text" && part.text ? [part.text] : [])).join("\n")

/** The durable plans of one conversation, as the checklist reads them. */
async function plans(sessionID: string) {
  const reply = await harness.client().get(`/api/experimental/session/${sessionID}/task-plans`)
  const body = reply.body as
    | {
        readonly plans?: ReadonlyArray<{
          readonly id: string
          readonly tasks: ReadonlyArray<{
            readonly id: string
            readonly description: string
            readonly status: string
            readonly startedAt?: number
            readonly completedAt?: number
          }>
        }>
      }
    | undefined
  return body?.plans ?? []
}

const completedCount = (tasks: ReadonlyArray<{ readonly status: string }>) =>
  tasks.filter((task) => task.status === "completed").length

test("TODO-E2E-01 a complex request generates one automatic checklist", async () => {
  project = await createProject("Todo")
  provider.setChat("Checklist recorded.")
  planSession = await harness.ask(project, employeeRequest)

  await expect(checklist()).toBeVisible({ timeout: 120_000 })
  // The fixture answers immediately, so a four-task plan can settle before this line runs. A
  // completed checklist folds itself away; expand it to inspect the rows the plan recorded.
  const settled = (await checklist().getAttribute("data-open")) === "false"
  if (settled) await expandChecklist()
  await expect(checklist().locator('[data-slot="todo-checklist-title"]')).toHaveText("To-Do Checklist")
  await expect(rows()).toHaveCount(4)
  await expect(rows().nth(0)).toContainText("Scaffold the Spring Boot 3 project on Java 17")
  await expect(rows().nth(2)).toContainText("Add MockMvc integration tests for the endpoints")

  // The footer explains the panel once, not once per task.
  await expect(checklist().locator('[data-slot="todo-checklist-footer"]')).toHaveText(
    /tracks the current work and updates automatically/i,
  )
  await expect(checklist().locator('[data-slot="todo-checklist-footer"]')).toHaveCount(1)

  // The tasks came from the model's proposal, so the request was not split by the fallback.
  expect(provider.requests.some((request) => request.proposal)).toBe(true)

  // Exactly one durable plan for this request, and only one presentation of it.
  expect(await plans(planSession)).toHaveLength(1)
  await expect(checklist()).toHaveCount(1)
  await expect(advancedPanel()).toHaveCount(0)
  await revealChecklist()
  await harness.capture("todo-01-generated-dark")
  // Leave the next scenario the folded state it documents.
  if (settled) await checklist().locator('[data-slot="todo-checklist-toggle"]').click()
})

test("TODO-E2E-10 the checklist stays inside the assistant turn below its reply", async () => {
  const inlineProject = await createProject("Todo inline")
  provider.setChat("Inline checklist recorded.")
  await harness.ask(inlineProject, employeeRequest)
  await expect(checklist()).toBeVisible({ timeout: 120_000 })
  await revealChecklist()
  const turn = page().locator('[data-timeline-row="AssistantPart"]').filter({ has: checklist() })
  await expect(turn).toHaveCount(1)
  await expect(checklist()).toBeVisible()

  // The panel is part of the reply, not a footer row pinned to the bottom of the timeline.
  const inFooter = await checklist().evaluate(
    (element) => element.closest('[data-timeline-row="bottom-spacer"]') !== null,
  )
  expect(inFooter).toBe(false)

  const reply = turn.locator("p").filter({ hasText: "Inline checklist recorded." }).first()
  await expect(reply).toBeVisible()
  const replyBox = await reply.boundingBox()
  const checklistBox = await checklist().boundingBox()
  expect(replyBox).not.toBeNull()
  expect(checklistBox).not.toBeNull()
  const gap = checklistBox!.y - (replyBox!.y + replyBox!.height)
  expect(gap).toBeGreaterThanOrEqual(0)
  expect(gap, `checklist gap was ${gap}px`).toBeLessThan(48)

  await harness.capture("todo-10-inline-checklist")
})

test("TODO-E2E-02 the checklist reports persisted progress and collapses", async () => {
  const [plan] = await plans(planSession)
  expect(plan).toBeTruthy()
  const tasks = plan!.tasks
  const percent = Math.round((completedCount(tasks) / tasks.length) * 100)

  // Finished work folded itself away when it settled in the previous scenario.
  await expect(checklist()).toHaveAttribute("data-open", "false")
  await expandChecklist()
  await expect(rows()).toHaveCount(tasks.length)

  await expect(checklist().locator('[data-slot="todo-checklist-count"]')).toHaveText(
    `${completedCount(tasks)} of ${tasks.length} completed`,
  )
  await expect(checklist().locator('[data-slot="todo-checklist-percent"]')).toHaveText(`${percent}%`)

  const bar = checklist().locator('[data-slot="todo-checklist-progress"]')
  await expect(bar).toHaveAttribute("aria-valuemax", String(tasks.length))
  await expect(bar).toHaveAttribute("aria-valuenow", String(completedCount(tasks)))
  await expect(bar).toHaveAttribute("aria-valuetext", `${completedCount(tasks)} of ${tasks.length} completed`)

  // Every row shows the status the store recorded, never a client-side guess.
  for (const [index, task] of tasks.entries()) {
    await expect(rows().nth(index)).toHaveAttribute("data-status", task.status)
  }

  // A timestamp appears only where the plan recorded one.
  for (const [index, task] of tasks.entries()) {
    const time = rows().nth(index).locator('[data-slot="todo-checklist-time"]')
    const recorded = task.status === "running" ? task.startedAt !== undefined : task.completedAt !== undefined
    await expect(time).toHaveCount(recorded ? 1 : 0)
  }

  // Collapsing keeps the header information and the progress a reader watches.
  await checklist().locator('[data-slot="todo-checklist-toggle"]').click()
  await expect(checklist()).toHaveAttribute("data-open", "false")
  await expect(rows()).toHaveCount(0)
  await expect(checklist().locator('[data-slot="todo-checklist-count"]')).toBeVisible()
  await expect(bar).toBeVisible()
  await expect(checklist().locator('[data-slot="todo-checklist-percent"]')).toBeVisible()

  const overall = checklist().locator('[data-slot="todo-checklist-overall"]')
  await expect(overall).toBeVisible()
  // Every task finishing is not verification: the durable report decides the headline.
  await expect(overall).toHaveText(/verification/i)
  await expect(overall).toHaveAttribute("data-tone", /warning|danger/)
  await revealChecklist()
  await harness.capture("todo-02-collapsed-dark")

  // Expanding restores the rows without changing any of them.
  await checklist().locator('[data-slot="todo-checklist-toggle"]').click()
  await expect(checklist()).toHaveAttribute("data-open", "true")
  await expect(rows()).toHaveCount(tasks.length)
  await expect(checklist().locator('[data-slot="todo-checklist-overall"]')).toHaveCount(0)
})

test("TODO-E2E-03 the checklist is read-only and does not duplicate the plan", async () => {
  for (const control of ["Add", "Pause", "Resume", "Skip", "Cancel", "Edit", "Retry", "Run", "Mark complete"]) {
    await expect(checklist().getByRole("button", { name: control, exact: true })).toHaveCount(0)
  }
  await expect(checklist().locator('input[type="checkbox"]')).toHaveCount(0)
  await expect(checklist().getByRole("checkbox")).toHaveCount(0)

  // The plan is not repeated in the transcript, as a tag or as a Markdown checklist.
  const body = await page().locator("body").innerText()
  expect(body).not.toContain("<task-plan")
  expect(body).not.toMatch(/(^|\n)\s*[-*]\s*\[[ xX]\]/)

  const messages = await harness.messages(planSession)
  expect(messages.filter((message) => text(message).includes("- [ ]"))).toHaveLength(0)

  // Advanced details stay out of the way until they are asked for.
  await expect(advancedPanel()).toHaveCount(0)
  await expect(advancedToggle()).toHaveText("Advanced plan details")
  await advancedToggle().click()
  await expect(advancedToggle()).toHaveAttribute("aria-expanded", "true")
  await expect(advancedPanel()).toBeVisible()
  await expect(advancedPanel().locator('[data-slot="task-panel-title"]')).toHaveText("Implementation Plan")
  await assertNoRunningControls()
  await harness.capture("todo-03-advanced-dark")

  await advancedToggle().click()
  await expect(advancedPanel()).toHaveCount(0)
  await expect(advancedToggle()).toHaveAttribute("aria-expanded", "false")
})

/** The advanced panel is a read-only projection too, so no execution control appears there. */
async function assertNoRunningControls() {
  for (const control of ["Retry", "Run", "Mark complete"]) {
    await expect(advancedPanel().getByRole("button", { name: control, exact: true })).toHaveCount(0)
  }
}

test("TODO-E2E-04 a task expands into the details the plan recorded", async () => {
  const [plan] = await plans(planSession)
  const first = rows().first()
  const description = plan!.tasks[0]!.description

  await first.locator('[data-slot="todo-checklist-task"]').click()
  await expect(first.locator('[data-slot="todo-checklist-task"]')).toHaveAttribute("aria-expanded", "true")
  await expect(first.locator('[data-slot="todo-checklist-detail"]')).toBeVisible()
  await expect(first.locator('[data-slot="todo-checklist-objective"]')).not.toHaveText("")
  // The expanded row never shows a placeholder it invented.
  await expect(first.locator('[data-slot="todo-checklist-detail"]')).not.toContainText("undefined")
  await expect(first.locator('[data-slot="todo-checklist-detail"]')).not.toContainText("Invalid Date")
  expect(description.length).toBeGreaterThan(0)
  await harness.capture("todo-04-task-details-dark")

  await first.locator('[data-slot="todo-checklist-task"]').click()
  await expect(first.locator('[data-slot="todo-checklist-detail"]')).toHaveCount(0)
})

test("TODO-E2E-05 a simple question produces no checklist", async () => {
  provider.setChat("Injected through the application context.")
  questionSession = await harness.ask(project, question)

  await expect(checklist()).toHaveCount(0)
  expect(await plans(questionSession)).toHaveLength(0)
  // The deterministic gate decides, so the provider was never asked to decompose the question.
  const proposals = provider.requests.filter((request) => request.proposal)
  expect(proposals.some((request) => JSON.stringify(request.body).includes(question))).toBe(false)
})

test("TODO-E2E-06 checklists stay in their own conversation", async () => {
  const planTitle = await harness.title(planSession)
  const questionTitle = await harness.title(questionSession)

  await harness.openConversation(questionTitle, questionSession)
  await expect(checklist()).toHaveCount(0)

  await harness.openConversation(planTitle, planSession)
  await expect(checklist()).toBeVisible({ timeout: 60_000 })
  await expandChecklist()
  await expect(rows()).toHaveCount(4)
  // Reopening the conversation did not create a second plan for the same request.
  expect(await plans(planSession)).toHaveLength(1)
})

test("TODO-E2E-07 the checklist is restored after an application restart", async () => {
  const before = (await plans(planSession))[0]
  expect(before).toBeTruthy()
  const title = await harness.title(planSession)

  await harness.restart()
  await harness.openConversation(title, planSession)

  await expect(checklist()).toBeVisible({ timeout: 120_000 })
  await expandChecklist()
  await expect(rows()).toHaveCount(before!.tasks.length)
  const after = (await plans(planSession))[0]
  expect(after?.id).toBe(before!.id)
  expect(after?.tasks.map((task) => `${task.id}:${task.status}`)).toEqual(
    before!.tasks.map((task) => `${task.id}:${task.status}`),
  )
  await expect(checklist().locator('[data-slot="todo-checklist-progress"]')).toHaveAttribute(
    "aria-valuenow",
    String(completedCount(before!.tasks)),
  )

  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
  await expect(checklist()).toBeVisible()
  await revealChecklist()
  await harness.capture("todo-05-restored-light")

  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await expect(checklist()).toBeVisible()
  await revealChecklist()
  await harness.capture("todo-06-restored-dark")
  expect(harness.logs.filter((log) => log.startsWith("[pageerror]"))).toEqual([])
})

test("TODO-E2E-08 the checklist stays usable in a narrow window", async () => {
  await page().setViewportSize({ width: 520, height: 780 })
  await expect(checklist()).toBeVisible()
  await expandChecklist()
  await expect(checklist().locator('[data-slot="todo-checklist-percent"]')).toBeVisible()
  await expect(checklist().locator('[data-slot="todo-checklist-progress"]')).toBeVisible()
  await expect(checklist().locator('[data-slot="todo-checklist-toggle"]')).toBeVisible()
  await expect(rows().first().locator('[data-slot="todo-checklist-badge"]')).toBeVisible()
  await expect(rows().first().locator('[data-slot="todo-checklist-time"]')).toBeVisible()

  const overflow = await checklist().evaluate((element) => ({
    scroll: element.scrollWidth,
    client: element.clientWidth,
  }))
  expect(overflow.scroll).toBeLessThanOrEqual(overflow.client + 1)
  await revealChecklist()
  await harness.capture("todo-07-narrow-dark")
  await page().setViewportSize({ width: 1280, height: 860 })
})

test("TODO-E2E-09 returning to the window re-reads persisted plan state", async () => {
  await harness.openConversation(await harness.title(planSession), planSession)
  await expandChecklist()
  await expect(rows()).toHaveCount(4)

  const reads: string[] = []
  page().on("request", (request) => {
    if (request.url().includes("/task-plans")) reads.push(request.url())
  })

  // The renderer was away long enough that a plan event could have been missed.
  await page().waitForTimeout(1_200)
  await page().evaluate(() => window.dispatchEvent(new Event("focus")))

  await expect.poll(() => reads.length, { timeout: 30_000 }).toBeGreaterThan(0)
  // The catch-up replaced the checklist with the authoritative snapshot, without duplicating it.
  await expect(checklist()).toHaveCount(1)
  await expect(rows()).toHaveCount(4)
})
