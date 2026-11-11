import { expect, test, type Page } from "@playwright/test"
import { NO_PROVIDER, provider, sessionHref } from "../utils/app"
import { mockWorkspace, type WorkspaceInput } from "../utils/workspace"
import { APP_READY_TIMEOUT } from "../utils/waits"

test.use({ permissions: ["clipboard-read", "clipboard-write"] })

const lines = (count: number) => Array.from({ length: count }, (_, index) => `line ${index + 1}`).join("\n")

async function composer(page: Page, input: WorkspaceInput) {
  const workspace = await mockWorkspace(page, input)
  // The session screen polls its requirement, which the shared mock does not model yet.
  await page.route("**/api/session/*/requirement", (route) => route.fulfill({ json: { data: null } }))
  await page.goto(sessionHref(workspace.sessions[0]!.id))
  const editor = page.locator('[data-component="composer-editor"]')
  await expect(editor).toBeEditable({ timeout: APP_READY_TIMEOUT })
  await editor.click()

  return editor
}

async function paste(page: Page, text: string) {
  await page.evaluate((text) => navigator.clipboard.writeText(text), text)
  await page.keyboard.press("ControlOrMeta+V")
}

function draft(page: Page) {
  return composer(page, { name: "ComposerPasteAttachment", provider: NO_PROVIDER })
}

test("keeps 24 lines inline and attaches 25 or more", async ({ page }) => {
  const input = await draft(page)

  await paste(page, lines(24))
  await expect.poll(() => input.innerText()).toBe(lines(24))
  await expect(page.locator('[data-component="composer-paste-card"]')).toHaveCount(0)

  await input.fill("")
  await paste(page, lines(25))
  const card = page.locator('[data-component="composer-paste-card"]')
  await expect(card).toHaveCount(1)
  await expect(input).toBeEmpty()

  await paste(page, lines(100))
  await expect(card).toHaveCount(2)
  await expect(input).toBeEmpty()
})

test("keeps manually typed multiline text inline", async ({ page }) => {
  const input = await draft(page)

  await input.fill(lines(30))
  await expect(page.locator('[data-component="composer-paste-card"]')).toHaveCount(0)
  await expect.poll(() => input.innerText()).toBe(lines(30))
})

test("previews, edits and removes a pasted attachment", async ({ page }) => {
  const input = await draft(page)
  await paste(page, lines(30))
  const card = page.locator('[data-component="composer-paste-card"]')
  const preview = page.locator('[data-component="composer-paste-preview"] textarea')

  await expect(card).toHaveCount(1)
  await expect(card).toContainText("line 1")
  await expect(card).not.toContainText("line 30")

  await card.click()
  await expect(preview).toHaveValue(lines(30))
  await expect(page.locator('[data-component="composer-paste-preview"]')).toContainText("30 lines")

  const edited = lines(30).replace("line 30", "  edited last line")
  await preview.fill(edited)
  await page.locator('[data-component="composer-paste-preview"] button').click()
  await expect(preview).toHaveCount(0)
  await card.click()
  await expect(preview).toHaveValue(edited)

  await page.getByRole("button", { name: "Remove attachment" }).click()
  await expect(card).toHaveCount(0)
  await expect(input).toBeEmpty()
})

test("wraps many attachments without horizontal overflow", async ({ page }) => {
  const input = await draft(page)
  const cards = page.locator('[data-component="composer-paste-card"]')

  for (let index = 0; index < 8; index++) await paste(page, lines(30 + index))
  await expect(cards).toHaveCount(8)
  await expect(input).toBeEmpty()

  const rows = await cards.evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect().top))
  expect(new Set(rows).size).toBeGreaterThan(1)
  const overflow = await page
    .locator('[data-slot="composer-attachments-scroll"]')
    .evaluate((element) => element.scrollWidth - element.clientWidth)
  expect(overflow).toBeLessThanOrEqual(1)
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true)
})

test("sends pasted text with the typed message", async ({ page }) => {
  const prompts: unknown[] = []
  const editor = await composer(page, {
    name: "ComposerPasteSend",
    sessions: [{ id: "ses_paste_send", agent: "build", model: { id: "alpha", providerID: "opencode" } }],
    provider: () => provider({ id: "alpha", name: "Alpha" }),
    onPrompt: (input) => void prompts.push(input.body),
  })
  const card = page.locator('[data-component="composer-paste-card"]')

  await paste(page, lines(25))
  await expect(card).toHaveCount(1)
  await editor.fill("Summarize the log")
  await editor.press("Enter")

  await expect.poll(() => prompts.length).toBe(1)
  const body = JSON.stringify(prompts[0])
  expect(body).toContain("Summarize the log")
  expect(body).toContain("line 1")
  expect(body).toContain("line 25")
  await expect(card).toHaveCount(0)
  await expect(editor).toBeEmpty()
})
