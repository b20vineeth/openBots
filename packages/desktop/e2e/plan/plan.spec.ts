import { expect, test } from "@playwright/test"
import path from "node:path"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness, type SessionMessageView } from "../quote/harness"

/**
 * Automatic task plans in the real Electron application.
 *
 * Every scenario launches the production renderer and backend, types into the production composer,
 * reads the production API, and inspects what the backend sent to the model. Only the model is
 * scripted, with the deterministic Java 17 Employee REST API request as the scenario.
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
const panel = () => page().locator('[data-component="task-panel"]')
const items = () => panel().locator('[data-slot="task-panel-item"]')

/**
 * Brings the panel into view. The timeline re-renders as plan events arrive, so scrolling through
 * the DOM avoids a locator that a re-render can detach mid-action.
 */
async function revealPlan() {
  await page().evaluate(() => {
    document.querySelector('[data-component="task-panel"]')?.scrollIntoView({ block: "end" })
  })
}

const text = (message: SessionMessageView) =>
  message.text ??
  (message.content ?? []).flatMap((part) => (part.type === "text" && part.text ? [part.text] : [])).join("\n")

/** The durable plans of one conversation, as the implementation panel reads them. */
async function plans(sessionID: string) {
  const reply = await harness.client().get(`/api/experimental/session/${sessionID}/task-plans`)
  const body = reply.body as
    | {
        readonly plans?: ReadonlyArray<{
          readonly id: string
          readonly tasks: ReadonlyArray<{ readonly id: string; readonly description: string; readonly status: string }>
        }>
      }
    | undefined
  return body?.plans ?? []
}

test("PLAN-E2E-01 an Employee API request produces one model-assisted plan", async () => {
  project = `Plan ${++sequence}`
  await harness.createProject(project)
  provider.setChat("Plan recorded.")
  planSession = await harness.ask(project, employeeRequest)

  await expect(panel()).toBeVisible({ timeout: 120_000 })
  await expect(panel()).toHaveAttribute("data-open", "true")
  await expect(panel().locator('[data-slot="task-panel-title"]')).toHaveText("Implementation Plan")
  await expect(items()).toHaveCount(4)
  await expect(items().nth(0)).toContainText("Scaffold the Spring Boot 3 project on Java 17")
  await expect(items().nth(2)).toContainText("Add MockMvc integration tests for the endpoints")

  // The tasks came from the model's proposal, so the request was not split by the fallback.
  expect(provider.requests.some((request) => request.proposal)).toBe(true)

  // Exactly one durable plan for this request, stored before any task ran.
  expect(await plans(planSession)).toHaveLength(1)
  await revealPlan()
  await harness.capture("plan-01-generated-dark")
})

test("PLAN-E2E-02 the panel reports the persisted task state", async () => {
  const [plan] = await plans(planSession)
  expect(plan).toBeTruthy()
  const completed = plan!.tasks.filter((task) => task.status === "completed").length
  const bar = panel().locator('[data-slot="task-panel-bar"]')

  await expect(bar).toHaveAttribute("aria-valuemax", String(plan!.tasks.length))
  await expect(bar).toHaveAttribute("aria-valuenow", String(completed))
  await expect(bar).toHaveAttribute(
    "aria-valuetext",
    `${completed} of ${plan!.tasks.length} tasks completed`,
  )
  await expect(panel().locator('[data-slot="task-panel-count"]')).toHaveText(
    `${completed} of ${plan!.tasks.length} tasks`,
  )

  // Every rendered task shows the status the store recorded, not a client-side guess.
  for (const [index, task] of plan!.tasks.entries()) {
    await expect(items().nth(index)).toHaveAttribute("data-status", task.status)
  }

  // Every task finishing is not verification: the durable report decides the headline.
  const headline = panel().locator('[data-slot="task-panel-state"]')
  await expect(headline).not.toHaveText("Completed")
  await expect(headline).toHaveText(/verification/i)
  await expect(headline).toHaveAttribute("data-tone", /warning|danger/)
})

test("PLAN-E2E-03 the panel is read-only and no checklist duplicates the plan", async () => {
  // Execution controls belong to the task surface; this panel only reads persisted state.
  for (const control of ["Add", "Pause", "Resume", "Skip", "Cancel", "Edit", "Retry", "Run"]) {
    await expect(panel().getByRole("button", { name: control, exact: true })).toHaveCount(0)
  }

  // The plan is not repeated in the transcript, as a tag or as a Markdown checklist.
  const body = await page().locator("body").innerText()
  expect(body).not.toContain("<task-plan")
  expect(body).not.toMatch(/(^|\n)\s*[-*]\s*\[[ xX]\]/)

  const messages = await harness.messages(planSession)
  expect(messages.filter((message) => text(message).includes("- [ ]"))).toHaveLength(0)
})

test("PLAN-E2E-04 a question produces no plan", async () => {
  provider.setChat("Injected through the application context.")
  questionSession = await harness.ask(project, question)

  await expect(panel()).toHaveCount(0)
  expect(await plans(questionSession)).toHaveLength(0)
  // The deterministic gate decides, so the provider was never asked to decompose the question.
  expect(provider.requests.some((request) => request.proposal)).toBe(true)
  const proposals = provider.requests.filter((request) => request.proposal)
  expect(proposals.some((request) => JSON.stringify(request.body).includes(question))).toBe(false)
})

test("PLAN-E2E-05 plans stay in their own conversation", async () => {
  const planTitle = await harness.title(planSession)
  const questionTitle = await harness.title(questionSession)
  expect(planTitle.length).toBeGreaterThan(0)
  expect(questionTitle.length).toBeGreaterThan(0)

  await harness.openConversation(questionTitle)
  await expect(panel()).toHaveCount(0)

  await harness.openConversation(planTitle)
  await expect(panel()).toBeVisible({ timeout: 60_000 })
  await expect(items()).toHaveCount(4)
  // Reopening the conversation did not create a second plan for the same request.
  expect(await plans(planSession)).toHaveLength(1)
})

test("PLAN-E2E-06 the plan is recovered after an application restart", async () => {
  const before = (await plans(planSession))[0]
  expect(before).toBeTruthy()
  const title = await harness.title(planSession)

  await harness.restart()
  await harness.openConversation(title)

  await expect(panel()).toBeVisible({ timeout: 120_000 })
  await expect(items()).toHaveCount(before!.tasks.length)
  const after = (await plans(planSession))[0]
  expect(after?.id).toBe(before!.id)
  expect(after?.tasks.map((task) => `${task.id}:${task.status}`)).toEqual(
    before!.tasks.map((task) => `${task.id}:${task.status}`),
  )
  await expect(panel().locator('[data-slot="task-panel-bar"]')).toHaveAttribute(
    "aria-valuenow",
    String(before!.tasks.filter((task) => task.status === "completed").length),
  )

  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
  await expect(panel()).toBeVisible()
  await revealPlan()
  await harness.capture("plan-06-restored-light")

  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await expect(panel()).toBeVisible()
  await revealPlan()
  await harness.capture("plan-06-restored-dark")
  expect(harness.logs.filter((log) => log.startsWith("[pageerror]"))).toEqual([])
})

test("PLAN-E2E-07 returning to the window re-reads persisted plan state", async () => {
  await harness.openConversation(await harness.title(planSession))
  await expect(items()).toHaveCount(4)

  const reads: string[] = []
  page().on("request", (request) => {
    if (request.url().includes("/task-plans")) reads.push(request.url())
  })

  // The renderer was away long enough that a plan event could have been missed.
  await page().waitForTimeout(1_200)
  await page().evaluate(() => window.dispatchEvent(new Event("focus")))

  await expect.poll(() => reads.length, { timeout: 30_000 }).toBeGreaterThan(0)
  // The catch-up replaced the panel with the authoritative snapshot, without duplicating it.
  await expect(panel()).toHaveCount(1)
  await expect(items()).toHaveCount(4)
})

test("PLAN-E2E-08 rapid conversation switches never mix plans", async () => {
  const planTitle = await harness.title(planSession)
  const questionTitle = await harness.title(questionSession)

  for (let index = 0; index < 3; index++) {
    await harness.openConversation(questionTitle)
    await harness.openConversation(planTitle)
  }

  await expect(panel()).toBeVisible({ timeout: 60_000 })
  await expect(items()).toHaveCount(4)
  await expect(items().first()).toHaveAttribute("data-status", /pending|completed/)

  await harness.openConversation(questionTitle)
  await expect(panel()).toHaveCount(0)
})
