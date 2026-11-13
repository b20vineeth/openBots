import { expect, story } from "../../storybook/playwright/story"

/**
 * A reply is one neutral card: the outline separates it from the conversation, and colour is
 * reserved for execution state instead of tinting every message.
 */
story("draws a neutral card around a reply", async ({ mount }) => {
  const page = (await mount("app-current-session-surface--implement-and-verify-light")).page()
  const card = page.locator('[data-slot="session-turn-assistant-content"]').first()

  await expect(card).toBeVisible()

  const style = await card.evaluate((element) => {
    const computed = getComputedStyle(element)

    return {
      border: computed.borderTopColor,
      borderWidth: computed.borderTopWidth,
      background: computed.backgroundColor,
    }
  })

  const channels = (color: string) => color.match(/\d+/g)!.map(Number)
  const neutral = (color: string) => {
    const [red, green, blue] = channels(color)

    return Math.max(red!, green!, blue!) - Math.min(red!, green!, blue!) <= 12
  }

  expect(style.borderWidth).toBe("1px")
  expect(neutral(style.border)).toBe(true)
  expect(neutral(style.background)).toBe(true)
})

/** The checklist is a section of the reply, so it adds no card of its own above its first task. */
story("keeps the checklist flat and readable inside the reply", async ({ mount }) => {
  const page = (await mount("app-current-session-surface--todo-plan-light")).page()
  const todo = page.locator('[data-component="session-todo"]').first()

  await expect(todo).toBeVisible()
  await expect(todo.locator('[data-slot="session-todo-header"]')).toContainText("To-Dos")
  await expect(todo.locator('[data-slot="session-todo-header"]')).toContainText("2/7 completed")
  await expect(todo.locator('[data-slot="session-todo-item"]')).toHaveCount(7)
  await expect(todo.locator('[data-slot="session-todo-bar"]')).toBeVisible()

  const statuses = await todo
    .locator('[data-slot="session-todo-item"]')
    .evaluateAll((items) => items.map((item) => item.getAttribute("data-status")))

  expect(statuses).toEqual(["completed", "completed", "in_progress", "pending", "failed", "blocked", "cancelled"])

  const chrome = await todo.evaluate((element) => {
    const computed = getComputedStyle(element)

    return { border: computed.borderTopWidth, background: computed.backgroundColor }
  })

  expect(chrome.border).toBe("0px")
  expect(chrome.background).toBe("rgba(0, 0, 0, 0)")
})

/** File activity stays a compact row that expands to the evidence it already recorded. */
story("keeps file activity a compact expandable row", async ({ mount }) => {
  const page = (await mount("app-current-session-surface--implement-and-verify-light")).page()
  const activity = page.locator('[data-component="file-activity"]').first()

  await expect(activity).toBeVisible()
  await expect(activity.locator('[data-slot="file-activity-summary"]')).toContainText("2 changed")
  await expect(activity.locator('[data-slot="file-activity-summary"]')).toContainText("1 analyzed")

  const row = await activity.evaluate((element) => {
    const computed = getComputedStyle(element)
    const header = element.querySelector('[data-slot="file-activity-header"]')!.getBoundingClientRect()

    return { border: computed.borderTopWidth, background: computed.backgroundColor, height: Math.round(header.height) }
  })

  expect(row.border).toBe("0px")
  expect(row.background).toBe("rgba(0, 0, 0, 0)")
  expect(row.height).toBeLessThanOrEqual(32)

  await activity.locator('[data-slot="file-activity-toggle"]').click()
  await expect(activity.locator('[data-slot="file-activity-list"]')).toBeVisible()
  await expect(activity.locator('[data-slot="file-activity-file"]')).not.toHaveCount(0)
})

/** A notice inside a reply pauses the card instead of closing it and opening a second one. */
story("keeps one card outline when a compaction notice splits the reply", async ({ mount }) => {
  const page = (await mount("app-current-session-surface--retry-and-interruption")).page()
  const cards = page.locator('[data-slot="session-turn-assistant-content"]')

  await expect(cards.first()).toBeVisible()

  const bottoms = await cards.evaluateAll((elements) =>
    elements
      .map((element) => getComputedStyle(element).borderBottomColor)
      .filter((color) => color !== "rgba(0, 0, 0, 0)"),
  )

  expect(bottoms).toHaveLength(1)
})

/** A finished group is one summary line; the events stay behind one disclosure. */
story("collapses a finished activity group behind its summary", async ({ mount }) => {
  const page = (await mount("app-current-session-surface--implement-and-verify-light")).page()
  const group = page.locator('[data-component="collapsed-tool-group"]').first()
  const header = group.locator('[data-component="context-tool-group-trigger"]')
  const trigger = group.locator(':scope > [data-component="collapsible"] > [data-slot="collapsible-trigger"]')

  await expect(header).toHaveAttribute("title", "Grep")
  await expect(header).toContainText(/thought|tool call/)
  await expect(trigger).toHaveAttribute("aria-expanded", "false")

  await trigger.click()
  await expect(trigger).toHaveAttribute("aria-expanded", "true")
  await expect(group.locator('[data-component="context-tool-group-list"]')).toBeVisible()
})

/** The compact layout has to hold at the smallest window the desktop app opens. */
story("fits the conversation column at 900x700", async ({ mount, page }) => {
  await page.setViewportSize({ width: 900, height: 700 })
  const root = await mount("app-current-session-surface--implement-and-verify-light")
  const composer = page.locator('[data-component="composer"]')
  const card = root.locator('[data-slot="session-turn-assistant-content"]').first()

  await expect(composer).toBeVisible()
  await expect(card).toBeVisible()

  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
  expect(overflow).toBeLessThanOrEqual(1)

  const dock = await composer.boundingBox()
  const reply = await card.boundingBox()

  if (!dock || !reply) throw new Error("expected laid-out elements")

  expect(dock.width).toBeLessThanOrEqual(reply.width + 1)
})
