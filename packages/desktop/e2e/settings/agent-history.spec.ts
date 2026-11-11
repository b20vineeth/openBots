import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"
import { createProviderFixture } from "../support/provider-fixture"

/**
 * Agent execution history in the real desktop application.
 *
 * The isolated backend runs a real session through the production execution path. Only the model is
 * a deterministic OpenAI-compatible fixture, so the test proves the record was produced by a run
 * rather than inserted into the database. The same record must remain visible after a restart.
 */
const main = path.join(import.meta.dirname, "..", "..", "out", "main", "index.js")

const bundledCli = path.join(
  import.meta.dirname,
  "..",
  "..",
  "resources",
  process.platform === "win32" ? "openbots-cli.exe" : "openbots-cli",
)
const cliDev = existsSync(bundledCli)
  ? undefined
  : (process.env.openbots_DESKTOP_CLI_DEV ?? path.join(import.meta.dirname, "..", "..", "..", "cli"))

const artifacts = path.join(import.meta.dirname, "artifacts")
const agentID = "history-runner"
const sessionTitle = "History run"

let app: ElectronApplication | undefined
let page!: Page
let backend!: ReturnType<typeof createIsolatedBackend>
let provider!: ReturnType<typeof createProviderFixture>

const settings = () => page.locator(".settings-screen")
const navItem = (name: string) => settings().locator(".settings-nav").getByRole("tab", { name, exact: true })
const agentRow = (name: string) =>
  page.locator('[data-slot="agent-row"]').filter({ has: page.getByText(name, { exact: true }) })

async function applicationWindow() {
  return app?.windows().find((window) => window.url().startsWith("oc://"))
}

async function launch() {
  app = await electron.launch({
    executablePath: electronPath as unknown as string,
    args: [main, ...backend.args],
    env: backend.env,
    timeout: 60_000,
  })

  await expect.poll(applicationWindow, { timeout: 90_000 }).toBeTruthy()
  page = (await applicationWindow())!
  await page.bringToFront()
  await expect(page.locator('[data-slot="titlebar-v2"]')).toBeVisible({ timeout: 90_000 })
  await backend.capture()
}

async function openSettings() {
  await expect(async () => {
    await page.keyboard.press("Control+,")
    await expect(settings()).toBeVisible({ timeout: 2_000 })
  }).toPass({ timeout: 90_000 })
}

async function openAgents() {
  if (!(await settings().isVisible())) await openSettings()
  await expect(navItem("Agents")).toBeEnabled()
  await navItem("Agents").click()
  await expect(navItem("Agents")).toHaveAttribute("aria-selected", "true")
  await expect(page.getByRole("heading", { name: "Agents", exact: true })).toBeVisible()
}

function client() {
  const registration = JSON.parse(readFileSync(backend.stateFile, "utf8")) as {
    readonly url: string
    readonly password?: string
  }
  const authorization = registration.password
    ? `Basic ${Buffer.from(`openbots:${registration.password}`).toString("base64")}`
    : undefined
  const endpoint = new URL(registration.url)
  if (endpoint.hostname === "0.0.0.0") endpoint.hostname = "127.0.0.1"

  const call = async (method: string, route: string, body?: unknown) => {
    const response = await fetch(endpoint.origin + route, {
      method,
      headers: {
        ...(authorization === undefined ? {} : { authorization }),
        ...(body === undefined ? {} : { "content-type": "application/json" }),
      },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })
    return { status: response.status, body: (await response.json().catch(() => undefined)) as unknown }
  }

  return {
    get: (route: string) => call("GET", route),
    post: (route: string, body: unknown) => call("POST", route, body),
  }
}

async function runSession() {
  const api = client()
  const createdAgent = await api.post("/api/agent", {
    id: agentID,
    scope: "global",
    mode: "primary",
    description: "Runs recorded history checks.",
    steps: 3,
    routing: { mode: "preferred", preferred: { providerID: "fixture", id: "fixture-1" } },
  })
  expect(createdAgent.status).toBe(200)

  const created = await api.post("/api/session", {
    title: sessionTitle,
    agent: agentID,
    model: { providerID: "fixture", id: "fixture-1" },
    location: { directory: backend.home },
  })
  expect(created.status).toBe(200)
  const sessionID = (created.body as { data?: { id?: string } } | undefined)?.data?.id
  expect(typeof sessionID).toBe("string")
  if (sessionID === undefined) throw new Error("The backend did not return a session id")

  const prompt = await api.post(
    `/api/session/${sessionID}/prompt?location[directory]=${encodeURIComponent(backend.home)}`,
    { text: "Record this run for the agent history." },
  )
  expect(prompt.status).toBe(200)

  // The record exists only after the production runner settles the turn, so wait for its outcome.
  await expect
    .poll(
      async () => {
        const reply = await api.get(`/api/session/${sessionID}?location[directory]=${encodeURIComponent(backend.home)}`)
        return (reply.body as { data?: { outcome?: string } } | undefined)?.data?.outcome
      },
      { timeout: 120_000, intervals: [250, 500, 1_000] },
    )
    .toBe("succeeded")

  return sessionID
}

async function expectRecordedHistory() {
  await openAgents()
  const row = agentRow(agentID)
  await expect(row).toBeVisible({ timeout: 60_000 })
  await row.getByRole("button", { name: "History", exact: true }).click()

  const history = page.getByRole("dialog", { name: `${agentID} history`, exact: true })
  await expect(history).toBeVisible()
  await expect(history.getByText(sessionTitle, { exact: true })).toBeVisible({ timeout: 30_000 })
  await expect(history.getByText("succeeded", { exact: true })).toBeVisible()
  await page.screenshot({ path: path.join(artifacts, "agent-history-record.png") })
  await page.keyboard.press("Escape")
  await expect(history).toBeHidden()
}

test.describe.configure({ mode: "serial", timeout: 300_000 })

test.beforeAll(async () => {
  mkdirSync(artifacts, { recursive: true })
  provider = createProviderFixture()
  await provider.start()
  backend = createIsolatedBackend(cliDev, { fixture: { baseURL: provider.url() } })
  await backend.prepare()
  await launch()
})

test.afterAll(async () => {
  if (backend) await backend.dispose(app)
  provider?.stop()
})

test("records a real session against the selected agent and shows it in history", async () => {
  await runSession()
  await expectRecordedHistory()
})

test("keeps the recorded execution after an application restart", async () => {
  await backend.close(app)
  app = undefined
  await backend.prepare()
  await launch()
  await openSettings()
  await expectRecordedHistory()
  await page.screenshot({ path: path.join(artifacts, "agent-history-restarted.png") })
})
