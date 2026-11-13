import { _electron as electron, expect, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"
import type { ProviderFixture } from "../support/provider-fixture"

/**
 * The real Electron application for requirement-clarification scenarios.
 *
 * Each harness owns one throwaway profile, one isolated backend, and the deterministic provider the
 * profile's configuration names. Nothing reads the machine's own project, session, requirement or
 * credential state. Screenshots and renderer logs stay under `artifacts/` as evidence.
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

type Reply<T = unknown> = { readonly status: number; readonly body: T | undefined }

export function createRequirementHarness(provider: ProviderFixture) {
  const backend = createIsolatedBackend(cliDev, { fixture: { baseURL: provider.url() } })
  const logs: string[] = []
  let application: ElectronApplication | undefined
  let page: Page | undefined

  const window = () => application?.windows().find((candidate) => candidate.url().startsWith("oc://"))

  async function launch() {
    await backend.prepare()
    application = await electron.launch({
      executablePath: String(electronPath),
      args: [main, ...backend.args],
      env: backend.env,
      timeout: 60_000,
    })

    const collect = (candidate: Page) => {
      candidate.on("pageerror", (error) => logs.push(`[pageerror] ${error.message}`))
      candidate.on("console", (message) => {
        if (message.type() === "error") logs.push(`[console] ${message.text()}`)
      })
      candidate.on("close", () => logs.push(`[page] closed ${candidate.url()}`))
    }
    application.process().stderr?.on("data", (chunk) => logs.push(`[main] ${String(chunk).trim()}`))

    await expect.poll(window, { timeout: 180_000 }).toBeTruthy()
    page = window()!
    application.on("window", collect)
    application.windows().forEach(collect)
    await page.bringToFront()
    await expect(page.locator("body")).toContainText(/Projects|Welcome|Settings/, { timeout: 120_000 })
    await backend.capture()
  }

  /** The session ID in the real window's route, once a draft has become a session. */
  function sessionID() {
    return page?.url().match(/\/session\/([^/?#]+)/)?.[1]
  }

  /** Every session the isolated backend knows about, newest first. */
  async function sessionIDs() {
    const reply = await client().get("/api/session?limit=50")
    const body = reply.body as { data?: ReadonlyArray<{ id: string }> } | undefined
    return body?.data?.map((session) => session.id) ?? []
  }

  /** An authenticated client for the application's own backend, for setup and API assertions. */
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

    const call = async (method: string, route: string, body?: unknown): Promise<Reply> => {
      const response = await fetch(endpoint.origin + route, {
        method,
        headers: {
          ...(authorization === undefined ? {} : { authorization }),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })
      return {
        status: response.status,
        body: await response.json().catch(() => undefined),
      }
    }

    return {
      url: endpoint.origin,
      get: (route: string) => call("GET", route),
      post: (route: string, body: unknown) => call("POST", route, body),
    }
  }

  /** Creates a project through the application's own create control. */
  async function createProject(name: string) {
    const shell = page!
    try {
      await expect(async () => {
        // A populated sidebar opens the dialog from its header button; an empty one offers New Project.
        const header = shell.locator('[data-slot="sidebar-create-project"]')
        if (await header.isVisible().catch(() => false)) await header.click()
        else await shell.getByRole("button", { name: "New Project", exact: true }).click()
        await expect(shell.getByRole("dialog", { name: "Create Project" })).toBeVisible({ timeout: 2_000 })
      }).toPass({ timeout: 60_000 })
    } catch (error) {
      console.log(`[e2e-harness] create project failed\n${logs.join("\n")}`)
      throw error
    }

    const dialog = shell.getByRole("dialog", { name: "Create Project" })
    await expect(dialog).toBeVisible()
    await shell.getByLabel("Project name").fill(name)
    await dialog.getByRole("button", { name: "Create Project", exact: true }).click()
    await expect(dialog).toBeHidden()
  }

  /**
   * Opens the draft composer of a project and returns the session the new-chat action created.
   *
   * The action records the session before the composer appears, so the new ID is captured here
   * rather than after submitting the prompt.
   */
  async function openNewSession(project: string) {
    const shell = page!
    const row = shell.locator("[data-project-row]").filter({ hasText: project })

    // A project can be created while the sidebar is refreshing; if the insertion is missed, the
    // real renderer is reloaded and reads the project list again rather than waiting on a stale view.
    await row.waitFor({ state: "visible", timeout: 10_000 }).catch(async () => {
      await shell.reload()
      await expect(shell.locator("body")).toContainText(/Projects|Welcome|Settings/, { timeout: 120_000 })
    })
    await expect(row).toBeVisible({ timeout: 60_000 })
    const before = new Set(await sessionIDs())
    await row.getByRole("button", { name: `New chat in ${project}`, exact: true }).click()
    await expect(shell.locator('[data-component="composer-editor"]')).toBeVisible({ timeout: 60_000 })

    let created: string | undefined
    await expect
      .poll(
        async () => {
          created = (await sessionIDs()).find((id) => !before.has(id))
          return created
        },
        { timeout: 60_000 },
      )
      .toBeTruthy()
    // The session is recorded before the route changes. Waiting for the draft composer's welcome
    // screen is what proves the composer now belongs to the session just created, not the last one.
    await expect(shell.getByRole("heading", { name: "Welcome to OpenBots", exact: true })).toBeVisible({
      timeout: 60_000,
    })
    return created!
  }

  /** Types a request into the real composer and submits it once. */
  async function submit(request: string) {
    const shell = page!
    const editor = shell.locator('[data-component="composer-editor"]')

    await expect(editor).toBeVisible({ timeout: 60_000 })
    // The preparing composer hides model controls and discards its draft on replacement. Typing
    // only after the real composer exposes its loaded model keeps the prompt in the live store.
    await expect(shell.locator('[data-action="composer-model"]').first()).toBeVisible({ timeout: 120_000 })
    await editor.click()
    await shell.keyboard.type(request)
    await expect(editor).toHaveText(request)
    // A session that is still being prepared renders a draft-only composer whose Enter and Send are
    // no-ops. The real composer replaces it and adopts the draft, so wait for Send to become usable.
    const send = shell.getByRole("button", { name: "Send", exact: true })
    await expect(send).toBeEnabled({ timeout: 120_000 })
    await send.click()
    // Accepting the prompt clears the composer; the session then records the user message.
    try {
      await expect(editor).toHaveText("", { timeout: 120_000 })
    } catch (error) {
      console.log(`[e2e-harness] submit did not clear the composer\n${logs.join("\n")}`)
      throw error
    }
  }

  /** Opens a project and asks one request, returning the session that actually owns the prompt. */
  async function ask(project: string, request: string) {
    const before = new Set(await sessionIDs())
    const draft = await openNewSession(project)
    await submit(request)
    // A draft can be replaced when the first prompt is admitted, so the owner is the new session
    // whose transcript contains this exact prompt rather than whichever ID the draft started with.
    let owner = draft
    await expect
      .poll(
        async () => {
          for (const id of (await sessionIDs()).filter((candidate) => !before.has(candidate))) {
            const reply = await client().get(`/api/session/${id}/message`)
            const data = (reply.body as { data?: ReadonlyArray<{ type: string; text?: string }> }).data ?? []
            if (data.some((message) => message.type === "user" && message.text === request)) {
              owner = id
              return true
            }
          }
          return false
        },
        { timeout: 120_000 },
      )
      .toBe(true)
    return owner
  }

  /** Reopens a conversation by the title the sidebar gives it, as a person would after a restart. */
  async function openConversation(title: string) {
    const shell = page!
    const escaped = title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")
    const row = shell.getByRole("button", { name: new RegExp(`^${escaped}`) })

    await expect(row).toBeVisible({ timeout: 60_000 })
    await row.click()
    await expect(shell.locator('[data-component="composer-editor"]')).toBeVisible({ timeout: 60_000 })
  }

  /** Opens Settings and its Appearance page, where a person chooses the colour scheme. */
  async function openAppearance() {
    const shell = page!
    await shell.getByRole("button", { name: "Settings", exact: true }).click()
    await shell.getByRole("tab", { name: "Appearance", exact: true }).click()
    await expect(shell.locator('[data-scheme="light"]')).toBeVisible({ timeout: 30_000 })
  }

  /** Selects a colour scheme, and reports the theme the document actually applied. */
  async function selectScheme(scheme: "light" | "dark") {
    const shell = page!
    await shell.locator(`[data-scheme="${scheme}"]`).click()
    await expect.poll(() => shell.evaluate(() => document.documentElement.dataset.colorScheme)).toBe(scheme)
  }

  /** Leaves Settings for the conversation behind it. */
  async function closeSettings() {
    const shell = page!
    await shell.getByRole("button", { name: "Back to app", exact: true }).click()
    await expect(shell.locator('[data-component="composer-editor"]')).toBeVisible({ timeout: 60_000 })
  }

  /** The persisted task plans the scheduler exposed for one session. */
  async function plans(sessionID: string) {
    const reply = await client().get(`/api/experimental/session/${sessionID}/task-plans`)
    return (reply.body as { plans?: ReadonlyArray<unknown> } | undefined)?.plans ?? []
  }

  /** The durable attempt history of one plan. */
  async function history(sessionID: string, planID: string) {
    return client().get(`/api/experimental/session/${sessionID}/task-history?planID=${planID}`)
  }

  const dock = () => page!.locator('[data-component="session-requirement-dock"]')

  async function capture(name: string) {
    mkdirSync(artifacts, { recursive: true })
    const file = path.join(artifacts, `${name}.png`)
    await page!.screenshot({ path: file })
    return file
  }

  /** Restarts the application and its backend against the same profile, as a person would. */
  async function restart() {
    const current = application

    if (current !== undefined) await backend.close(current)
    application = undefined
    page = undefined
    await launch()
  }

  async function close() {
    const current = application
    application = undefined
    page = undefined
    await backend.dispose(current)
  }

  return {
    backend,
    provider,
    get app() {
      return application
    },
    get page() {
      return page
    },
    get logs() {
      return logs
    },
    launch,
    close,
    restart,
    sessionID,
    client,
    createProject,
    openNewSession,
    submit,
    ask,
    dock,
    capture,
    openConversation,
    openAppearance,
    selectScheme,
    closeSettings,
    plans,
    history,
  }
}

export type RequirementHarness = ReturnType<typeof createRequirementHarness>
