import { expect, test } from "@playwright/test"
import {
  ambiguousAnalysis,
  clearAnalysis,
  conflictingAnalysis,
  createProviderFixture,
  duplicateAnalysis,
  multipleEssentialAnalysis,
  multiQuestionAnalysis,
  multiRequirementAnalysis,
  optionalAnalysis,
} from "../support/provider-fixture"
import { createRequirementHarness, type RequirementHarness } from "./harness"

/**
 * The complete OB-76 clarification surface, exercised in the real Electron application.
 *
 * Every scenario launches the production renderer and composer, reads the production API, and
 * observes the production task scheduler. Only the model is scripted. The suite is serial because
 * it owns one application, one profile, and one isolated backend.
 */

type View = {
  specID: string
  sessionID: string
  request: string
  version: number
  round: number
  state: string
  classification: string
  readiness: string
  objective: string
  executable: boolean
  functional: ReadonlyArray<{ id: string; statement: string; origin: string }>
  constraints: ReadonlyArray<{ kind: string; statement: string }>
  assumptions: ReadonlyArray<{ id: string; source: string; description: string; risk: string; validated: boolean }>
  criteria: ReadonlyArray<{ id: string; requirementID: string; given: string; when: string; then: string }>
  questions: ReadonlyArray<{
    id: string
    text: string
    essential: boolean
    choices: ReadonlyArray<{ value: string; label: string }>
  }>
  decisions: ReadonlyArray<{ questionID: string; answer: string }>
  reasons: ReadonlyArray<{ kind: string; detail: string }>
}

type Plan = {
  id: string
  request: string
  status: string
  tasks: ReadonlyArray<{
    id: string
    description: string
    agent: string
    status: string
    attempts: number
    acceptance?: string
  }>
}

let provider = createProviderFixture()
let harness: RequirementHarness
let sequence = 0

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createRequirementHarness(provider)
  await harness.launch()
})

test.afterAll(async () => {
  await harness?.close()
  provider?.stop()
})

const dock = () => harness.dock()

async function createProject(label: string) {
  const name = `${label} ${++sequence}`
  await harness.createProject(name)
  return name
}

async function requirement(sessionID: string) {
  const reply = await harness.client().get(`/api/session/${sessionID}/requirement`)
  return (reply.body as { data?: View | null } | undefined)?.data ?? null
}

/** Waits for the stored specification to satisfy a real property, then returns it. */
async function waitFor(sessionID: string, check: (view: View) => boolean, timeout = 120_000) {
  let value: View | null = null
  try {
    await expect
      .poll(
        async () => {
          value = await requirement(sessionID)
          return value !== null && check(value)
        },
        { timeout },
      )
      .toBe(true)
  } catch (error) {
    console.log(`[e2e-wait] session=${sessionID} route=${harness.sessionID()} view=${JSON.stringify(value)}`)
    throw error
  }
  return value!
}

async function plans(sessionID: string) {
  return (await harness.plans(sessionID)) as Plan[]
}

async function waitPlan(sessionID: string, check: (plans: Plan[]) => boolean, timeout = 240_000) {
  let value: Plan[] = []
  await expect
    .poll(
      async () => {
        value = await plans(sessionID)
        return check(value)
      },
      { timeout },
    )
    .toBe(true)
  return value
}

async function submitAnswers(sessionID: string) {
  const submit = dock().getByRole("button", { name: "Submit answers", exact: true })
  // A refresh can unmount the dock briefly, so absence alone is not proof that an answer was
  // recorded. Wait until this Session is executable or its visible submit button is ready.
  await expect
    .poll(
      async () => {
        if ((await requirement(sessionID))?.executable) return true
        return (await dock().count()) > 0 && (await submit.count()) > 0 && (await submit.isEnabled())
      },
      { timeout: 120_000 },
    )
    .toBe(true)
  if ((await requirement(sessionID))?.executable) return
  await submit.click()
  await waitFor(sessionID, (item) => item.executable)
  await expect(dock()).toHaveCount(0, { timeout: 120_000 })
}

async function answerByApi(sessionID: string, values: (question: View["questions"][number]) => string[]) {
  const view = await waitFor(sessionID, () => true)
  return harness.client().post(`/api/session/${sessionID}/requirement/answer`, {
    specID: view.specID,
    expectedVersion: view.version,
    answers: view.questions.map((question) => ({ questionID: question.id, values: values(question), skipped: false })),
  })
}

test("OB76-E2E-01 a clear request proceeds without clarification", async () => {
  const project = await createProject("Clear request")
  provider.setAnalysis(clearAnalysis("Create a payment API"))
  provider.setChat("Clear request recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")

  const view = await waitFor(sessionID, (item) => item.executable)
  expect(view).toMatchObject({ readiness: "READY", classification: "clear", request: "Create a payment API" })
  await expect.poll(() => provider.analysisCalls).toBeGreaterThan(0)
  await expect(dock()).toHaveCount(0)
  await harness.capture("ob76-01-clear-request")
})

test("OB76-E2E-02 an ambiguous request triggers clarification", async () => {
  const project = await createProject("Ambiguous request")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Ambiguous request recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")

  await expect(dock()).toBeVisible({ timeout: 120_000 })
  await expect(dock().getByText("Which payment provider should the API use?", { exact: true })).toBeVisible()
  await expect(dock().getByRole("button", { name: "Stripe", exact: true })).toBeVisible()
  const view = await waitFor(sessionID, (item) => !item.executable)
  expect(view).toMatchObject({ readiness: "CLARIFICATION_REQUIRED", state: "awaiting_user" })
  expect(view.questions).toHaveLength(1)
  await harness.capture("ob76-02-clarification")
})

test("OB76-E2E-03 a missing essential requirement blocks execution", async () => {
  const project = await createProject("Missing essential")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Missing essential recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  const view = await waitFor(sessionID, (item) => item.questions.length === 1)

  expect(view.questions[0]).toMatchObject({ essential: true, text: "Which payment provider should the API use?" })
  expect(view.readiness).toBe("CLARIFICATION_REQUIRED")
  await expect(dock().getByText("1 required answer still needed", { exact: true })).toBeVisible()
  await expect(dock().getByRole("button", { name: "Submit answers", exact: true })).toBeDisabled()
  await harness.capture("ob76-03-missing-essential")
})

test("OB76-E2E-04 conflicting requirements cannot be executed", async () => {
  const project = await createProject("Conflicting request")
  provider.setAnalysis(conflictingAnalysis("Create a payment API without changing any files"))
  provider.setChat("Conflicting request recorded.")

  const sessionID = await harness.ask(project, "Create a payment API without changing any files")
  const view = await waitFor(sessionID, (item) => item.constraints.length === 2)

  expect(view.executable).toBe(false)
  expect(view.constraints.map((constraint) => constraint.kind).toSorted()).toEqual(["modifies_files", "read_only"])
  expect(view.reasons).toContainEqual({
    kind: "conflict",
    detail: "The request requires both 'read_only' and 'modifies_files'.",
  })
  await expect(
    dock().getByText("The request requires both 'read_only' and 'modifies_files'.", { exact: true }),
  ).toBeVisible()
  expect(await plans(sessionID)).toHaveLength(0)
  await harness.capture("ob76-04-conflict")
})

test("OB76-E2E-05 multiple essential questions are all required", async () => {
  const project = await createProject("Multiple questions")
  provider.setAnalysis(multipleEssentialAnalysis("Create a payment API"))
  provider.setChat("Multiple questions recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  const view = await waitFor(sessionID, (item) => item.questions.length === 2)

  expect(view.questions.map((question) => question.text).toSorted()).toEqual(
    ["Which currency should payments use?", "Which payment provider should the API use?"].toSorted(),
  )
  await expect(dock().getByText("2 required answers still needed", { exact: true })).toBeVisible()
  await expect(dock().getByRole("button", { name: "Submit answers", exact: true })).toBeDisabled()

  await dock().getByRole("button", { name: "Stripe", exact: true }).click()
  await dock().getByRole("button", { name: "USD", exact: true }).click()
  await expect(dock().getByRole("button", { name: "Submit answers", exact: true })).toBeEnabled()
  await submitAnswers(sessionID)

  const answered = await waitFor(sessionID, (item) => item.executable)
  expect(answered.decisions.map((decision) => decision.answer).toSorted()).toEqual(["stripe", "usd"])
  await harness.capture("ob76-05-multiple-essential")
})

test("OB76-E2E-06 a suggested answer is selectable", async () => {
  const project = await createProject("Suggested answer")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Suggested answer recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  const choice = dock().getByRole("button", { name: "Stripe", exact: true })

  await expect(choice).toBeVisible()
  await choice.click()
  await expect(choice).toHaveAttribute("aria-pressed", "true")
  await submitAnswers(sessionID)

  const view = await waitFor(sessionID, (item) => item.executable)
  expect(view.decisions).toEqual([expect.objectContaining({ answer: "stripe" })])
  await harness.capture("ob76-06-suggested-answer")
})

test("OB76-E2E-07 a free-text answer is submitted", async () => {
  const project = await createProject("Free-text answer")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Free-text answer recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  await expect(dock()).toBeVisible({ timeout: 120_000 })
  await dock().getByPlaceholder("Or describe your answer").fill("Adyen")
  await submitAnswers(sessionID)

  const view = await waitFor(sessionID, (item) => item.executable)
  expect(view.decisions).toEqual([expect.objectContaining({ answer: "Adyen" })])
  await harness.capture("ob76-07-free-text")
})

test("OB76-E2E-08 an optional question can be skipped", async () => {
  const project = await createProject("Optional question")
  provider.setAnalysis(optionalAnalysis("Create a payment API"))
  provider.setChat("Optional question recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  const view = await waitFor(sessionID, (item) => item.questions.length === 2)
  const optional = view.questions.find((question) => !question.essential)!
  expect(optional.text).toBe("What should the endpoint be named?")
  expect(view.questions.filter((question) => question.essential)).toHaveLength(1)

  await dock().getByRole("button", { name: "Stripe", exact: true }).click()
  const row = dock().locator(`[data-question="${optional.id}"]`)
  await expect(row.getByText("(optional)", { exact: false })).toBeVisible()
  await row.getByRole("button", { name: "Skip", exact: true }).click()
  await expect(row.getByText("Skipped", { exact: true })).toBeVisible()
  await expect(dock().getByRole("button", { name: "Submit answers", exact: true })).toBeEnabled()
  await submitAnswers(sessionID)

  const answered = await waitFor(sessionID, (item) => item.executable)
  expect(answered.decisions).toEqual([expect.objectContaining({ answer: "stripe" })])
  expect(answered.decisions.some((decision) => decision.questionID === optional.id)).toBe(false)
  await harness.capture("ob76-08-optional-skip")
})

test("OB76-E2E-09 duplicate questions are deduplicated", async () => {
  const project = await createProject("Question dedupe")
  provider.setAnalysis(duplicateAnalysis("Create a payment API"))
  provider.setChat("Question dedupe recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  const view = await waitFor(sessionID, (item) => item.questions.length === 1)

  expect(view.questions).toHaveLength(1)
  await expect(dock().getByText("Which payment provider should the API use?", { exact: true })).toHaveCount(1)
  await harness.capture("ob76-09-dedupe")
})

test("OB76-E2E-10 the stored requirement specification is reviewable", async () => {
  const project = await createProject("Specification")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Specification recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  const view = await waitFor(sessionID, (item) => item.functional.length === 1)

  expect(view).toMatchObject({
    request: "Create a payment API",
    objective: "Create a payment API",
    version: 1,
    round: 1,
    classification: "missing_information",
  })
  expect(view.functional[0]!.statement).toBe("Create a payment API")
  expect(view.functional[0]!.id).toMatch(/^FR_/)
  expect(view.specID).toMatch(/^req_/)
  await harness.capture("ob76-10-specification")
})

test("OB76-E2E-11 acceptance criteria cover explicit requirements", async () => {
  const project = await createProject("Acceptance criteria")
  const request = "Create a payment API and add integration tests and update the README"
  provider.setAnalysis(multiRequirementAnalysis(request))
  provider.setChat("Acceptance criteria recorded.")

  const sessionID = await harness.ask(project, request)
  const view = await waitFor(sessionID, (item) => item.functional.length === 3)

  expect(view.criteria).toHaveLength(3)
  for (const functional of view.functional) {
    expect(view.criteria.some((criterion) => criterion.requirementID === functional.id)).toBe(true)
  }
  for (const criterion of view.criteria) {
    expect(criterion.id).toMatch(/^AC_/)
    expect(criterion.given.length).toBeGreaterThan(0)
    expect(criterion.when.length).toBeGreaterThan(0)
    expect(criterion.then.length).toBeGreaterThan(0)
  }
  await harness.capture("ob76-11-acceptance-criteria")
})

test("OB76-E2E-12 answering advances the requirement revision", async () => {
  const project = await createProject("Requirement revision")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Requirement revision recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  const first = await waitFor(sessionID, (item) => item.questions.length === 1)
  await dock().getByRole("button", { name: "Stripe", exact: true }).click()
  await submitAnswers(sessionID)

  const revised = await waitFor(sessionID, (item) => item.executable && item.version === 2)
  expect(revised.request).toBe("Create a payment API")
  expect(revised.decisions).toEqual([expect.objectContaining({ answer: "stripe" })])

  provider.setAnalysis(ambiguousAnalysis("Create a subscription API"))
  provider.setChat("Requirement revision recorded again.")
  await harness.submit("Create a subscription API")

  const next = await waitFor(sessionID, (item) => item.request === "Create a subscription API")
  expect(next.specID).not.toBe(first.specID)
  expect(next.version).toBe(1)
  await harness.capture("ob76-12-revision")
})

test("OB76-E2E-13 readiness gating withholds planning until answered", async () => {
  const project = await createProject("Readiness gating")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Readiness gating recorded.")
  const beforeRequests = provider.requests.length

  const sessionID = await harness.ask(project, "Create a payment API")
  const withheld = await waitFor(sessionID, (item) => item.questions.length === 1)
  expect(withheld.executable).toBe(false)
  expect(await plans(sessionID)).toHaveLength(0)

  // The reminder is model context, not a visible message, so assert what the model actually saw.
  const chatRequests = () => provider.requests.slice(beforeRequests).filter((request) => !request.analysis)
  await expect
    .poll(() => chatRequests().some((request) => JSON.stringify(request.body).includes("requirement-gate")), {
      timeout: 120_000,
    })
    .toBe(true)

  const messages = await harness.client().get(`/api/session/${sessionID}/message`)
  const before = (messages.body as { data?: ReadonlyArray<{ type: string }> }).data ?? []
  const beforeUsers = before.filter((message) => message.type === "user").length

  await dock().getByRole("button", { name: "Stripe", exact: true }).click()
  await submitAnswers(sessionID)
  await waitFor(sessionID, (item) => item.executable)

  const after = await harness.client().get(`/api/session/${sessionID}/message`)
  const afterUsers = (after.body as { data?: ReadonlyArray<{ type: string }> }).data?.filter(
    (message) => message.type === "user",
  ).length
  expect(afterUsers).toBe(beforeUsers)
  await harness.capture("ob76-13-gating")
})

test("OB76-E2E-14 automatic To-Do handoff schedules the plan", async () => {
  const project = await createProject("Automatic todo")
  const request = "Create a payment API and add integration tests and update the README"
  provider.setAnalysis(multiRequirementAnalysis(request))
  provider.setChat("Automatic todo recorded.")

  const sessionID = await harness.ask(project, request)
  await waitFor(sessionID, (item) => item.executable)

  const [plan] = await waitPlan(sessionID, (items) => items.some((item) => item.tasks.length >= 1))
  expect(plan!.request).toBe(request)
  expect(plan!.tasks.length).toBeGreaterThanOrEqual(1)
  expect(plan!.tasks.map((task) => task.agent)).toContain("general")
  await expect.poll(async () => (await plans(sessionID))[0]!.status, { timeout: 240_000 }).not.toBe("pending")
  await harness.capture("ob76-14-automatic-todo")
})

test("OB76-E2E-15 the task scheduler records attempts", async () => {
  const project = await createProject("Scheduler execution")
  const request = "Create a payment API and add integration tests and update the README"
  provider.setAnalysis(multiRequirementAnalysis(request))
  provider.setChat("Scheduler execution recorded.")

  const sessionID = await harness.ask(project, request)
  const [plan] = await waitPlan(sessionID, (items) => items.some((item) => item.status === "completed"))

  expect(plan!.tasks.some((task) => task.status === "completed")).toBe(true)
  const history = await harness.history(sessionID, plan!.id)
  expect(history.status).toBe(200)
  const body = history.body as { attempts?: ReadonlyArray<unknown> }
  expect(Array.isArray(body.attempts)).toBe(true)
  expect(body.attempts!.length).toBeGreaterThan(0)
  await harness.capture("ob76-15-scheduler")
})

test("OB76-E2E-16 answers do not grant execution permissions", async () => {
  const project = await createProject("Permission enforcement")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Permission enforcement recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  const before = await harness.client().get(`/api/session/${sessionID}`)
  const beforePermissions = (before.body as { data?: { permissions?: unknown } }).data?.permissions

  await dock().getByRole("button", { name: "Stripe", exact: true }).click()
  await submitAnswers(sessionID)
  const view = await waitFor(sessionID, (item) => item.executable)

  const after = await harness.client().get(`/api/session/${sessionID}`)
  const afterPermissions = (after.body as { data?: { permissions?: unknown } }).data?.permissions
  expect(afterPermissions).toEqual(beforePermissions)
  expect(JSON.stringify(view)).not.toContain("permission")
  await harness.capture("ob76-16-permissions")
})

test("OB76-E2E-17 provider failure falls back to a disclosed specification", async () => {
  const project = await createProject("Provider failure")
  provider.setAnalysis(clearAnalysis("Create a payment API"))
  provider.setChat("Provider failure recorded.")
  provider.invalidAnalysisNext(10)

  const sessionID = await harness.ask(project, "Create a payment API")
  const view = await waitFor(sessionID, (item) => item.executable)

  expect(view.readiness).toBe("READY_WITH_ASSUMPTIONS")
  expect(view.assumptions).toContainEqual(
    expect.objectContaining({ source: "unverified", validated: false }),
  )
  await expect(dock()).toHaveCount(0)
  await harness.capture("ob76-17-provider-failure")
})

test("OB76-E2E-18 cancelling a clarification stops the request", async () => {
  const project = await createProject("Cancellation")
  // Scenario 17 intentionally exhausts analysis retries; clear that fixture budget so this
  // scenario gets a real specification instead of inheriting the fallback path.
  provider.invalidAnalysisNext(0)
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Cancellation recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  await expect(dock()).toBeVisible({ timeout: 120_000 })
  await dock().getByRole("button", { name: "Cancel request", exact: true }).click()

  const view = await waitFor(sessionID, (item) => item.state === "cancelled")
  expect(view.executable).toBe(false)
  await expect(dock().getByText("This request was cancelled, so none of its work will run.", { exact: true })).toBeVisible()
  await expect(dock().getByRole("button", { name: "Submit answers", exact: true })).toBeDisabled()
  await harness.capture("ob76-18-cancellation")
})

test("OB76-E2E-19 a pending clarification survives a restart", async () => {
  const project = await createProject("Restart recovery")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Restart request recorded.")

  const sessionID = await harness.ask(project, "Create a payment API")
  const pending = await waitFor(sessionID, (item) => item.questions.length === 1)

  await harness.restart()
  await harness.openConversation("Restart request recorded.")
  await expect(dock()).toBeVisible({ timeout: 120_000 })
  await expect(dock().getByText("Which payment provider should the API use?", { exact: true })).toBeVisible()

  const restored = await waitFor(sessionID, (item) => item.specID === pending.specID)
  expect(restored.executable).toBe(false)
  await dock().getByRole("button", { name: "Stripe", exact: true }).click()
  await submitAnswers(sessionID)
  const answered = await waitFor(sessionID, (item) => item.executable)
  expect(answered.decisions).toEqual([expect.objectContaining({ answer: "stripe" })])
  await harness.capture("ob76-19-restart")
})

test("OB76-E2E-20 requirements are isolated across projects and sessions", async () => {
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Isolation recorded.")

  const firstProject = await createProject("Isolation first")
  const first = await harness.ask(firstProject, "Create a payment API")
  const secondProject = await createProject("Isolation second")
  const second = await harness.ask(secondProject, "Create a payment API")

  const firstView = await waitFor(first, (item) => item.questions.length === 1)
  const secondView = await waitFor(second, (item) => item.questions.length === 1)
  expect(firstView.specID).not.toBe(secondView.specID)

  await answerByApi(first, () => ["stripe"])
  await waitFor(first, (item) => item.executable)
  expect((await requirement(second))!.executable).toBe(false)

  const wrong = await harness.client().post(`/api/session/${second}/requirement/answer`, {
    specID: firstView.specID,
    expectedVersion: secondView.version,
    answers: secondView.questions.map((question) => ({ questionID: question.id, values: ["paypal"], skipped: false })),
  })
  expect(wrong.status).toBe(400)

  await answerByApi(second, () => ["paypal"])
  const answered = await waitFor(second, (item) => item.executable)
  expect(answered.decisions).toEqual([expect.objectContaining({ answer: "paypal" })])
  await harness.capture("ob76-20-isolation")
})

test("OB76-E2E-21 the clarification panel renders in the light theme", async () => {
  const project = await createProject("Light theme")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Light theme recorded.")

  await harness.ask(project, "Create a payment API")
  await expect(dock()).toBeVisible({ timeout: 120_000 })
  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()

  await expect(dock()).toBeVisible({ timeout: 120_000 })
  expect(await harness.page!.evaluate(() => document.documentElement.dataset.colorScheme)).toBe("light")
  await harness.capture("ob76-21-light-theme")
})

test("OB76-E2E-22 the clarification panel renders in the dark theme", async () => {
  const project = await createProject("Dark theme")
  provider.setAnalysis(ambiguousAnalysis("Create a payment API"))
  provider.setChat("Dark theme recorded.")

  await harness.ask(project, "Create a payment API")
  await expect(dock()).toBeVisible({ timeout: 120_000 })
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()

  await expect(dock()).toBeVisible({ timeout: 120_000 })
  expect(await harness.page!.evaluate(() => document.documentElement.dataset.colorScheme)).toBe("dark")
  await harness.capture("ob76-22-dark-theme")
})

test("OB76-E2E-23 requirements trace to their acceptance criteria and tasks", async () => {
  const project = await createProject("Traceability")
  const request = "Create a payment API and add integration tests and update the README"
  provider.setAnalysis(multiRequirementAnalysis(request))
  provider.setChat("Traceability recorded.")

  const sessionID = await harness.ask(project, request)
  const view = await waitFor(sessionID, (item) => item.executable && item.functional.length === 3)

  for (const functional of view.functional) {
    const criteria = view.criteria.filter((criterion) => criterion.requirementID === functional.id)
    expect(criteria.length).toBeGreaterThan(0)
    expect(new Set(criteria.map((criterion) => criterion.id)).size).toBe(criteria.length)
  }

  const [plan] = await waitPlan(sessionID, (items) => items.some((item) => item.tasks.length >= 1))
  for (const task of plan!.tasks) expect(task.acceptance?.length ?? 0).toBeGreaterThan(0)
  await harness.capture("ob76-23-traceability")
})

test("OB76-E2E-24 the full clarification-to-execution workflow completes", async () => {
  const project = await createProject("Full workflow")
  const request = "Create a payment API and add integration tests and update the README"
  provider.setAnalysis(multiQuestionAnalysis(request))
  provider.setChat("Full workflow recorded.")

  const sessionID = await harness.ask(project, request)
  await expect(dock()).toBeVisible({ timeout: 120_000 })
  await dock().getByRole("button", { name: "Stripe", exact: true }).click()
  await dock().getByRole("button", { name: "USD", exact: true }).click()
  await submitAnswers(sessionID)

  const view = await waitFor(sessionID, (item) => item.executable)
  expect(view.decisions).toHaveLength(2)
  expect(view.functional).toHaveLength(3)

  const [plan] = await waitPlan(
    sessionID,
    (items) => items.some((item) => item.status === "completed" && item.tasks.length >= 1),
  )
  expect(plan!.request).toBe(request)
  expect(plan!.tasks.every((task) => task.status === "completed")).toBe(true)
  // The durable plan completes before the dock's projection refreshes; wait for the rendered
  // completion count so the evidence image matches the assertion above.
  await expect(harness.page!.getByText(`${plan!.tasks.length}/${plan!.tasks.length} completed`)).toBeVisible({
    timeout: 120_000,
  })
  await harness.capture("ob76-24-full-workflow")
})
