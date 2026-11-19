import { expect, test } from "@playwright/test"
import { expectPath, sessionHref } from "../utils/app"
import { openSession } from "../utils/workspace"

const a = { id: "ses_close_a", title: "Close A" }
const b = { id: "ses_close_b", title: "Close B" }
const c = { id: "ses_close_c", title: "Close C" }

const slot = (page: import("@playwright/test").Page, id: string) =>
  page.locator(`[data-titlebar-tab-slot]:has(a[href="${sessionHref(id)}"])`)
const close = (page: import("@playwright/test").Page, id: string) =>
  slot(page, id).getByRole("button", { name: "Close tab", exact: true })

test("closing the only tab returns home without touching the conversation", async ({ page }) => {
  await openSession(page, { name: "TabCloseOne", sessions: [a] })
  await expect(slot(page, a.id)).toHaveCount(1)

  await slot(page, a.id).hover()
  await close(page, a.id).click()

  await expect(slot(page, a.id)).toHaveCount(0)
  await expect(page.locator("[data-titlebar-tab-slot]")).toHaveCount(0)
  // The close stays closed instead of landing back in the conversation it just left.
  await expect(page).not.toHaveURL(new RegExp(`${sessionHref(a.id)}$`))

  // The conversation survives, so reopening it later from history still finds it.
  await page.goto(sessionHref(a.id))
  await expect(slot(page, a.id)).toHaveCount(1)
})

test("a closed tab is not restored when another session opens", async ({ page }) => {
  await openSession(page, { name: "TabCloseRestore", sessions: [a, b], seed: { tabs: [{ session: a.id }] } })
  await expect(page.locator("[data-titlebar-tab-slot]")).toHaveCount(1)

  await slot(page, a.id).hover()
  await close(page, a.id).click()
  await expect(page.locator("[data-titlebar-tab-slot]")).toHaveCount(0)

  await page.goto(sessionHref(b.id))
  await expect(page.locator("[data-titlebar-tab-slot]")).toHaveCount(1)
  await expect(slot(page, b.id)).toHaveCount(1)
  await expect(slot(page, a.id)).toHaveCount(0)
})

test("closing inactive, active middle, and last tabs keeps the rest", async ({ page }) => {
  await openSession(page, { name: "TabCloseMany", sessions: [a, b, c] })
  await page.locator(`a[data-titlebar-tab-link][href="${sessionHref(b.id)}"]`).click()
  await expectPath(page, sessionHref(b.id))

  // Closing a background tab must not move the active tab.
  await slot(page, a.id).hover()
  await close(page, a.id).click()
  await expect(slot(page, a.id)).toHaveCount(0)
  await expect(slot(page, b.id)).toHaveAttribute("data-active", "true")
  await expectPath(page, sessionHref(b.id))

  // Closing the active tab selects the following one.
  await slot(page, b.id).hover()
  await close(page, b.id).click()
  await expect(slot(page, b.id)).toHaveCount(0)
  await expect(slot(page, c.id)).toHaveAttribute("data-active", "true")
  await expectPath(page, sessionHref(c.id))

  await slot(page, c.id).hover()
  await close(page, c.id).click()
  await expect(page.locator("[data-titlebar-tab-slot]")).toHaveCount(0)
  await expectPath(page, "/")
})
