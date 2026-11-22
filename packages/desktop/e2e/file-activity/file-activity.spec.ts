import { expect, test } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * Response Changes in the real packaged Electron renderer.
 *
 * A response's recorded changes are a single summary row, and the row opens the docked panel. Only
 * the model is scripted; the backend runs the write tools itself, so every count and diff comes from
 * what the turn actually recorded.
 */

const provider = createProviderFixture()

let harness: QuoteHarness

let sessionID = ""

const project = "Response Changes"

const prompt = "Write src/activity.ts"

// A throwaway git workspace: recorded diffs compare against a real repository, and no tool ever writes
// into the machine's own home directory.
const workspace = mkdtempSync(path.join(tmpdir(), "openbots-response-changes-"))

const page = () => harness.page!

const summaries = () => page().locator('[data-component="response-changes-summary"]')

const summary = () => summaries().last()

const panel = () => page().locator('[data-component="response-changes-panel"]')

const fileRows = () => panel().locator('[data-slot="response-changes-file"]')

/** The first message on screen, with its offset from the transcript viewport. */
async function viewportAnchor() {
  return page().evaluate(() => {
    const scroller = document.querySelector('[data-slot="session-timeline-scroll"] .scroll-view__viewport')

    if (!scroller) return undefined
    const root = scroller.getBoundingClientRect()

    const node = [...scroller.querySelectorAll<HTMLElement>("[data-message-id]")].find((element) => {
      const rect = element.getBoundingClientRect()

      return rect.bottom > root.top + 40 && rect.top < root.bottom
    })

    return node ? { id: node.dataset.messageId ?? "", offset: node.getBoundingClientRect().top - root.top } : undefined
  })
}

async function openPanel() {
  await expect(summary()).toBeVisible({ timeout: 120_000 })
  await summary().click()
  await expect(panel()).toBeVisible()
  await harness.capture("response-changes-panel-component", { locator: panel() })
}

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider, { artifacts: path.join(import.meta.dirname, "artifacts") })
  await harness.launch()
  mkdirSync(path.join(workspace, "src"), { recursive: true })
  writeFileSync(path.join(workspace, "src", "activity.ts"), "export const activity = 0\n")
  execFileSync("git", ["init", "-q"], { cwd: workspace })
  execFileSync("git", ["config", "user.email", "e2e@openbots.local"], { cwd: workspace })
  execFileSync("git", ["config", "user.name", "OpenBots"], { cwd: workspace })
  execFileSync("git", ["add", "-A"], { cwd: workspace })
  execFileSync("git", ["commit", "-q", "-m", "init"], { cwd: workspace })

  const created = await harness.client().post("/api/project-v2", {
    name: project,
    roots: [workspace],
    defaultRoot: workspace,
  })

  expect(created.status).toBeLessThan(300)
  sessionID = await harness.openNewSession(project)

  provider.setScript([
    {
      toolCalls: [
        {
          name: "edit",
          args: {
            path: "src/activity.ts",
            oldString: "export const activity = 0",
            newString: "export const activity = 1\nexport const second = 2\nexport const third = 3",
          },
        },
      ],
    },
  ])
  await harness.type(prompt)
  await harness.send()
})

test.afterAll(async () => {
  console.log(`[response-changes] renderer errors: ${harness?.logs.join(" | ") ?? "none"}`)
  await harness?.close()
  provider?.stop()
  rmSync(workspace, { recursive: true, force: true })
})

test("OB-RC-01 a response shows one compact summary row and no inline file activity", async () => {
  await expect(summary()).toBeVisible({ timeout: 120_000 })
  await expect(page().locator('[data-component="file-activity"]')).toHaveCount(0)
  await expect(summary()).toContainText("1 file changed")
  await expect(summary().locator('[data-slot="response-changes-summary-added"]')).toHaveText("+3")
  await expect(summary().locator('[data-slot="response-changes-summary-deleted"]')).toHaveText("−1")

  const box = await summary().boundingBox()
  expect(box?.height ?? 0).toBeLessThanOrEqual(32)
  await harness.capture("response-changes-summary", { phase: "before", note: "summary before opening the panel" })
})

test("OB-RC-02 the summary opens the response panel with its files, totals and recorded diff", async () => {
  // A constrained viewport gives the transcript a real scroll position to hold.
  const constraint = await page().addStyleTag({
    content: '[data-slot="session-timeline-scroll"] .scroll-view__viewport{max-height:160px !important}',
  })

  const scroller = page().locator('[data-slot="session-timeline-scroll"] .scroll-view__viewport')
  await expect
    .poll(() => scroller.evaluate((element) => element.scrollHeight - element.clientHeight), { timeout: 10_000 })
    .toBeGreaterThan(40)
  const scrollerBox = await scroller.boundingBox()

  if (scrollerBox) {
    await page().mouse.move(scrollerBox.x + scrollerBox.width / 2, scrollerBox.y + scrollerBox.height / 2)
    await page().mouse.wheel(0, 400)
    await page().mouse.wheel(0, -350)
    await expect.poll(() => scroller.evaluate((element) => element.scrollTop), { timeout: 10_000 }).toBeGreaterThan(0)
  }

  const before = await viewportAnchor()
  expect(before).toBeDefined()

  await summary().evaluate((element) => (element as HTMLElement).click())
  await expect(panel()).toBeVisible()
  await expect(panel().getByRole("heading", { name: "Response changes" })).toBeVisible()
  await expect(panel()).toContainText("1 file changed")
  await expect(fileRows().first()).toContainText("activity.ts")
  await expect(fileRows().first()).toContainText("src")
  await expect(fileRows().first()).toContainText("+3")

  // Opening the panel never moves the transcript.
  const opened = await viewportAnchor()
  expect(opened?.id).toBe(before?.id)
  expect(Math.abs((opened?.offset ?? 0) - (before?.offset ?? 0))).toBeLessThanOrEqual(4)

  await fileRows().first().click()
  const diff = panel().locator('[data-slot="response-changes-diff"]')
  await expect(diff).toBeVisible()
  await expect(diff).toContainText("export const second = 2")
  await expect(panel().getByRole("button", { name: "Unified" })).toBeVisible()
  await expect(panel().getByRole("button", { name: "Split" })).toBeVisible()
  await expect(panel().getByRole("button", { name: "Open src/activity.ts in the editor" })).toBeVisible()
  await expect(panel().getByRole("button", { name: "Copy the added code" })).toBeVisible()
  await harness.capture("response-changes-diff")

  // Side-by-side keeps the same recorded change.
  await panel().getByRole("button", { name: "Split" }).click()
  await expect(diff).toContainText("export const third = 3")
  await harness.capture("response-changes-split")

  await panel().getByRole("button", { name: "Back to changed files" }).click()
  await expect(fileRows().first()).toContainText("activity.ts")
  await constraint.evaluate((element) => element.remove())

  await panel().getByRole("button", { name: "Close response changes" }).click()
  await expect(panel()).toHaveCount(0)
})

test("OB-RC-03 a second response shows only its own changes, and repeats of one file collapse", async () => {
  provider.setScript([
    {
      toolCalls: [
        { name: "write", args: { path: "src/follow-up.ts", content: "export const followUp = true\n" } },
        {
          name: "edit",
          args: { path: "src/follow-up.ts", oldString: "export const followUp = true", newString: "export const followUp = 1" },
        },
      ],
    },
  ])

  await harness.type("Add the follow-up module")
  await harness.send()

  await expect.poll(() => summaries().count(), { timeout: 120_000 }).toBe(2)
  const second = summaries().last()
  await expect(second).toContainText("1 file changed")

  // The older response still reports its own file, not the newer one.
  await summaries().first().click()
  await expect(panel()).toBeVisible()
  await expect(panel()).toContainText("activity.ts")
  await expect(panel()).not.toContainText("follow-up.ts")
  await panel().getByRole("button", { name: "Close response changes" }).click()

  await second.click()
  await expect(panel()).toBeVisible()
  await expect(panel()).toContainText("follow-up.ts")
  await expect(panel()).not.toContainText("activity.ts")
  await harness.capture("response-changes-second-response")
  await panel().getByRole("button", { name: "Close response changes" }).click()
})

test("OB-RC-04 the panel follows the themes and becomes an overlay in a narrow window", async () => {
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await openPanel()
  const dark = await panel().evaluate((element) => getComputedStyle(element).backgroundColor)
  expect(dark).not.toBe("rgba(0, 0, 0, 0)")
  await harness.capture("response-changes-dark")

  await page().evaluate(() => window.resizeTo(1000, 700))
  await expect(page().locator('[data-slot="response-changes-overlay"]')).toBeVisible({ timeout: 10_000 })

  const layout = await page().evaluate(() => {
    const chat = document.querySelector('[data-slot="session-chat-panel"]')?.getBoundingClientRect()
    const overlay = document.querySelector('[data-slot="response-changes-overlay"]')?.getBoundingClientRect()

    return { chatWidth: chat?.width ?? 0, overlayWidth: overlay?.width ?? 0, viewport: window.innerWidth }
  })

  expect(layout.overlayWidth).toBeGreaterThan(0)
  expect(layout.chatWidth).toBeGreaterThan(layout.viewport * 0.5)
  await harness.capture("response-changes-narrow-overlay")

  await panel().getByRole("button", { name: "Close response changes" }).click()
  await page().evaluate(() => window.resizeTo(1280, 800))
  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
})

test("OB-RC-05 Escape closes the panel and reopening it never shows stale changes", async () => {
  await expect(summaries().first()).toBeVisible({ timeout: 120_000 })
  await summaries().first().click()
  await expect(panel()).toBeVisible()
  await expect(panel()).toContainText("activity.ts")

  // Escape steps out of the open file first, then closes the panel from its list.
  await page().keyboard.press("Escape")
  await expect(panel()).toHaveCount(0)

  await summaries().first().click()
  await expect(panel()).toBeVisible()
  await expect(fileRows()).toHaveCount(1)
  await expect(panel()).toContainText("activity.ts")
  await expect(panel()).not.toContainText("follow-up.ts")
  await panel().getByRole("button", { name: "Close response changes" }).click()
  await expect(panel()).toHaveCount(0)
})
