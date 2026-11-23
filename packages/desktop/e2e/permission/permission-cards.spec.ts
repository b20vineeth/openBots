import { expect, test } from "@playwright/test"
import { execFileSync } from "node:child_process"
import path from "node:path"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"

/**
 * Unified permission-card coverage in the real Electron application.
 *
 * Only the model is scripted. The renderer, backend, critical-action classifier, approval policy and
 * tool execution are the production implementations, so a screenshot here is evidence of the actual
 * permission lifecycle rather than a visual mock.
 */

const provider = createProviderFixture()
let harness: QuoteHarness
let sequence = 0
let project = ""

const terminalCommand = process.platform === "win32" ? "reg query HKCU\\Environment" : "chmod -R 777 ."
const deleteCommand = process.platform === "win32" ? "rd /s /q .permission-demo" : "rm -rf .permission-demo"

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
})

test.beforeEach(async () => {
  harness = createQuoteHarness(provider, { artifacts: path.join(import.meta.dirname, "artifacts") })
  await harness.launch()
  project = `permission-cards-${++sequence}`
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
const card = (category: string) =>
  page().locator(`[data-component="inline-permission-card"][data-category="${category}"]`)

async function openCard(category: string) {
  const target = card(category).first()
  await expect(target).toBeVisible({ timeout: 120_000 })
  await target.scrollIntoViewIfNeeded()
  return target
}

/**
 * A card that was answered "Allow once" passes through `approved`, then `executing` while the
 * approved command runs, then `completed`. Which of the three an assertion observes depends on how
 * fast the command is, so this accepts any of them and still fails a card that is stuck on
 * `pending` (never answered) or that reported `failed`/`denied`.
 */
async function expectAllowed(target: ReturnType<typeof card>) {
  await expect(target).toHaveAttribute("data-state", /^(approved|executing|completed)$/, { timeout: 60_000 })
  await expect(target).not.toHaveAttribute("data-state", "denied")
}

async function decide(target: ReturnType<typeof card>, decision: "once" | "always" | "reject") {
  const label = decision === "once" ? "Allow once" : decision === "always" ? "Always allow" : "Reject"
  const reply = page().waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/permission/") &&
      response.url().endsWith("/reply"),
  )
  await target.getByRole("button", { name: label, exact: true }).click()
  const response = await reply
  expect(response.status()).toBe(204)
  expect(response.request().postDataJSON()).toEqual({ decision })
}

test("renders a pending terminal approval in dark, light and narrow layouts, then approves it", async () => {
  provider.setChat("I will query the environment registry.")
  provider.setScript([{ toolCalls: [{ name: "shell", args: { command: terminalCommand } }] }])
  await harness.prompt(project, "Run the terminal permission check")

  const target = await openCard("terminal")
  await expect(target).toContainText("Approval needed")
  await expect(target).toContainText(terminalCommand)
  await expect(target).toContainText(project)
  await harness.capture("permission-terminal-pending-dark")

  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
  await expect(target).toBeVisible()
  await target.scrollIntoViewIfNeeded()
  await harness.capture("permission-terminal-pending-light")

  await harness.resize(720, 900)
  await target.scrollIntoViewIfNeeded()
  await harness.capture("permission-terminal-narrow")

  await harness.resize(1280, 900)
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await expect(target).toBeVisible()

  await decide(target, "once")
  await expectAllowed(target)
  await expect(target).toContainText(/Approved|Processing/)
  await target.scrollIntoViewIfNeeded()
  await harness.capture("permission-terminal-approved")
})

test("renders a deletion warning and rejects the request", async () => {
  provider.setChat("I will remove the temporary permission folder.")
  provider.setScript([{ toolCalls: [{ name: "shell", args: { command: deleteCommand } }] }])
  await harness.prompt(project, "Delete the temporary permission folder")

  const target = await openCard("file_delete")
  await expect(target).toContainText("Approval needed")
  await expect(target).toContainText("cannot be recovered")
  await expect(target).not.toContainText("Always allow")
  await harness.capture("permission-file-delete-pending")

  await decide(target, "reject")
  await expect(target).toHaveAttribute("data-state", "denied", { timeout: 30_000 })
  await expect(target).toContainText("Rejected")
  await harness.capture("permission-file-delete-rejected")
})

test("renders credential-file access without exposing the secret and approves it", async () => {
  provider.setChat("I will create the local environment file.")
  provider.setScript([
    {
      toolCalls: [
        {
          name: "write",
          args: { path: ".env", content: "API_KEY=fixture-secret-value\n" },
        },
      ],
    },
  ])
  await harness.prompt(project, "Create the local environment file")

  const target = await openCard("environment")
  await expect(target).toContainText("Approval needed")
  await expect(target).toContainText(".env")
  await expect(target).not.toContainText("fixture-secret-value")
  await harness.capture("permission-environment-pending")

  await decide(target, "once")
  await expectAllowed(target)
  await harness.capture("permission-environment-approved")
})

test("renders a destructive Git approval", async () => {
  provider.setChat("I will delete the temporary branch.")
  provider.setScript([{ toolCalls: [{ name: "shell", args: { command: "git branch -D permission-fixture" } }] }])
  await harness.prompt(project, "Delete the temporary branch")

  const target = await openCard("git")
  await expect(target).toContainText("Approval needed")
  await expect(target).toContainText("git branch")
  await harness.capture("permission-git-pending")
})

test("keeps a decided card and the next pending request together", async () => {
  provider.setChat("I will run both permission checks.")
  provider.setScript([
    {
      toolCalls: [
        { name: "shell", args: { command: terminalCommand } },
        { name: "shell", args: { command: deleteCommand } },
      ],
    },
  ])
  await harness.prompt(project, "Run both permission checks")

  const terminal = await openCard("terminal")
  await decide(terminal, "once")
  await expectAllowed(terminal)

  const deletion = await openCard("file_delete")
  await expect(deletion).toContainText("Approval needed")
  await expect(page().locator('[data-component="inline-permission-card"]')).toHaveCount(2)
  await deletion.scrollIntoViewIfNeeded()
  await harness.capture("permission-multiple-cards")
  expect(harness.logs.filter((log) => log.startsWith("[pageerror]"))).toEqual([])
})

test("restores one pending card after switching conversations", async () => {
  provider.setChat("I will query the environment registry.")
  provider.setScript([{ toolCalls: [{ name: "shell", args: { command: terminalCommand } }] }])
  await harness.prompt(project, "Keep the approval across conversations")

  const target = await openCard("terminal")
  await expect(target).toContainText("Approval needed")

  provider.setChat("Another conversation is idle.")
  provider.setScript([])
  await harness.prompt(project, "Visit another conversation")
  await expect(page().locator('[data-component="inline-permission-card"]')).toHaveCount(0)

  await harness.openConversation("Keep the approval across conversations")
  const returned = await openCard("terminal")
  await expect(returned).toHaveAttribute("data-state", "pending")
  await expect(returned).toContainText(terminalCommand)
  await expect(page().locator('[data-component="inline-permission-card"]')).toHaveCount(1)
  await harness.capture("permission-conversation-return")
})
