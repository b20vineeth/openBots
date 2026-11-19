import { expect, test } from "@playwright/test"
import { assistantMessage, setupTimeline, shell, textPart, userMessage } from "../utils/timeline"

test.use({ colorScheme: "light", viewport: { width: 900, height: 700 } })

const longText = (prefix: string) =>
  Array.from({ length: 60 }, (_, index) => `${prefix} ${index}.`).join("\n\n")

test("the down arrow returns to the latest response and clears itself", async ({ page }) => {
  await setupTimeline(page, {
    messages: [
      userMessage(),
      assistantMessage([textPart("prt_jump_body", longText("Reading"))], { completed: true }),
    ],
    viewport: { width: 900, height: 700 },
  })

  const timeline = page.locator('[data-slot="session-timeline-scroll"]')
  const scroller = timeline.getByRole("region", { name: "scrollable content", exact: true })
  await expect(timeline.locator("[data-timeline-virtual-content]")).toBeVisible()
  await expect(page.getByText("Reading 59.", { exact: true })).toBeInViewport()

  // A finished conversation shows no floating control at the end.
  const jump = page.getByRole("button", { name: "Jump to latest", exact: true })
  const control = jump.locator("..")
  await expect(control).toHaveCSS("opacity", "0")
  await expect(page.locator('[data-component="session-working"]')).toHaveCount(0)

  await scroller.evaluate((element) => {
    element.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -1 }))
    element.scrollTop = 0
  })
  await expect(control).toHaveCSS("opacity", "1")

  await jump.click()
  await expect(control).toHaveCSS("opacity", "0")
  await expect(page.getByText("Reading 59.", { exact: true })).toBeInViewport()
})

test("the arrow yields to the reply's activity indicator while the assistant works", async ({ page }) => {
  await setupTimeline(page, {
    messages: [
      userMessage(),
      assistantMessage(
        [textPart("prt_jump_stream", longText("Streaming")), shell("prt_jump_tool", "running", "Reading files.")],
        { completed: false },
      ),
    ],
    viewport: { width: 900, height: 700 },
  })

  const timeline = page.locator('[data-slot="session-timeline-scroll"]')
  const scroller = timeline.getByRole("region", { name: "scrollable content", exact: true })
  await expect(timeline.locator("[data-timeline-virtual-content]")).toBeVisible()

  // The reply owns the status while it runs: one indicator, in the assistant area.
  await expect(page.locator('[data-component="session-working"]')).toHaveCount(1)
  // The activity row is the chat's only progress indicator; the header's is outside the timeline.
  await expect(timeline.locator('[data-component="session-progress-indicator-v2"]')).toHaveCount(1)

  await scroller.evaluate((element) => {
    element.dispatchEvent(new WheelEvent("wheel", { bubbles: true, deltaY: -1 }))
    element.scrollTop = 0
  })

  // Scrolled far up mid-stream, the arrow stays out of the way of that indicator.
  await expect(page.getByRole("button", { name: "Jump to latest", exact: true })).toBeHidden()
})
