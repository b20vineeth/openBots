import { expect, test } from "@playwright/test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"
import { createProviderFixture, type QuoteProvider } from "../support/quote-provider"

/**
 * Project activation in the real desktop application.
 *
 * The profile starts empty, then two real project folders are added. Only the model is a fixture, so the
 * activated project, the conversation a click creates and the reply it receives all come from the shipped
 * renderer and the production runner. The renderer routes in memory, so the conversation is observed through
 * the backend instead of `page.url()`.
 */
const artifacts = path.join(import.meta.dirname, "artifacts")
const first = "Activation QA"
const second = "Activation QA Two"
const firstRequest = "Activation check"
const secondRequest = "Second project check"

let provider: QuoteProvider
let harness: QuoteHarness
let firstSession = ""
let secondSession = ""

const page = () => harness.page!
const composer = () => page().locator('[data-component="composer-editor"]')
const landing = () => page().getByRole("heading", { name: "No project selected", exact: true })

type ProjectRecord = { readonly id: string; readonly name: string }

async function projectID(name: string) {
  const response = await harness.client().get("/api/project-v2")
  // SAFETY: the endpoint answers with a bare array of project records (or a wrapped one), and only the
  // two fields read here are used.
  const body = response.body as ReadonlyArray<ProjectRecord> | { data?: ReadonlyArray<ProjectRecord> } | undefined
  const projects = Array.isArray(body) ? body : (body?.data ?? [])
  const project = projects.find((item) => item.name === name)
  if (project === undefined) throw new Error(`The backend has no project named ${name}`)
  return project.id
}

/** Waits until the production runner has recorded the fixture's assistant reply. */
async function settle(sessionID: string) {
  await expect
    .poll(
      async () =>
        (await harness.messages(sessionID)).some(
          (message) => message.type === "assistant" && (message.text ?? "").includes(provider.reply),
        ),
      { timeout: 180_000 },
    )
    .toBe(true)
}

async function sessionProject(sessionID: string) {
  const response = await harness.client().get(`/api/session/${sessionID}`)
  // SAFETY: a session reply wraps one record, and a missing project association is the undefined result.
  const body = response.body as { data?: { projectV2ID?: string } } | undefined
  return body?.data?.projectV2ID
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

test("offers the project selection interface on first launch", async () => {
  await expect(landing()).toBeVisible({ timeout: 60_000 })
  await expect(composer()).toHaveCount(0)
  const sidebar = page().locator('[data-component="projects-sidebar"]')
  await expect(sidebar.getByRole("heading", { name: "No projects yet", exact: true })).toBeVisible()
  await expect(sidebar.getByRole("button", { name: "New Project", exact: true })).toBeVisible()
  await harness.capture("activation-empty")
})

test("activates an existing project, opens a conversation and mounts the composer", async () => {
  await harness.createProjectAt(first, mkdtempSync(path.join(tmpdir(), "openbots-activation-a-")))
  firstSession = await harness.openNewSession(first)

  await expect(composer()).toBeEditable({ timeout: 60_000 })
  await expect(landing()).toHaveCount(0)
  expect(await sessionProject(firstSession)).toBe(await projectID(first))
  await harness.capture("activation-composer")
})

test("submits a prompt through the controlled provider", async () => {
  await harness.type(firstRequest)
  await harness.send()

  await expect
    .poll(async () => (await harness.messages(firstSession)).some((message) => message.type === "user" && message.text === firstRequest), {
      timeout: 120_000,
    })
    .toBe(true)
  await settle(firstSession)
  await expect(page().getByText(firstRequest, { exact: true }).first()).toBeVisible({ timeout: 60_000 })
  await harness.capture("activation-message")
})

test("switches to a second project without leaking the previous conversation", async () => {
  await harness.createProjectAt(second, mkdtempSync(path.join(tmpdir(), "openbots-activation-b-")))
  secondSession = await harness.openNewSession(second)

  expect(secondSession).not.toBe(firstSession)
  expect(await sessionProject(secondSession)).toBe(await projectID(second))
  expect(await sessionProject(firstSession)).toBe(await projectID(first))
  // The new conversation is empty: the previous project's prompt stays in its own session, and the
  // sidebar may still list that session's title.
  await expect(page().locator('[data-component="user-message"]')).toHaveCount(0)

  await harness.type(secondRequest)
  await harness.send()
  await settle(secondSession)
  await harness.capture("activation-switch")
})

test("restores the last conversation after a restart", async () => {
  await harness.restart()

  await expect(composer()).toBeEditable({ timeout: 120_000 })
  await expect(page().getByText(secondRequest, { exact: true }).first()).toBeVisible({ timeout: 60_000 })
  await expect(landing()).toHaveCount(0)
  await harness.capture("activation-restart")
})
