import { expect, test } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { mkdirSync, writeFileSync } from "node:fs"
import path from "node:path"
import { createProviderFixture } from "../support/quote-provider"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"

/**
 * Chat-card spacing in the real Electron application.
 *
 * The production renderer, timeline, virtualizer and tool flow are unchanged. The provider is
 * scripted so a scenario can reach a pending approval and a completed multi-tool turn without a
 * network dependency.
 */

const provider = createProviderFixture()
const artifacts = path.join(import.meta.dirname, "artifacts")
const baseline = process.env.SPACING_BASELINE === "1"
const prefix = baseline ? "before" : "after"
const terminalCommand = process.platform === "win32" ? "reg query HKCU\\Environment" : "chmod -R 777 ."
const multiTerminalCommand = process.platform === "win32" ? "reg query HKCU\\Software" : "ls -la"
const metrics: Array<{ name: string; gap: number }> = []

let harness: QuoteHarness
let sequence = 0
let project = ""

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
})

test.beforeEach(async () => {
  harness = createQuoteHarness(provider, { artifacts })
  await harness.launch()
  project = `card-spacing-${++sequence}`
  const directory = path.join(harness.backend.root, "workspace", project)
  await harness.createProjectAt(project, directory)
  execFileSync("git", ["init"], { cwd: directory, stdio: "ignore" })
  await harness.resize(1280, 900)
})

test.afterEach(async () => {
  await harness?.close()
})

test.afterAll(() => {
  provider?.stop()
  mkdirSync(artifacts, { recursive: true })
  writeFileSync(path.join(artifacts, `${prefix}-card-spacing-metrics.json`), JSON.stringify(metrics, null, 2))
})

const page = () => harness.page!
const userCard = (index = -1) => page().locator('[data-slot="session-turn-message-content"]').nth(index)
const assistantCard = (index = -1) => page().locator('[data-slot="session-turn-assistant-content"]').nth(index)
const approvalCard = (index = -1) => page().locator('[data-component="inline-permission-card"]').nth(index)
const pendingApproval = () =>
  page().locator('[data-component="inline-permission-card"][data-state="pending"]').nth(-1)

async function gapBetween(above: ReturnType<typeof userCard>, below: ReturnType<typeof userCard>, name: string) {
  await expect(above).toBeVisible()
  await expect(below).toBeVisible()
  const top = await above.boundingBox()
  const bottom = await below.boundingBox()
  if (!top || !bottom) throw new Error(`Could not measure ${name}`)
  const gap = bottom.y - (top.y + top.height)
  metrics.push({ name, gap: Math.round(gap * 10) / 10 })
  return gap
}

async function capture(name: string) {
  const file = await harness.capture(`${prefix}-${name}`)
  console.log(`[e2e-spacing] ${path.basename(file)}`)
  return file
}

async function followUp(sessionID: string, request: string, reply: string) {
  provider.setChat(reply)
  await harness.type(request)
  await harness.send()
  await expect
    .poll(
      async () =>
        (await harness.messages(sessionID)).some(
          (message) =>
            message.type === "assistant" &&
            (message.text ?? message.content?.flatMap((part) => (part.type === "text" ? [part.text ?? ""] : [])).join("") ?? "")
              .includes(reply),
        ),
      { timeout: 120_000 },
    )
    .toBe(true)
  await expect(page().getByText(reply)).toBeVisible({ timeout: 60_000 })
}

async function decide(target: ReturnType<typeof approvalCard>, decision: "once" | "reject") {
  const label = decision === "once" ? "Allow once" : "Reject"
  const reply = page().waitForResponse(
    (response) =>
      response.request().method() === "POST" &&
      response.url().includes("/permission/") &&
      response.url().endsWith("/reply"),
  )
  await target.getByRole("button", { name: label, exact: true }).click()
  expect((await reply).status()).toBe(204)
}

test("captures consistent card spacing across themes, tools, approvals and a long conversation", async () => {
  // A plain answer is the baseline pair for User -> Assistant spacing.
  provider.setChat("The timeline now keeps a consistent twelve pixel rhythm between related cards.")
  const plainSession = await harness.ask(project, "Show me the updated chat spacing")
  await expect(userCard().last()).toBeVisible({ timeout: 60_000 })
  await expect(assistantCard().last()).toBeVisible({ timeout: 60_000 })
  const plainGap = await gapBetween(userCard().last(), assistantCard().last(), "user to assistant")
  await capture("card-spacing-user-assistant-dark")
  if (!baseline) expect(Math.abs(plainGap - 12)).toBeLessThanOrEqual(2.5)

  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
  await expect(userCard().last()).toBeVisible()
  await capture("card-spacing-user-assistant-light")
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()

  // Extend the same conversation so the long-history pass exercises several turns and the scroller.
  await followUp(plainSession, "Continue with the border treatment", "The border and rounded corners stay on the assistant card.")
  await followUp(plainSession, "And the next card below it", "The following card keeps the same related gap from the tool activity above.")
  await followUp(plainSession, "Finally show the composer clearance", "The final card leaves room for the composer at the bottom of the timeline.")
  await page().locator('[data-slot="session-turn-message-content"]').last().scrollIntoViewIfNeeded()
  await capture("card-spacing-long-conversation-dark")
  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
  await expect(userCard().last()).toBeVisible()
  await capture("card-spacing-long-conversation-light")
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()

  // A tool call that requires approval renders User -> Assistant -> tool activity -> approval.
  provider.setChat("I will inspect the environment registry.")
  provider.setScript([{ toolCalls: [{ name: "shell", args: { command: terminalCommand } }] }])
  await harness.prompt(project, "Run the terminal spacing check")
  const pending = pendingApproval()
  await expect(pending).toBeVisible({ timeout: 120_000 })
  await pending.scrollIntoViewIfNeeded()
  const toolGroup = page().locator('[data-timeline-part-ids]').last()
  const toolHeader = toolGroup.locator('[data-component="collapsible"]').first()
  const pendingGap = await gapBetween(toolHeader, pending, "tool activity to approval")
  await capture("card-spacing-user-shell-approval-dark")
  if (!baseline) expect(Math.abs(pendingGap - 12)).toBeLessThanOrEqual(2.5)

  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
  await expect(pending).toBeVisible()
  await pending.scrollIntoViewIfNeeded()
  await capture("card-spacing-user-shell-approval-light")
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()

  await decide(pending, "once")
  await expect(page().locator('[data-component="inline-permission-card"][data-state="approved"]')).toBeVisible({
    timeout: 60_000,
  })

  const errors = harness.logs.filter((log) => log.startsWith("[pageerror]"))
  expect(errors).toEqual([])
})

test("captures multiple tool activities and approvals in one turn", async () => {
  provider.setChat("I will run both spacing checks.")
  provider.setScript([
    { toolCalls: [{ name: "shell", args: { command: multiTerminalCommand } }] },
    { toolCalls: [{ name: "write", args: { path: ".env", content: "SPACING_DEMO=1\n" } }] },
  ])
  await harness.prompt(project, "Run both spacing checks")

  const first = pendingApproval()
  await expect(first).toBeVisible({ timeout: 120_000 })
  await decide(first, "once")

  const cards = page().locator('[data-component="inline-permission-card"]')
  await expect(cards).toHaveCount(2)
  await expect(page().getByRole("button", { name: "Used 2 Shell, Write", exact: true })).toBeVisible()
  await cards.last().scrollIntoViewIfNeeded()
  await capture("card-spacing-multiple-tools-dark")
})
