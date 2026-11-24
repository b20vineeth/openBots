import { _electron as electron, expect, test, type ElectronApplication, type Locator, type Page } from "@playwright/test"
import electronPath from "electron"
import { existsSync, mkdirSync, readFileSync } from "node:fs"
import path from "node:path"
import { createIsolatedBackend } from "../support/backend"
import { allowElectronSandbox } from "../support/electron-access"
import { captureEvidence, type Outcome, type Phase } from "../support/evidence"
import type { QuoteProvider } from "../support/quote-provider"

/**
 * The real Electron application for message-quote scenarios.
 *
 * Each harness owns a throwaway profile, one isolated backend and the deterministic provider the
 * profile's configuration names. Nothing reads the machine's own project, session or credential
 * state. Screenshots go to the run-scoped evidence tree; renderer errors stay with the harness.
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

function currentTest() {
  try {
    const info = test.info()

    return {
      testCaseID: info.title,
      feature: path.basename(path.dirname(info.file)),
      executionID: info.testId,
    }
  } catch {
    return { testCaseID: "application", feature: "application", executionID: "test-run" }
  }
}

type Reply<T = unknown> = { readonly status: number; readonly body: T | undefined }

export type SessionMessageView = {
  readonly id: string
  readonly type: string
  readonly text?: string
  readonly content?: ReadonlyArray<{ readonly type: string; readonly text?: string }>
  readonly quotes?: ReadonlyArray<{
    readonly sessionID: string
    readonly messageID: string
    readonly role: string
    readonly text: string
  }>
}

export function createQuoteHarness(provider: QuoteProvider, _options: { readonly artifacts?: string } = {}) {
  const backend = createIsolatedBackend(cliDev, { fixture: { baseURL: provider.url() } })
  const logs: string[] = []
  // The application's own output: the isolated backend is started by the app, so its Effect logs
  // (including a plan that could not be recorded) arrive on this process's streams and nowhere else.
  const output: string[] = []
  let application: ElectronApplication | undefined
  let page: Page | undefined

  const window = () => application?.windows().find((candidate) => candidate.url().startsWith("oc://"))

  async function launch() {
    await backend.prepare()
    allowElectronSandbox(path.dirname(String(electronPath)))
    application = await electron.launch({
      executablePath: String(electronPath),
      args: [main, ...backend.args],
      env: backend.env,
      timeout: 60_000,
    })

    const process_ = application.process()

    for (const stream of [process_.stdout, process_.stderr])
      stream?.on("data", (chunk: Buffer) => output.push(String(chunk)))

    const collect = (candidate: Page) => {
      candidate.on("pageerror", (error) => logs.push(`[pageerror] ${error.message}`))
      candidate.on("console", (message) => {
        if (message.type() === "error") logs.push(`[console] ${message.text()}`)
      })
    }

    await expect.poll(window, { timeout: 180_000 }).toBeTruthy()
    page = window()!
    application.on("window", collect)
    application.windows().forEach(collect)
    await page.bringToFront()
    // The titlebar is the shell every screen mounts inside, so it proves the renderer booted without
    // assuming which screen the profile lands on: an owned project opens its own conversation or
    // project screen, and an empty profile shows the selection state.
    await expect(page.locator('[data-slot="titlebar-v2"]')).toBeVisible({ timeout: 120_000 })
    await backend.capture()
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

    const call = async (method: string, route: string, body?: unknown): Promise<Reply> => {
      const response = await fetch(endpoint.origin + route, {
        method,
        headers: {
          ...(authorization === undefined ? {} : { authorization }),
          ...(body === undefined ? {} : { "content-type": "application/json" }),
        },
        ...(body === undefined ? {} : { body: JSON.stringify(body) }),
      })

      return { status: response.status, body: await response.json().catch(() => undefined) }
    }

    return {
      url: endpoint.origin,
      get: (route: string) => call("GET", route),
      post: (route: string, body: unknown) => call("POST", route, body),
    }
  }

  /** Every session the isolated backend knows about, newest first. */
  async function sessionIDs() {
    const reply = await client().get("/api/session?limit=50")
    const body = reply.body as { data?: ReadonlyArray<{ id: string }> } | undefined

    return body?.data?.map((session) => session.id) ?? []
  }

  async function messages(sessionID: string) {
    const reply = await client().get(`/api/session/${sessionID}/message`)
    const body = reply.body as { data?: ReadonlyArray<SessionMessageView> } | undefined

    // An assistant message keeps its prose in content parts, so every scenario that compares text
    // reads one normalized value; otherwise `text` is undefined for exactly those messages.
    return (body?.data ?? []).map((message) => ({ ...message, text: messageText(message) }))
  }

  /**
   * The plans the backend stored for a conversation, read through the endpoint the task panel and
   * the checklist both call. Tests use it to tell a plan that was never stored from a panel that
   * could not find one it could have rendered.
   */
  async function taskPlans(sessionID: string) {
    const reply = await client().get(`/api/experimental/session/${sessionID}/task-plans`)
    // `session.task.list` declares the snapshot itself as its success schema, while older endpoints
    // wrap theirs in `data`; read both so a parse miss cannot be mistaken for an empty plan list.
    const body = reply.body as TaskPlansSnapshot | { data?: TaskPlansSnapshot } | undefined
    const snapshot = body !== undefined && "plans" in body ? body : body?.data

    return { status: reply.status, snapshot, raw: reply.body }
  }

  /** The stored title the sidebar shows for a conversation. */
  async function title(sessionID: string) {
    const reply = await client().get(`/api/session/${sessionID}`)
    const body = reply.body as { data?: { title?: string } } | undefined

    return body?.data?.title ?? ""
  }

  async function createProject(name: string) {
    const shell = page!
    // An empty sidebar offers New Project; a populated one offers Create New Project in its header. Whichever this
    // profile shows has to be waited for: deciding from one look can catch the panel while it is still loading.
    await expect(async () => {
      const empty = shell.getByRole("button", { name: "New Project", exact: true })

      if (await empty.isVisible().catch(() => false)) await empty.click()
      else await shell.locator('[data-slot="sidebar-create-project"]').click({ timeout: 2_000 })
      await expect(shell.getByRole("dialog", { name: "Create Project" })).toBeVisible({ timeout: 2_000 })
    }).toPass({ timeout: 60_000 })
    const dialog = shell.getByRole("dialog", { name: "Create Project" })
    await expect(dialog).toBeVisible()
    await shell.getByLabel("Project name").fill(name)
    await dialog.getByRole("button", { name: "Create Project", exact: true }).click()
    await expect(dialog).toBeHidden()
  }

  /**
   * Creates a project with a real source folder before the UI reloads it. A session in a project
   * without a root falls back to the user's home, whose Git snapshot can take minutes to build.
   */
  async function createProjectAt(name: string, directory: string) {
    mkdirSync(directory, { recursive: true })
    const reply = await client().post("/api/project-v2", { name, roots: [directory], defaultRoot: directory })

    if (reply.status !== 200) throw new Error(`Could not create the fixture project: ${reply.status}`)
    await page!.reload()
    await expect(page!.locator('[data-slot="titlebar-v2"]')).toBeVisible({ timeout: 120_000 })

    return reply.body
  }

  /** Opens a project's draft composer and returns the session the new-chat action created. */
  async function openNewSession(project: string) {
    const shell = page!
    const row = shell.locator("[data-project-row]").filter({ hasText: project })

    await row.waitFor({ state: "visible", timeout: 10_000 }).catch(async () => {
      await shell.reload()
      await expect(shell.locator('[data-slot="titlebar-v2"]')).toBeVisible({ timeout: 120_000 })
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
    await expect(shell.getByRole("heading", { name: "Welcome to OpenBots", exact: true })).toBeVisible({
      timeout: 60_000,
    })

    return created!
  }

  const editor = () => page!.locator('[data-component="composer-editor"]')

  /**
   * The composer that can actually accept a request.
   *
   * A session that is still being prepared mounts a draft-only composer: `[data-component="composer-editor"]`
   * is visible and editable there, but its submit is disabled and it renders no model control. Typing
   * into it races the real composer that replaces it, so readiness is the composer that exposes its
   * loaded model, which is also what `send()` clicks.
   */
  const readyComposer = () => page!.locator('[data-action="composer-model"]').first()

  /**
   * Proves the open conversation is wired to the fixture before anything is sent.
   *
   * A profile whose fixture configuration was not discovered still boots and still accepts a prompt:
   * it silently falls back to an installed CLI provider and answers with a real model. Checking the
   * composer's own model label turns that into an immediate, named failure at the point of use.
   */
  async function assertFixtureModel() {
    // The composer mounts before it resolves its model, so a freshly opened session can briefly read
    // "Select model". Wait for the label to settle, then fail immediately if the profile is not the
    // fixture's: a real provider would keep that label permanently.
    const deadline = Date.now() + 15_000
    let label = ""

    while (Date.now() < deadline) {
      label = (await readyComposer().innerText()).replace(/\s+/g, " ").trim()

      if (/fixture/i.test(label)) return
      await new Promise((resolve) => setTimeout(resolve, 250))
    }

    throw new Error(
      `The composer is not using the fixture provider (model label: "${label}"). ` +
        `Expected a model from the isolated fixture profile, not the machine's own provider.`,
    )
  }

  /** Types into the real composer, preserving whatever the draft already holds. */
  async function type(text: string) {
    await expect(editor()).toBeVisible({ timeout: 60_000 })
    await expect(readyComposer()).toBeVisible({ timeout: 120_000 })
    await assertFixtureModel()
    await editor().click()
    await page!.keyboard.type(text)
    await expect(editor()).toHaveText(text)
  }

  /** Submits the current draft with the composer's own send control. */
  async function send() {
    const shell = page!
    await expect(readyComposer()).toBeVisible({ timeout: 120_000 })
    const submit = shell.locator('[data-action="composer-submit"]')
    await expect(submit).toBeEnabled({ timeout: 120_000 })
    await submit.click()
    // Admission is the prompt being recorded, which the caller polls. A composer that still holds the
    // draft is only reported: it is a symptom, and the admission failure names the state behind it.
    await expect(editor())
      .toHaveText("", { timeout: 5_000 })
      .catch(() => console.log(`[e2e-harness] the composer still holds its draft after submit`))
  }

  const messageText = (message: SessionMessageView) =>
    message.text ??
    (message.content ?? []).flatMap((part) => (part.type === "text" && part.text ? [part.text] : [])).join("\n")

  /**
   * Waits until the deterministic assistant reply is recorded for this session.
   *
   * Persistence is the terminal state a scenario needs, and polling it cannot miss an event that a
   * late listener would: the backend is the source of truth, not a renderer spinner. A failure
   * reports every stage the turn did reach instead of only asserting that something did not arrive.
   */
  async function settle(sessionID: string, reply: string) {
    const started = Date.now()
    const deadline = started + 120_000
    // A turn that never reached the fixture cannot become a fixture reply by waiting. Give the
    // request a short grace period to arrive, then report the misrouted provider instead of timing
    // out two minutes later with the same evidence.
    const contactDeadline = started + 30_000

    const recorded = () =>
      messages(sessionID).then((list) =>
        list.some((message) => message.type === "assistant" && messageText(message).includes(reply)),
      )

    while (Date.now() < deadline) {
      if (await recorded()) return

      if (provider.requests.length === 0 && Date.now() > contactDeadline) {
        const failure = await settlementFailure(sessionID, reply, Date.now() - started)
        throw new Error(
          `${failure}${String.fromCharCode(10)}The turn never reached the fixture provider: no request was recorded, so the reply came from another provider.`,
        )
      }

      await new Promise((resolve) => setTimeout(resolve, 250))
    }

    throw new Error(await settlementFailure(sessionID, reply, Date.now() - started))
  }

  /** The evidence a failed settlement needs, none of it inferred from an idle renderer. */
  async function settlementFailure(sessionID: string, reply: string, elapsed: number) {
    const recorded = await messages(sessionID).catch(() => [] as ReadonlyArray<SessionMessageView>)

    const persisted = recorded.map((message) => {
      const text = messageText(message).split(String.fromCharCode(10)).join(" ").slice(0, 160)

      return `  ${message.type}: ${text || "(no text)"}`
    })

    const requests = provider.requests.map((request) =>
      request.analysis ? "analysis" : request.proposal ? "proposal" : "chat",
    )

    const rendered = page
      ? await page
          .evaluate(() => (document.body.innerText ?? "").slice(0, 600))
          .catch(() => "(unavailable)")
      : "(no page)"

    return [
      `The fixture reply was not recorded for ${sessionID} after ${Math.round(elapsed / 1000)}s.`,
      `Expected: ${reply.slice(0, 160)}`,
      `Fixture requests: ${requests.length} [${requests.join(", ") || "none"}]`,
      `Session title: ${await title(sessionID).catch(() => "")}`,
      `Persisted messages (${recorded.length}):`,
      ...(persisted.length === 0 ? ["  (none)"] : persisted),
      `Renderer text: ${rendered}`,
      `Renderer errors: ${logs.join(" | ") || "(none)"}`,
    ].join(String.fromCharCode(10))
  }

  /** Polls an asynchronous condition and answers false at the deadline instead of throwing. */
  async function waitFor(check: () => Promise<boolean>, timeout: number) {
    const deadline = Date.now() + timeout

    while (Date.now() < deadline) {
      if (await check()) return true
      await new Promise((resolve) => setTimeout(resolve, 250))
    }

    return check()
  }

  /** Opens a project and submits one request, returning the session that owns the prompt. */
  async function prompt(project: string, request: string) {
    const before = new Set(await sessionIDs())
    const started = Date.now()
    const draft = await openNewSession(project)
    await type(request)
    await send()
    let owner = draft

    const admitted = await expect
      .poll(
        async () => {
          for (const id of (await sessionIDs()).filter((candidate) => !before.has(candidate))) {
            if ((await messages(id)).some((message) => message.type === "user" && message.text === request)) {
              owner = id

              return true
            }
          }

          return false
        },
        { timeout: 120_000 },
      )
      .toBe(true)
      .then(
        () => true,
        () => false,
      )

    if (!admitted) throw new Error(await admissionFailure(request, Date.now() - started))

    return owner
  }

  /**
   * Why a submitted prompt never became an accepted request, from the state that was on screen.
   *
   * A poll that only answers false says nothing about which of the steps between clicking send and a
   * recorded message stopped, so the failure names the composer, the control that was pressed and what
   * the backend and the model fixture had done by then.
   */
  async function admissionFailure(request: string, elapsed: number) {
    const draft = page ? await editor().innerText().catch(() => "(unavailable)") : "(no page)"

    const control = page
      ? await page
          .locator('[data-action="composer-submit"]')
          .first()
          .getAttribute("aria-label", { timeout: 2_000 })
          .then((label) => label ?? "(no label)", () => "(missing)")
      : "(no page)"

    const requests = provider.requests.map((entry) =>
      entry.analysis ? "analysis" : entry.proposal ? "proposal" : "chat",
    )

    return [
      `The prompt was not admitted after ${Math.round(elapsed / 1000)}s.`,
      `Request: ${request.slice(0, 120)}`,
      `Composer text: ${draft.slice(0, 160) || "(empty)"}`,
      `Submit control: ${control}`,
      `Application pid: ${application?.process()?.pid ?? "(none)"}`,
      `Sessions known to the backend: ${(await sessionIDs().catch(() => [] as string[])).length}`,
      `Fixture requests: ${requests.length} [${requests.join(", ") || "none"}]`,
      `Renderer errors: ${logs.join(" | ") || "(none)"}`,
    ].join(String.fromCharCode(10))
  }

  /** Opens a project and asks one request, returning after the assistant reply is recorded. */
  async function ask(project: string, request: string) {
    const owner = await prompt(project, request)
    await settle(owner, provider.reply)

    return owner
  }

  /**
   * Reopens a conversation by the title the sidebar gives it. A session ID scopes the lookup when
   * two conversations legitimately share a title, which a fixture-generated title can do.
   */
  async function openConversation(name: string, sessionID?: string) {
    const shell = page!
    // The row carries the stored title verbatim; a leading-text match collides as soon as two
    // conversations share their first words, which real titles do.
    const scope =
      sessionID === undefined
        ? shell
        : shell.locator(`[data-session-id="${sessionID}"]`)
    const row = scope.getByTitle(name, { exact: true })

    // A plan runs its tasks in child sessions, which the sidebar lists after their parent, so an
    // older conversation can sit behind "Show more" instead of being rendered at all.
    for (let step = 0; step < 20 && (await row.count()) === 0; step++) {
      const more = shell.getByRole("button", { name: "Show more" })

      if ((await more.count()) === 0) break
      await more.first().click()
      await shell.waitForTimeout(250)
    }

    await expect(row).toBeVisible({ timeout: 60_000 })
    await row.click()
    // A pending approval replaces the composer with its dock, so wait for the session header.
    await expect(shell.locator("[data-session-title]")).toBeVisible({ timeout: 60_000 })
  }

  async function openAppearance() {
    const shell = page!
    await shell.getByRole("button", { name: "Settings", exact: true }).click()
    await shell.getByRole("tab", { name: "Appearance", exact: true }).click()
    await expect(shell.locator('[data-scheme="light"]')).toBeVisible({ timeout: 30_000 })
  }

  async function selectScheme(scheme: "light" | "dark") {
    const shell = page!
    await shell.locator(`[data-scheme="${scheme}"]`).click()
    await expect.poll(() => shell.evaluate(() => document.documentElement.dataset.colorScheme)).toBe(scheme)
  }

  async function closeSettings() {
    const shell = page!
    await shell.getByRole("button", { name: "Back to app", exact: true }).click()
    // A pending approval replaces the composer with its dock, so wait for the shell instead.
    await expect(shell.getByRole("button", { name: "Toggle sidebar" })).toBeVisible({ timeout: 60_000 })
  }

  /** Resizes the real application window for narrow-layout coverage. */
  async function resize(width: number, height: number) {
    if (application === undefined) throw new Error("The application is not running")
    await application.evaluate(({ BrowserWindow }, size) => {
      const target =
        BrowserWindow.getAllWindows().find((window) => window.webContents.getURL().startsWith("oc://")) ??
        BrowserWindow.getAllWindows()[0]

      if (!target) throw new Error("No application window")
      target.setSize(size.width, size.height)
    }, { width, height })
    await page!.waitForTimeout(300)
  }

  /**
   * Captures the application window into the run-scoped evidence tree. The suite directory and test
   * title identify the evidence without every call repeating them.
   */
  async function capture(
    name: string,
    options: {
      readonly testCaseID?: string
      readonly feature?: string
      readonly executionID?: string
      readonly outcome?: Outcome
      readonly phase?: Phase
      readonly note?: string
      readonly fullPage?: boolean
      readonly locator?: Locator
    } = {},
  ) {
    const current = currentTest()

    const evidence = await captureEvidence({
      name,
      feature: options.feature ?? current.feature,
      testCaseID: options.testCaseID ?? current.testCaseID,
      executionID: options.executionID ?? current.executionID,
      outcome: options.outcome,
      phase: options.phase,
      note: options.note,
      page: page!,
      locator: options.locator,
      fullPage: options.fullPage,
    })

    return evidence.file
  }

  /** Replaces the OS browser launch with a recorded call, so a test never opens a real window. */
  async function interceptExternal() {
    await application!.evaluate(({ shell }) => {
      const state = globalThis as typeof globalThis & { __e2eExternal?: string[] }

      if (state.__e2eExternal) return
      state.__e2eExternal = []
      shell.openExternal = async (url) => {
        state.__e2eExternal!.push(url)
      }
    })
  }

  async function externalOpens() {
    return application!.evaluate(
      () => (globalThis as typeof globalThis & { __e2eExternal?: string[] }).__e2eExternal ?? [],
    )
  }

  /** Restarts the application and its backend against the same profile, as a person would. */
  async function restart() {
    const current = application

    if (current !== undefined) await backend.close(current)
    application = undefined
    page = undefined
    await launch()
  }

  /**
   * Ends this launch: stop the application and its backend, then release the throwaway profile.
   *
   * The references are dropped only after shutdown succeeded, so a failed teardown leaves the harness
   * holding the process it must report instead of hiding it behind an empty handle.
   */
  async function close() {
    await backend.dispose(application)
    application = undefined
    page = undefined
  }

  return {
    backend,
    provider,
    get application() {
      return application
    },
    get page() {
      return page
    },
    get logs() {
      return logs
    },
    get output() {
      return output
    },
    launch,
    close,
    restart,
    client,
    sessionIDs,
    messages,
    title,
    taskPlans,
    createProject,
    createProjectAt,
    openNewSession,
    type,
    send,
    prompt,
    ask,
    openConversation,
    openAppearance,
    selectScheme,
    closeSettings,
    resize,
    capture,
    interceptExternal,
    externalOpens,
  }
}

/** The read model `session.task.list` returns; only the fields these tests inspect are named. */
export type TaskPlansSnapshot = {
  readonly plans: ReadonlyArray<{
    readonly id: string
    readonly request: string
    readonly status: string
    readonly paused: boolean
    readonly tasks: ReadonlyArray<{ readonly id: string; readonly status: string; readonly description: string }>
  }>
}

export type QuoteHarness = ReturnType<typeof createQuoteHarness>
