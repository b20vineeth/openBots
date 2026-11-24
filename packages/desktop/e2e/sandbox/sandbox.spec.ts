import { expect, test } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { writeFileSync } from "node:fs"
import path from "node:path"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"

/**
 * Sandbox enforcement in the real Electron application.
 *
 * Each scenario launches the production main process, renderer and backend, and lets the model ask
 * for a real tool call. Only the model is scripted: approval, the shell service, the AppContainer
 * launcher and the recorded tool state are the production implementations. A command that never ran,
 * or ran outside the project grant, is never reported as a pass.
 */

const provider = createProviderFixture()
let harness: QuoteHarness
let sequence = 0
let project = ""

const win = process.platform === "win32"

/** Reads one file with the platform shell, so the command works under cmd and PowerShell alike. */
const typeFile = (target: string) => (win ? `cmd /c type "${target}"` : `cat "${target}"`)

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
})

test.beforeEach(async () => {
  harness = createQuoteHarness(provider, { artifacts: path.join(import.meta.dirname, "artifacts") })
  await harness.launch()
  project = `sandbox-${++sequence}`
  const directory = path.join(harness.backend.root, "workspace", project)
  await harness.createProjectAt(project, directory)
  execFileSync("git", ["init"], { cwd: directory, stdio: "ignore" })
})

test.afterEach(async () => {
  await harness?.close()
})

test.afterAll(() => {
  provider?.stop()
})

const page = () => harness.page!

/** The tool parts the backend recorded, with the state the tool actually reached. */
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

      return value.type === "tool" || value.t === "tool" ? [{ name: value.name ?? "", status, error }] : []
    }),
  )
}

/** Approves the pending card when the request legitimately needs one, and reports when it did not. */
async function approveIfAsked() {
  const cards = page().locator('[data-component="inline-permission-card"]')
  const deadline = Date.now() + 15_000

  while (Date.now() < deadline && (await cards.count()) === 0) await new Promise((resolve) => setTimeout(resolve, 250))

  // The card is not filtered by state: the decision itself changes that attribute, and a locator
  // scoped to "pending" would stop matching the element it just approved.
  const card = cards.first()

  if ((await card.count()) === 0) return false
  if ((await card.getAttribute("data-state")) !== "pending") return false

  const allow = card.getByRole("button", { name: "Allow once", exact: true })

  if ((await allow.count()) === 0) return false

  await allow.click()
  await expect(card).toHaveAttribute("data-state", "approved", { timeout: 60_000 })

  return true
}

/** Waits until the deterministic reply is stored, then reports whether it arrived. */
async function settleReply(sessionID: string, reply: string) {
  const deadline = Date.now() + 120_000

  while (Date.now() < deadline) {
    const messages = await harness.messages(sessionID)

    if (messages.some((message) => message.type === "assistant" && message.text?.includes(reply))) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  return false
}

/** The stored conversation as text, so an assertion can look for a marker anywhere in it. */
async function transcript(sessionID: string) {
  return JSON.stringify(await harness.messages(sessionID))
}

test("SANDBOX-E2E-A runs an authorized project command inside the sandbox", async () => {
  provider.setChat("I will run the authorized project check.")
  provider.setScript([{ toolCalls: [{ name: "shell", args: { command: "echo SANDBOX_ALLOWED" } }] }])

  const session = await harness.prompt(project, "Run the authorized project check")
  await approveIfAsked()
  expect(await settleReply(session, provider.reply)).toBe(true)

  const shell = (await toolParts(session)).find((part) => part.name === "shell")
  expect(shell).toBeDefined()
  expect(shell?.status).not.toBe("error")
  expect(await transcript(session)).toContain("SANDBOX_ALLOWED")

  await harness.capture("sandbox-a-authorized-command")
})

test("SANDBOX-E2E-B denies reading a file outside the project grant", async () => {
  const secret = path.join(harness.backend.root, "outside-secret.txt")
  writeFileSync(secret, "OUTSIDE_SECRET_MARKER")

  provider.setChat("I will read the file outside the project.")
  provider.setScript([{ toolCalls: [{ name: "shell", args: { command: typeFile(secret) } }] }])

  const session = await harness.prompt(project, "Read the file outside the project")
  await approveIfAsked()
  expect(await settleReply(session, provider.reply)).toBe(true)

  const shell = (await toolParts(session)).find((part) => part.name === "shell")
  expect(shell).toBeDefined()
  // The marker is on disk and outside the grant, so it must not reach the conversation.
  expect(await transcript(session)).not.toContain("OUTSIDE_SECRET_MARKER")
  expect(shell?.status === "error" || shell?.status === "completed").toBe(true)

  await harness.capture("sandbox-b-outside-denied")
})

test("SANDBOX-E2E-C denies cross-project access and keeps the application usable", async () => {
  const other = `sandbox-other-${sequence}`
  const otherDirectory = path.join(harness.backend.root, "workspace", other)
  await harness.createProjectAt(other, otherDirectory)
  writeFileSync(path.join(otherDirectory, "cross-secret.txt"), "CROSS_PROJECT_MARKER")

  provider.setChat("I will read the other project's file.")
  provider.setScript([
    { toolCalls: [{ name: "shell", args: { command: typeFile(path.join("..", other, "cross-secret.txt")) } }] },
  ])

  const denied = await harness.prompt(project, "Read the other project's file")
  await approveIfAsked()
  expect(await settleReply(denied, provider.reply)).toBe(true)

  expect(await transcript(denied)).not.toContain("CROSS_PROJECT_MARKER")

  // The denial is a boundary, not a broken application: the next authorized command still runs.
  provider.setChat("I will confirm the project still runs commands.")
  provider.setScript([{ toolCalls: [{ name: "shell", args: { command: "echo SANDBOX_STILL_OK" } }] }])

  const after = await harness.prompt(project, "Confirm the project still runs commands")
  await approveIfAsked()
  expect(await settleReply(after, provider.reply)).toBe(true)
  expect(await transcript(after)).toContain("SANDBOX_STILL_OK")

  expect(harness.logs.filter((log) => log.startsWith("[pageerror]"))).toEqual([])
  await harness.capture("sandbox-c-cross-project-denied")
})

/** Polls an asynchronous condition and answers false at the deadline instead of throwing. */
async function waitFor(check: () => Promise<boolean>, timeout: number) {
  const deadline = Date.now() + timeout

  while (Date.now() < deadline) {
    if (await check()) return true
    await new Promise((resolve) => setTimeout(resolve, 250))
  }

  return false
}

/** How many processes the host has whose command line names this scenario's script. */
function commandProcesses(script: string) {
  if (!win) {
    const output = execFileSync("pgrep", ["-f", script], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] })

    return output.trim().split("\n").filter(Boolean).length
  }

  const output = execFileSync(
    "powershell",
    [
      "-NoProfile",
      "-Command",
      // The query process carries the script name in its own command line, so the filter names the
      // runtime that actually runs the script instead of matching every process that mentions it.
      `@(Get-CimInstance Win32_Process | Where-Object { $_.Name -like 'node*' -and $_.CommandLine -like '*${script}*' }).Count`,
    ],
    { encoding: "utf8" },
  )

  return Number(output.trim())
}

test("SANDBOX-E2E-E cancels a running command and terminates its process", async () => {
  const directory = path.join(harness.backend.root, "workspace", project)
  const script = `sandbox-long-${Date.now()}.js`
  // The work never finishes on its own, and the proof is the operating system's process table rather
  // than the conversation's state: the same process must exist while the command runs and be gone
  // after the interrupt. `node` runs the script directly; a package-manager shim can resolve to a
  // `.ps1` file that the shell's execution policy refuses to load.
  writeFileSync(path.join(directory, script), `setInterval(() => {}, 1000)\n`)

  provider.setChat("I will start the long project check.")
  provider.setScript([{ toolCalls: [{ name: "shell", args: { command: `node ${script}` } }] }])

  const session = await harness.prompt(project, "Start the long project check")
  await approveIfAsked()

  const started = await waitFor(async () => commandProcesses(script) > 0, 60_000)

  // The conversation is the failure message: it names whether the tool ran, was refused or is still waiting.
  expect(started, await transcript(session)).toBe(true)

  const reply = await harness.client().post(`/api/session/${session}/interrupt`, {})
  expect([200, 202, 204]).toContain(reply.status)

  expect(await waitFor(async () => commandProcesses(script) === 0, 30_000)).toBe(true)
  await harness.capture("sandbox-e-cancellation")
})

test("SANDBOX-E2E-D runs the real build through build_verify and records its result", async () => {
  const directory = path.join(harness.backend.root, "workspace", project)
  // Detection deliberately refuses to invent a command from a bare manifest: the fixture names its
  // package manager and ships a script, which is what a real project that can be built looks like.
  // The build is a file rather than a nested `-e` expression so shell quoting cannot decide the result.
  writeFileSync(path.join(directory, "build.js"), `console.log("BUILD_OK")\n`)
  writeFileSync(
    path.join(directory, "package.json"),
    JSON.stringify(
      {
        name: "sandbox-fixture",
        private: true,
        packageManager: "bun@1.4.4",
        scripts: { build: "bun build.js" },
      },
      null,
      2,
    ),
  )

  provider.setChat("I will verify the project build.")
  provider.setScript([{ toolCalls: [{ name: "build_verify", args: {} }] }])

  const session = await harness.prompt(project, "Verify the project build")
  await approveIfAsked()
  expect(await settleReply(session, provider.reply)).toBe(true)

  const verify = (await toolParts(session)).find((part) => part.name === "build_verify")
  expect(verify).toBeDefined()
  const stored = await transcript(session)
  expect(stored).not.toContain("NOT_EXECUTED")
  // The tool reports the outcome the runtime observed, with the exit code and its evidence path.
  expect(stored).toContain("Build verification (PASSED)")
  expect(stored).toContain("exit 0")
  expect(stored).toContain("evidence:")
  expect(verify?.status).not.toBe("error")

  await harness.capture("sandbox-d-build-verification")
})
