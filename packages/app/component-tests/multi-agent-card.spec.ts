import { expect, story } from "../../storybook/playwright/story"

const shot = (page: import("@playwright/test").Page, name: string) =>
  page.screenshot({ path: `component-tests/screenshots/${name}.png`, fullPage: true })

const card = (root: import("@playwright/test").Locator) => root.locator('[data-component="multi-agent-card"]')

story("a collapsed card reports progress without listing every agent", async ({ mount, page }) => {
  const root = await mount("session-multi-agent--running", { globals: { theme: "dark" } })
  const panel = card(root)

  await expect(panel).toHaveAttribute("data-state", "running")
  await expect(panel.getByRole("button", { name: "Show agent details" })).toHaveAttribute("aria-expanded", "false")
  await expect(panel.getByText("3 agents")).toBeVisible()
  // Counts without a sentence: two agents run, one waits in the queue.
  await expect(panel.locator('[data-slot="multi-agent-count"][title="Running"]')).toHaveText("●2")
  await expect(panel.locator('[data-slot="multi-agent-count"][title="Queued"]')).toHaveText("◔1")
  await expect(root.locator('[data-slot="multi-agent-row"]')).toHaveCount(0)

  await shot(page, "multi-agent-running-dark")
})

story("expanding lists each agent with its task, activity and elapsed time", async ({ mount }) => {
  const root = await mount("session-multi-agent--expanded", { globals: { theme: "dark" } })
  const panel = card(root)

  await expect(panel.getByRole("button", { name: "Hide agent details" })).toHaveAttribute("aria-expanded", "true")
  const rows = root.locator('[data-slot="multi-agent-row"]')
  await expect(rows).toHaveCount(3)
  // Active work first, the queue last.
  await expect(rows.nth(0)).toContainText("Build")
  // The assigned task and the current activity are both readable on one row.
  await expect(rows.nth(0)).toContainText("Investigate the authentication flow")
  await expect(rows.nth(0)).toContainText("Reading packages/server/src/auth.ts")
  await expect(rows.nth(2)).toHaveAttribute("data-state", "queued")
  await expect(rows.nth(2)).toContainText("Waiting for a free slot")
  // The running agent started 42 seconds before the card's clock.
  await expect(rows.nth(0)).toContainText("42 s")

  await rows.nth(0).getByRole("button").first().click()
  const details = rows.nth(0).locator('[data-slot="multi-agent-details"]')
  await expect(details).toContainText("Investigate the authentication flow")
  await expect(details).toContainText("Reading packages/server/src/auth.ts")
})

story("an approval names the agent that is waiting for it", async ({ mount, page }) => {
  const root = await mount("session-multi-agent--approval", { globals: { theme: "dark" } })
  const waiting = root.locator('[data-slot="multi-agent-row"]').first()

  await expect(waiting.locator('[title="Waiting for approval"]')).toBeVisible()
  await waiting.getByRole("button").first().click()
  await expect(waiting.locator('[data-slot="multi-agent-details"]')).toContainText("Waiting for approval")
  await expect(waiting.locator('[data-slot="multi-agent-details"]')).toContainText("Bash — ./scripts/test.sh auth")
  // The other agent keeps running instead of waiting behind the approval.
  await expect(root.locator('[data-slot="multi-agent-row"]').nth(1)).toHaveAttribute("data-state", "running")

  await shot(page, "multi-agent-approval-dark")
})

story("a finished batch reports each outcome, including the failure", async ({ mount }) => {
  const root = await mount("session-multi-agent--finished", { globals: { theme: "dark" } })
  const rows = root.locator('[data-slot="multi-agent-row"]')

  await expect(card(root).getByText("3 agents")).toBeVisible()
  await expect(rows.nth(0)).toHaveAttribute("data-state", "completed")
  await expect(rows.nth(0)).toContainText("1 m 4 s")
  await expect(rows.nth(1)).toHaveAttribute("data-state", "failed")

  await rows.nth(1).getByRole("button").first().click()
  await expect(rows.nth(1).locator('[data-slot="multi-agent-details"]')).toContainText(
    "The provider dropped the stream.",
  )
})

story("finished agents stay readable in the light theme", async ({ mount, page }) => {
  const root = await mount("session-multi-agent--finished", { globals: { theme: "light" } })
  const rows = root.locator('[data-slot="multi-agent-row"]')

  await expect(rows.nth(0)).toHaveAttribute("data-state", "completed")
  await expect(rows.nth(1)).toHaveAttribute("data-state", "failed")
  await expect(card(root).locator('[data-slot="multi-agent-count"][title="Completed"]')).toHaveText("✓1")

  await shot(page, "multi-agent-finished-light")
})

story("the card keeps moving with many agents and a narrow window", async ({ mount, page }) => {
  const many = await mount("session-multi-agent--many", { globals: { theme: "dark" } })
  await expect(many.locator('[data-slot="multi-agent-row"]')).toHaveCount(14)

  const narrow = await mount("session-multi-agent--narrow", { globals: { theme: "dark" } })
  const panel = card(narrow)
  await expect(panel).toBeVisible()
  const overflows = await panel.evaluate((element) => element.scrollWidth > element.clientWidth + 1)
  expect(overflows).toBe(false)
  // The header keeps its counts and drops nothing when the width is tight.
  await expect(panel.locator('[data-slot="multi-agent-count"][title="Running"]')).toHaveText("●2")
  await expect(panel.locator('[data-slot="multi-agent-count"][title="Queued"]')).toHaveText("◔1")

  await shot(page, "multi-agent-narrow-dark")
})

story("stopping an agent and opening its timeline stay local to the story", async ({ mount }) => {
  const root = await mount("session-multi-agent--controls", { globals: { theme: "dark" } })
  const log = root.locator('[data-slot="story-log"]')
  const rows = root.locator('[data-slot="multi-agent-row"]')

  await rows.nth(0).getByRole("button", { name: "Stop Build" }).click()
  await expect(log).toContainText("stop Investigate the authentication flow")

  await rows.nth(1).getByRole("button").first().click()
  await rows.nth(1).getByRole("button", { name: "Open agent" }).click()
  await expect(log).toContainText("open ses_ui")

  await card(root).getByRole("button", { name: "Stop all agents" }).click()
  await expect(log).toContainText("stop all")
})
