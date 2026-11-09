import { timelinePresets } from "@openbots/session-ui/timeline/detail"
import { expect, test, type Locator, type Page } from "@playwright/test"
import {
  assistantID,
  assistantMessage,
  historyMessages,
  sessionID,
  setupTimeline,
  shell,
  textPart,
  userMessage,
  waitForVisualSettle,
} from "../utils/timeline"

const relatedGap = 12
const turnGap = 24
// Borders and subpixel layout can move a measured edge by a pixel; anything near 24 or 0 still fails.
const tolerance = 2.5

function box(locator: Locator) {
  return locator.evaluate((element) => {
    const rect = element.getBoundingClientRect()
    return { top: rect.top, bottom: rect.bottom, height: rect.height }
  })
}

function gap(bottom: number, top: number) {
  return top - bottom
}

function expectRelatedGap(actual: number, message: string) {
  expect(actual, message).toBeGreaterThanOrEqual(relatedGap - tolerance)
  expect(actual, message).toBeLessThanOrEqual(relatedGap + tolerance)
}

function expectTurnGap(actual: number, message: string) {
  expect(actual, message).toBeGreaterThanOrEqual(turnGap - tolerance)
  expect(actual, message).toBeLessThanOrEqual(turnGap + tolerance)
}

async function cardGap(page: Page, before: Locator, after: Locator) {
  const [first, second] = await Promise.all([box(before), box(after)])
  return gap(first.bottom, second.top)
}

test.describe("chat card spacing", () => {
  test("keeps a user card, assistant card, and tool activity at the shared related gap", async ({ page }) => {
    await setupTimeline(page, {
      messages: [
        userMessage(),
        assistantMessage([
          textPart("prt_spacing_text_before", "Before the tool."),
          shell("prt_spacing_shell", "completed", "done", "echo done"),
          textPart("prt_spacing_text_after", "After the tool."),
        ]),
      ],
      settings: { shellToolPartsExpanded: true },
      viewport: { width: 1280, height: 800 },
    })

    const userCard = page.locator('[data-slot="session-turn-message-content"]').first()
    const assistantCard = page.locator('[data-slot="session-turn-assistant-content"]').first()
    const assistantRows = page.locator('[data-timeline-row="AssistantPart"]')
    const textParts = page.locator('[data-component="text-part"]')
    const tool = page.locator('[data-timeline-part-id="prt_spacing_shell"]')

    await expect(userCard).toBeVisible()
    await expect(tool).toBeVisible()
    await waitForVisualSettle(page, [
      '[data-slot="session-turn-message-content"]',
      '[data-timeline-part-id="prt_spacing_shell"]',
    ])

    expectRelatedGap(await cardGap(page, userCard, assistantCard), "user to assistant card")

    const [before, toolBox, after] = await Promise.all([
      box(textParts.nth(0)),
      box(tool),
      box(textParts.nth(1)),
    ])
    expectRelatedGap(gap(before.bottom, toolBox.top), "assistant text to tool activity")
    expectRelatedGap(gap(toolBox.bottom, after.top), "tool activity to next assistant text")

    // Joined parts continue one card, so they must not add a second top padding.
    await expect(assistantRows.nth(1)).toHaveAttribute("data-assistant-joined", "")
    await expect(assistantRows.nth(1).locator('[data-slot="session-turn-assistant-content"]')).toHaveCSS(
      "padding-top",
      "0px",
    )
    expect(await cardGap(page, assistantRows.nth(0), assistantRows.nth(1))).toBeLessThan(1)
  })

  test("starts a new assistant card below a grouped notice card", async ({ page }) => {
    const firstUser = userMessage(undefined, { id: "msg_spacing_notice_user", created: 1700000001000 })
    const firstAssistant = assistantMessage([textPart("prt_spacing_notice_reply", "A fresh reply.")], {
      id: "msg_spacing_notice_assistant",
      parentID: firstUser.id,
      created: 1700000002000,
    })

    await setupTimeline(page, {
      sessionMessages: [
        { id: "msg_spacing_agent_switch", type: "agent-switched", agent: "build", time: { created: 1 } },
        {
          id: "msg_spacing_model_switch",
          type: "model-switched",
          model: { id: "fixture", providerID: "fixture" },
          time: { created: 2 },
        },
        firstUser,
        firstAssistant,
      ],
      settings: { timelineDetail: timelinePresets[2].value },
      viewport: { width: 1280, height: 800 },
    })

    const user = page.locator('[data-slot="session-turn-message-content"]').last()
    const reply = page.locator('[data-slot="session-turn-assistant-content"]').last()
    const replyRow = page.locator('[data-timeline-row="AssistantPart"]').last()
    await expect(user).toBeVisible()
    await expect(reply).toBeVisible()
    await waitForVisualSettle(page, ['[data-slot="session-turn-message-content"]'])

    await expect(replyRow).not.toHaveAttribute("data-assistant-joined", "")
    expectRelatedGap(await cardGap(page, user, reply), "grouped notice user to assistant card")
  })

  test("keeps user to tool activity spacing when the tool is the first assistant card", async ({ page }) => {
    await setupTimeline(page, {
      messages: [userMessage(), assistantMessage([shell("prt_spacing_only_shell", "completed", "done", "echo done")])],
      settings: { shellToolPartsExpanded: false },
      viewport: { width: 1280, height: 800 },
    })

    const userCard = page.locator('[data-slot="session-turn-message-content"]').first()
    const assistantCard = page.locator('[data-slot="session-turn-assistant-content"]').first()
    await expect(assistantCard).toBeVisible()
    await waitForVisualSettle(page, [
      '[data-slot="session-turn-message-content"]',
      '[data-slot="session-turn-assistant-content"]',
    ])

    expectRelatedGap(await cardGap(page, userCard, assistantCard), "user to tool activity card")
    await expect(page.locator('[data-timeline-row="AssistantPart"]')).toHaveCSS("padding-top", "12px")
  })

  test("keeps spacing around a collapsed tool while expanding and collapsing it", async ({ page }) => {
    await setupTimeline(page, {
      messages: [
        userMessage(),
        assistantMessage([
          textPart("prt_spacing_text_before", "Before the tool."),
          shell("prt_spacing_shell", "completed", "done", "echo done"),
          textPart("prt_spacing_text_after", "After the tool."),
        ]),
      ],
      settings: { shellToolPartsExpanded: false },
      viewport: { width: 1280, height: 800 },
    })

    const textParts = page.locator('[data-component="text-part"]')
    const group = page.locator('[data-timeline-part-ids="prt_spacing_shell"]')
    const trigger = group.locator('[data-slot="collapsible-trigger"]').first()
    await expect(trigger).toBeVisible()
    await expect(textParts).toHaveCount(2)

    const assertGaps = async (label: string) => {
      const [before, groupBox, after] = await Promise.all([box(textParts.nth(0)), box(group), box(textParts.nth(1))])
      expectRelatedGap(gap(before.bottom, groupBox.top), `collapsed text to tool (${label})`)
      expectRelatedGap(gap(groupBox.bottom, after.top), `collapsed tool to next text (${label})`)
    }

    await assertGaps("before")
    await trigger.click()
    await expect(trigger).toHaveAttribute("aria-expanded", "true")
    await waitForVisualSettle(page, ['[data-component="text-part"]'])
    await assertGaps("expanded")
    await trigger.click()
    await expect(trigger).toHaveAttribute("aria-expanded", "false")
    await waitForVisualSettle(page, ['[data-component="text-part"]'])
    await assertGaps("collapsed again")
  })

  test("keeps a streaming tool reply spaced from the user card", async ({ page }) => {
    await setupTimeline(page, {
      messages: [
        userMessage(),
        assistantMessage([shell("prt_spacing_streaming_shell", "running", "")], { completed: false }),
      ],
      sessionStatus: { ses_timeline_stability: { type: "busy" } },
      settings: { shellToolPartsExpanded: false },
      viewport: { width: 1280, height: 800 },
    })

    const userCard = page.locator('[data-slot="session-turn-message-content"]').first()
    const assistantCard = page.locator('[data-slot="session-turn-assistant-content"]').first()
    await expect(page.locator('[data-timeline-part-ids="prt_spacing_streaming_shell"]')).toBeVisible()
    await waitForVisualSettle(page, [
      '[data-slot="session-turn-message-content"]',
      '[data-slot="session-turn-assistant-content"]',
    ])

    expectRelatedGap(await cardGap(page, userCard, assistantCard), "streaming user to assistant card")
    await page.waitForTimeout(150)
    expectRelatedGap(await cardGap(page, userCard, assistantCard), "streaming gap after updates")
  })

  test("keeps a pending approval below its tool activity at the related gap", async ({ page }) => {
    const shellID = "prt_spacing_approval_shell"
    await setupTimeline(page, {
      messages: [
        userMessage(),
        assistantMessage([shell(shellID, "running", "")], { completed: false }),
      ],
      sessionPermissions: {
        [sessionID]: [
          {
            id: "per_spacing_approval",
            sessionID,
            action: "shell",
            resources: ["rm -rf ./test-data"],
            metadata: { critical: ["folder_delete"] },
            source: { type: "tool", messageID: assistantID, id: shellID },
          },
        ],
      },
      sessionStatus: { [sessionID]: { type: "busy" } },
      settings: { shellToolPartsExpanded: false },
      viewport: { width: 1280, height: 800 },
    })

    const approval = page.locator('[data-component="inline-permission-card"]')
    const group = page.locator(`[data-timeline-part-ids="${shellID}"]`)
    const toolHeader = group.locator('[data-component="collapsible"]').first()
    await expect(approval).toBeVisible()
    await expect(toolHeader).toBeVisible()
    await waitForVisualSettle(page, [
      `[data-timeline-part-ids="${shellID}"] [data-component="collapsible"]`,
      '[data-component="inline-permission-card"]',
    ])

    expectRelatedGap(await cardGap(page, toolHeader, approval), "tool activity to approval")
  })

  test("separates finished turns by the turn gap", async ({ page }) => {
    const firstUser = userMessage(undefined, { id: "msg_spacing_turn_1" })
    const secondUser = userMessage(undefined, { id: "msg_spacing_turn_2", created: 1700000005000 })

    await setupTimeline(page, {
      messages: [
        firstUser,
        assistantMessage([textPart("prt_spacing_turn_1_text", "First answer.")], {
          id: "msg_spacing_turn_1_assistant",
          parentID: firstUser.id,
        }),
        secondUser,
        assistantMessage([textPart("prt_spacing_turn_2_text", "Second answer.")], {
          id: "msg_spacing_turn_2_assistant",
          parentID: secondUser.id,
          created: 1700000006000,
        }),
      ],
      viewport: { width: 1280, height: 800 },
    })

    const userCards = page.locator('[data-slot="session-turn-message-content"]')
    const assistantCards = page.locator('[data-slot="session-turn-assistant-content"]')
    await expect(userCards).toHaveCount(2)
    await waitForVisualSettle(page, [
      '[data-slot="session-turn-message-content"]',
      '[data-slot="session-turn-assistant-content"]',
    ])

    expectTurnGap(await cardGap(page, assistantCards.nth(0), userCards.nth(1)), "separate turns")
    await expect(page.locator('[data-timeline-row="TurnGap"]')).toHaveCSS("height", "24px")
  })

  test("preserves row spacing in a virtualized conversation", async ({ page }) => {
    await setupTimeline(page, {
      seedHistory: true,
      messages: [
        userMessage(),
        assistantMessage([textPart("prt_spacing_virtual_text", "The final answer in a long conversation.")]),
      ],
      viewport: { width: 1200, height: 600 },
    })

    const scroller = page.locator(".scroll-view__viewport", { has: page.locator("[data-timeline-row]") })
    await expect(scroller).toBeVisible()
    await scroller.evaluate((element) => {
      element.scrollTop = element.scrollHeight
    })
    await waitForVisualSettle(page, ['[data-timeline-row="AssistantPart"]'])

    const userCard = page.locator('[data-slot="session-turn-message-content"]').last()
    const assistantCard = page.locator('[data-slot="session-turn-assistant-content"]').last()
    expectRelatedGap(await cardGap(page, userCard, assistantCard), "virtualized user to assistant card")
    await expect(page.locator('[data-timeline-row="TurnGap"]').first()).toHaveCSS("height", "24px")
    expect(historyMessages(1).length).toBe(2)
  })
})
