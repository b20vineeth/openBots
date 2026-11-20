import { expect, test } from "@playwright/test"
import { execFileSync } from "node:child_process"
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * File Activity in the real packaged Electron renderer.
 *
 * The section is new, but everything it opens already shipped: the review side panel's diff viewer,
 * the file browser's preview, the turn-diff cache and the assistant timeline. Only the model is
 * scripted; the backend runs the read/write tools itself, so the section reflects real tool parts.
 */

const provider = createProviderFixture()
let harness: QuoteHarness
let sessionID = ""
const project = "File Activity"
// One action per prompt: a compound request is decomposed into task conversations, which would run
// the scripted tools outside the conversation under test.
const prompt = "Write src/activity.ts"
// A throwaway git workspace: the review panel compares against a real repository, and no tool ever
// writes into the machine's own home directory.
const workspace = mkdtempSync(path.join(tmpdir(), "openbots-file-activity-"))

const page = () => harness.page!
const section = () => page().locator('[data-component="file-activity"]').last()
const panel = () => page().locator("#review-panel")
const tab = (name: string) => section().getByRole("tab", { name: new RegExp(`^${name}`) })
const rows = () => section().locator('[data-slot="file-activity-file"]')

async function expand() {
  await expect(section()).toBeVisible({ timeout: 120_000 })
  if ((await section().getAttribute("data-open")) !== "true") {
    await section().locator('[data-slot="file-activity-toggle"]').click()
  }
  await expect(section()).toHaveAttribute("data-open", "true")
}

async function counts() {
  return section()
    .locator('[data-slot="file-activity-tab"]')
    .evaluateAll((elements) =>
      elements.map((element) => ({
        label: element.textContent?.replace(/\d+$/, "").trim() ?? "",
        count: Number(element.querySelector('[data-slot="file-activity-tab-count"]')?.textContent ?? -1),
      })),
    )
}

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

    return node
      ? { id: node.dataset.messageId ?? "", offset: node.getBoundingClientRect().top - root.top }
      : undefined
  })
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
          name: "write",
          args: {
            path: "src/activity.ts",
            content: "export const activity = 1\nexport const second = 2\nexport const third = 3\n",
          },
        },
      ],
    },
  ])
  await harness.type(prompt)
  await harness.send()
  await expand()
})

test.afterAll(async () => {
  console.log(`[file-activity] renderer errors: ${harness?.logs.join(" | ") ?? "none"}`)
  await harness?.close()
  provider?.stop()
  rmSync(workspace, { recursive: true, force: true })
})

test("OB-FILE-01 the turn's change is a compact section below its reply", async () => {
  const assistant = page().locator('[data-slot="session-turn-message-header"][data-role="assistant"]').last()
  const user = page().locator('[data-slot="session-turn-message-header"][data-role="user"]').last()

  await expect(assistant).toContainText("OpenBots")
  await expect(assistant.locator('[data-slot="brand-icon"]')).toBeVisible()
  await expect(assistant.locator('[data-slot="brand-icon"]')).toHaveCSS("width", "20px")
  await expect(assistant.locator('[data-slot="brand-icon"]')).toHaveCSS("height", "20px")
  await expect(user).toContainText("You")

  const card = page()
    .locator('[data-timeline-row="AssistantPart"]:not([data-assistant-joined]) [data-slot="session-turn-assistant-content"]')
    .first()
  await expect(card).toHaveCSS("padding-top", "12px")
  await expect(card).toHaveCSS("padding-left", "14px")
  await expect(card.locator('[data-slot="session-turn-message-header"]')).toHaveCSS("margin-bottom", "8px")
  await expect(page().locator('[data-slot="session-turn-file-activity"]').last()).toHaveCSS("margin-top", "12px")
  await expect(section()).toHaveCSS("margin-top", "0px")

  const finalCard = await page().locator('[data-slot="session-turn-assistant-content"]').last().boundingBox()
  const composer = await page().locator('[data-component="composer-editor"]').boundingBox()
  if (finalCard && composer) expect(finalCard.y + finalCard.height).toBeLessThanOrEqual(composer.y)

  await expect(section().getByText("File Activity", { exact: true })).toBeVisible()
  await expect(section()).toHaveAttribute("data-tab", "changed")

  await expect.poll(counts).toEqual([
    { label: "Changed", count: 1 },
    { label: "Analyzed", count: 0 },
    { label: "All", count: 1 },
  ])

  await expect(rows().first()).toContainText("activity.ts")
  await expect(rows().first()).toContainText("src")
  // The real diff's added-line count, not a number the assistant wrote.
  await expect(rows().first().locator('[data-slot="file-activity-added"]')).toHaveText("+3")
  await harness.capture("file-activity-expanded")
})

test("OB-FILE-02 a changed file opens its real diff in the side panel without moving the chat", async () => {
  // A constrained viewport makes this short conversation overflow, so there is a real scroll position to hold.
  // The constraints are test geometry only; the virtualizer and side panel are the production components.
  const constraint = await page().addStyleTag({
    content: '[data-slot="session-timeline-scroll"] .scroll-view__viewport{max-height:320px !important}',
  })
  const scroller = page().locator('[data-slot="session-timeline-scroll"] .scroll-view__viewport')
  await expect
    .poll(() => scroller.evaluate((element) => element.scrollHeight - element.clientHeight), { timeout: 10_000 })
    .toBeGreaterThan(200)

  // Real wheel input over the transcript: the virtualizer unpins from user scrolling, not from a
  // programmatic scrollTop write, and an unpinned reader must keep their place when a panel opens.
  const box = await scroller.boundingBox()
  if (box) {
    await page().mouse.move(box.x + box.width / 2, box.y + box.height / 2)
    // Establish the reader's own position with real input; the shortened cards can fit the normal
    // window, so the test must not depend on the transcript already being scrolled to the end.
    await page().mouse.wheel(0, 400)
    await page().mouse.wheel(0, -350)
    await expect
      .poll(() => scroller.evaluate((element) => element.scrollTop), { timeout: 10_000 })
      .toBeGreaterThan(0)
  }
  const before = await viewportAnchor()
  expect(before).toBeDefined()

  // A DOM click does not scroll the row into view, so the measurement is the reader's own position.
  await rows().first().evaluate((element) => (element as HTMLElement).click())

  await expect(panel()).toBeVisible()
  // A fresh project has no repository, and the existing review panel says so. Use its own action once;
  // afterwards the written file is a real untracked change with a real diff.
  const createRepository = panel().getByRole("button", { name: "Create Git repository" })
  if ((await createRepository.count()) > 0) {
    await createRepository.click()
    await expect(createRepository).toHaveCount(0, { timeout: 120_000 })
  }

  await expect(panel()).toContainText("activity.ts")
  await expect(panel()).toContainText("export const activity")
  // The existing viewer's own controls: inline and side-by-side modes, file navigation and resizing.
  await expect(panel().locator('[data-slot="session-review-v2-toolbar"]')).toBeVisible()
  await expect(panel().getByRole("button", { name: "Split diff" })).toBeVisible()
  await expect(panel().getByRole("button", { name: "Unified diff" })).toBeVisible()
  await expect(panel().locator('[data-slot="session-review-v2-sidebar-resize"]')).toHaveCount(1)

  const opened = await viewportAnchor()
  expect(opened?.id).toBe(before?.id)
  expect(Math.abs((opened?.offset ?? 0) - (before?.offset ?? 0))).toBeLessThanOrEqual(4)
  await constraint.evaluate((element) => element.remove())
  await harness.capture("file-activity-diff-panel")

  await page().getByRole("button", { name: "Toggle review" }).click()
  await expect(panel()).toHaveAttribute("aria-hidden", "true")
})

test("OB-FILE-03 a second turn divides changed from analyzed and opens the file preview", async () => {
  provider.setScript([
    {
      toolCalls: [
        { name: "read", args: { path: "src/activity.ts", offset: 2, limit: 2 } },
        { name: "write", args: { path: "src/follow-up.ts", content: "export const followUp = true\n" } },
      ],
    },
  ])

  await harness.type("Inspect the module")
  await harness.send()

  // Wait for this turn's own section: expanding too early only finds the first turn's open section.
  await expect
    .poll(() => page().locator('[data-component="file-activity"]').count(), { timeout: 120_000 })
    .toBe(2)
  await expand()
  await expect(page().locator('[data-timeline-row="TurnGap"]').first()).toHaveCSS("height", "24px")
  await expect(section()).toHaveAttribute("data-tab", "changed")
  await expect.poll(counts, { timeout: 120_000 }).toEqual([
    { label: "Changed", count: 1 },
    { label: "Analyzed", count: 1 },
    { label: "All", count: 2 },
  ])

  await tab("Analyzed").click()
  await expect(section()).toHaveAttribute("data-tab", "analyzed")
  await expect(rows().first()).toContainText("activity.ts")
  await expect(rows().first().locator('[data-slot="file-activity-ranges"]')).toHaveText("L2–3")
  await expect(rows().first()).toContainText("read")

  await rows().first().click()
  await expect(panel()).toBeVisible()
  await expect(panel()).toContainText("export const activity")
  await harness.capture("file-activity-file-panel")

  await page().getByRole("button", { name: "Toggle review" }).click()
  await expect(panel()).toHaveAttribute("aria-hidden", "true")

  await tab("All").click()
  await expect(rows()).toHaveCount(2)
  await expect(rows().locator('[data-slot="file-activity-file-name"]')).toHaveText(["activity.ts", "follow-up.ts"])
})

test("OB-FILE-04 the section follows the light and dark themes", async () => {
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await expand()
  await harness.capture("file-activity-dark")

  await page().evaluate(() => window.resizeTo(1100, 700))
  await page().waitForTimeout(500)
  const narrow = await page().evaluate(() => {
    const viewport = document.querySelector('[data-slot="session-timeline-scroll"] .scroll-view__viewport')
    const composer = document.querySelector('[data-component="session-composer-dock"]')

    return {
      viewportBottom: viewport?.getBoundingClientRect().bottom,
      composerTop: composer?.getBoundingClientRect().top,
      width: window.innerWidth,
      height: window.innerHeight,
    }
  })
  expect(Math.round(narrow.viewportBottom ?? 0)).toBeLessThanOrEqual(Math.round(narrow.composerTop ?? -1))
  await harness.capture("file-activity-narrow")
  await expect(page().locator('[data-timeline-row="AssistantPart"]').first()).toBeVisible()
  await page().evaluate(() => window.resizeTo(1280, 800))

  const dark = await section().evaluate((element) => ({
    background: getComputedStyle(element).backgroundColor,
    title: getComputedStyle(element.querySelector('[data-slot="file-activity-title"]')!).color,
  }))
  expect(dark.background).not.toBe("rgba(0, 0, 0, 0)")
  expect(dark.title).not.toBe("")

  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
})

test("OB-FILE-05 activity is rebuilt from persisted tool evidence after a restart", async () => {
  await harness.restart()
  if ((await section().count()) === 0) await harness.openConversation(await harness.title(sessionID))
  await expand()

  await expect.poll(counts, { timeout: 120_000 }).toEqual([
    { label: "Changed", count: 1 },
    { label: "Analyzed", count: 1 },
    { label: "All", count: 2 },
  ])
  await expect(rows().filter({ hasText: "follow-up.ts" })).toHaveCount(1)
  await tab("All").click()
  await expect(rows().filter({ hasText: "activity.ts" })).toHaveCount(1)
  await expect(rows().filter({ hasText: "follow-up.ts" })).toHaveCount(1)
})

test("OB-FILE-06 the section reports real totals and says when no diff was recorded", async () => {
  await expand()
  await tab("Changed").click()
  await expect(section()).toHaveAttribute("data-tab", "changed")

  // The real totals of the recorded write, not a number from the reply.
  await expect(section().locator('[data-slot="file-activity-total-added"]')).toContainText("+3")
  await expect(section().locator('[data-slot="file-activity-total-deleted"]')).toContainText("−0")

  await expect(section().locator('[data-slot="file-activity-open-file"]').first()).toBeVisible()
  await expect(section().locator('[data-slot="file-activity-view-diff"]').first()).toBeVisible()

  // This profile recorded the write's counts but no before-state patch, so the section must say
  // that instead of presenting an invented or empty diff. When a patch is recorded, the same row
  // grows an expand control and renders it inline (covered by the projection and parser tests).
  const limitation = section().locator('[data-slot="file-activity-no-diff"]')
  await expect(limitation).toBeVisible()
  await expect(limitation).toContainText("No before-state diff was recorded")
  await expect(section().locator('[data-slot="file-activity-expand"]')).toHaveCount(0)
  await harness.capture("file-activity-totals-and-limitation")
})
