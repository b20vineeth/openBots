import { expect, test } from "@playwright/test"
import path from "node:path"
import { mkdir, writeFile } from "node:fs/promises"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"

/**
 * Unified execution visibility in the real Electron application.
 *
 * Each scenario drives the production renderer, composer, backend and real tools. Only the model is
 * scripted: the fixture answers with real OpenAI tool calls, so the application itself decides what
 * to run, what to record, and how each state is presented.
 */

const provider = createProviderFixture()
let harness: QuoteHarness
let sequence = 0
let project = ""
let questionSession = ""
let toolSession = ""
let planSession = ""
let failureSession = ""

const question = "What is dependency injection in Spring Boot?"
const answer = "Dependency injection is a container providing an object's dependencies at construction."
const employeeRequest =
  "Create a Spring Boot 3 Employee REST API on Java 17 with CRUD endpoints, add MockMvc integration tests, and update the README."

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
const quoteControl = () => page().locator('[data-component="selection-quote"] [data-slot="selection-quote-trigger"]')
const editor = () => page().locator('[data-component="composer-editor"]')

/** The tool parts the backend recorded for a conversation, with their real terminal state. */
async function toolParts(sessionID: string) {
  const messages = await harness.messages(sessionID)
  return messages.flatMap((message) =>
    (message.content ?? []).flatMap((part) => {
      const value = part as unknown as {
        type?: string
        t?: string
        name?: string
        state?: string | { status?: string; error?: { message?: string } }
      }
      const state = value.state
      const status = typeof state === "string" ? state : (state?.status ?? "")
      const error = typeof state === "object" && state ? (state.error?.message ?? "") : ""
      return value.type === "tool" || value.t === "tool"
        ? [{ name: value.name ?? "", status, error }]
        : []
    }),
  )
}

/** The prompt that created a conversation; the sidebar names the row after it. */
async function promptOf(sessionID: string) {
  const messages = await harness.messages(sessionID)
  return messages.find((message) => message.type === "user")?.text ?? ""
}

/**
 * While the turn is still running, ask the backend what it stored and what the DOM could see.
 *
 * A missing panel has two different causes — a plan that was never persisted, or a panel whose
 * lookup found nothing to render — and they need opposite fixes. This probe reads
 * `session.task.list` (the endpoint the panel itself calls) on every tick until a plan appears or
 * the turn settles, then counts the mount points beside it, so the failure names its side.
 */
async function probePlanStorage(sessionID: string) {
  const started = Date.now()
  let observed = await harness.taskPlans(sessionID)
  let firstPlanAt: number | undefined
  let lastWorkingAt: number | undefined

  while (Date.now() - started < 150_000) {
    if ((observed.snapshot?.plans.length ?? 0) > 0) {
      firstPlanAt ??= Date.now() - started
      break
    }

    if ((await page().locator('[data-component="session-working"]').count()) > 0) lastWorkingAt = Date.now() - started
    // Give the projection one tick after the turn settles before reading the final state.
    else if (lastWorkingAt !== undefined) break

    await new Promise((resolve) => setTimeout(resolve, 500))
    observed = await harness.taskPlans(sessionID)
  }

  // The plan being readable and the checklist being on screen are read at one instant, so the panel
  // gets the same few ticks the assertion below would give it before the DOM is counted.
  for (let tick = 0; tick < 20; tick++) {
    if ((await page().locator('[data-component="todo-checklist"]').count()) > 0) break
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  const plans = observed.snapshot?.plans ?? []
  const probe = {
    elapsedMs: Date.now() - started,
    firstPlanAtMs: firstPlanAt,
    turnStillWorkingAtMs: lastWorkingAt,
    httpStatus: observed.status,
    storedPlans: plans.length,
    storedStatuses: plans[0]?.tasks.map((task) => task.status) ?? [],
    // What the model was asked for, so "nothing stored" can be told from "never proposed".
    proposalRequests: provider.requests.filter((request) => request.proposal).length,
    analysisRequests: provider.requests.filter((request) => request.analysis).length,
    panelNodes: await page().locator('[data-component="task-panel"]').count(),
    checklistNodes: await page().locator('[data-component="todo-checklist"]').count(),
    workingNodes: await page().locator('[data-component="session-working"]').count(),
  }

  console.log(`[exec-c-storage] ${JSON.stringify(probe)}`)
  // A durable file beside the screenshots: the run's own output directory can be recreated per
  // attempt, and this is the evidence a later step needs.
  const evidence = path.join(import.meta.dirname, "artifacts", "exec-c-plan-storage.json")
  await mkdir(path.dirname(evidence), { recursive: true })
  await writeFile(evidence, JSON.stringify({ probe, snapshot: observed.snapshot, raw: observed.raw }, null, 2))

  return probe
}

async function reveal(selector: string) {
  await page().evaluate((selector) => {
    document.querySelector(selector)?.scrollIntoView({ block: "end" })
  }, selector)
}

test("EXEC-E2E-A a simple question streams an answer and creates no plan", async () => {
  project = `Execution ${++sequence}`
  await harness.createProject(project)
  provider.setChat(answer)
  questionSession = await harness.ask(project, question)

  await expect(page().locator("body")).toContainText(answer, { timeout: 60_000 })
  // The terminal state is visible: working clears and the composer can submit again.
  await expect(page().locator('[data-component="session-working"]')).toHaveCount(0, { timeout: 60_000 })
  await expect(page().locator('[data-action="composer-submit"]')).toHaveAttribute("aria-label", "Send", {
    timeout: 60_000,
  })
  // Ordinary prose stays prose: no plan, no synthetic tool rows.
  await expect(panel()).toHaveCount(0)
  await expect(page().locator('[data-kind="tool-error-card"]')).toHaveCount(0)
  const messages = await harness.messages(questionSession)
  expect(messages.filter((message) => message.type === "assistant").length).toBeGreaterThan(0)
  await harness.capture("exec-a-simple-question")
})

test("EXEC-E2E-B a skill review shows the real tool that ran", async () => {
  provider.setChat("Reviewed the skill.")
  provider.setScript([
    { toolCalls: [{ name: "shell", args: { command: "echo Java Code Reviewer" } }] },
  ])
  toolSession = await harness.ask(project, "Review the Java Code Reviewer skill.")
  await expect(page().locator("body")).toContainText("Reviewed the skill.", { timeout: 60_000 })

  // The backend recorded the tool it actually ran and its real terminal state.
  const shell = (await toolParts(toolSession)).find((part) => part.name === "shell")
  // The row is the tool the backend recorded, carrying its real terminal state.
  expect(shell?.status === "completed" || shell?.status === "error").toBe(true)
  // The activity is visible in the conversation, not only in the store.
  const row = page().locator('[data-component="tool-trigger"]').first()
  await expect(row).toBeVisible({ timeout: 60_000 })
  // A refused or failed tool carries its real reason; it is never reported as success.
  if (shell?.status === "error") expect((shell.error ?? "").length).toBeGreaterThan(0)
  await expect(panel()).toHaveCount(0)
  await reveal('[data-component="tool-trigger"]')
  await harness.capture("exec-b-tool-activity")
})

test("EXEC-E2E-C a complex request creates one structured plan", async () => {
  // Run alone, this scenario still needs a conversation to plan into; the serial suite shares one.
  if (project === "") {
    project = `Execution C ${++sequence}`
    await harness.createProject(project)
  }

  provider.setChat("Plan recorded.")
  // A plan turn ends in a plan, not an assistant text reply: the analysis is delegatable, so the
  // planner records the plan and dispatches its tasks (`plugin/planning.ts`). Settle on the prompt
  // being admitted, then assert the plan itself, which is what this scenario is about.
  planSession = await harness.prompt(project, employeeRequest)

  // Storage and rendering are separate facts: the probe records both, and the assertion below still
  // requires the panel itself, so this cannot pass on a plan that was stored but never shown.
  const probe = await probePlanStorage(planSession)

  if (probe.storedPlans === 0)
    console.log("[exec-c-storage] no plan reached the projection; the panel had nothing to find")
  else if (probe.checklistNodes === 0)
    console.log("[exec-c-storage] plan is stored and readable, but nothing on screen claimed it")
  else console.log("[exec-c-storage] the stored plan is on screen")

  // The plan reaching the conversation is the checklist a person reads first...
  const checklist = page().locator('[data-component="todo-checklist"]')
  await expect(checklist).toBeVisible({ timeout: 120_000 })
  await expect(checklist.locator('[data-slot="todo-checklist-item"]')).toHaveCount(4)
  // ...and its detailed panel opens on request, with the same four tasks.
  await page().locator('[data-slot="todo-checklist-advanced"]').first().click()
  await expect(panel()).toBeVisible()
  await expect(panel().locator('[data-slot="task-panel-item"]')).toHaveCount(4)
  // The proposal came from the model, not from the deterministic splitter.
  expect(provider.requests.some((request) => request.proposal)).toBe(true)
  await reveal('[data-component="task-panel"]')
  await harness.capture("exec-c-plan")
})

test("EXEC-E2E-D a failing tool shows its real error state", async () => {
  provider.setChat("The file is unavailable.")
  provider.setScript([
    {
      toolCalls: [
        { name: "read", args: { path: path.join(harness.backend.root, "does-not-exist", "SKILL.md") } },
      ],
    },
  ])
  failureSession = await harness.ask(project, "Open the missing Java Code Reviewer file.")

  // The backend recorded the failure with its real message; it is never reported as success.
  const failed = (await toolParts(failureSession)).find((part) => part.name === "read")
  expect(failed?.status).toBe("error")
  expect((failed?.error ?? "").length).toBeGreaterThan(0)
  await expect(page().locator("body")).toContainText("The file is unavailable.", { timeout: 60_000 })
  await harness.capture("exec-d-tool-failure")
})

test("EXEC-E2E-G activity and plans never leak between conversations", async () => {
  const questionTitle = await promptOf(questionSession)
  const toolTitle = await promptOf(toolSession)
  const failureTitle = await promptOf(failureSession)

  await harness.openConversation(questionTitle)
  await expect(panel()).toHaveCount(0)
  expect(await toolParts(questionSession)).toHaveLength(0)

  await harness.openConversation(toolTitle)
  await expect(page().locator('[data-component="tool-trigger"]').first()).toBeVisible({ timeout: 60_000 })
  expect((await toolParts(toolSession)).some((part) => part.name === "shell")).toBe(true)
  await expect(panel()).toHaveCount(0)

  // The recorded failure survived the conversation switch, in its own conversation only.
  await harness.openConversation(failureTitle)
  expect((await toolParts(failureSession)).find((part) => part.name === "read")?.status).toBe("error")
  expect((await toolParts(toolSession)).some((part) => part.name === "read")).toBe(false)
  await expect(panel()).toHaveCount(0)
  expect(await harness.title(planSession)).not.toBe(await harness.title(failureSession))
})

test("EXEC-E2E-H quote, toolbar and themes are unchanged", async () => {
  await harness.openConversation(await promptOf(toolSession))
  await expect(editor()).toBeVisible({ timeout: 60_000 })

  const message = page().locator('[data-quote-message-id]').last()
  await expect(message).toBeVisible({ timeout: 60_000 })
  const toolbar = message.locator('[data-component="conversation-message-actions"]')
  await expect(toolbar).toBeHidden()
  await message.hover()
  await expect(toolbar).toBeVisible()
  await expect(toolbar.getByRole("button")).toHaveCount(4)
  await expect(toolbar.getByRole("button", { name: /quote/i })).toHaveCount(0)

  // Selection is the only quote path. The span has to be text a person can actually see: the first
  // text node of a message can be whitespace, which the quote control rightly refuses.
  await page().evaluate(() => {
    const hosts = [...document.querySelectorAll('[data-quote-message-id]')]
    const host = hosts.at(-1)
    if (!host) throw new Error("no message anchor")
    const walker = document.createTreeWalker(host, NodeFilter.SHOW_TEXT)
    let node: Text | undefined
    for (let current = walker.nextNode(); current !== null; current = walker.nextNode())
      if ((current.textContent ?? "").trim().length > 0) {
        node = current as Text
        break
      }
    if (!node || !node.textContent) throw new Error("no visible text")
    const start = node.textContent.length - node.textContent.trimStart().length
    const range = document.createRange()
    range.setStart(node, start)
    range.setEnd(node, Math.min(start + 12, node.textContent.length))
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)
    document.dispatchEvent(new Event("selectionchange"))
  })
  await expect(quoteControl()).toBeVisible()

  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
  await expect(page().locator("html")).toHaveAttribute("data-color-scheme", "light")
  await harness.capture("exec-h-light")

  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await expect(page().locator("html")).toHaveAttribute("data-color-scheme", "dark")
  await harness.capture("exec-h-dark")
  expect(harness.logs.filter((log) => log.startsWith("[pageerror]"))).toEqual([])
})
