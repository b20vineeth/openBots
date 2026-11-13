import { expect, story } from "../../storybook/playwright/story"

const STORY = "app-current-session-surface--browser-conversation-dark"

const LONG_TAIL = "Finally, summarize which selectors matched"

story("copies the complete prompt from a collapsed message", async ({ mount, page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  const root = await mount(STORY)
  const message = root.locator('[data-component="user-message"]').first()

  // The collapsed bubble hides this tail behind Show more, so the clipboard proves it copied everything.
  await expect(message.locator('[data-slot="user-message-disclosure"]')).toHaveText("Show more")
  await message.hover()
  await message.getByRole("button", { name: "Copy message", exact: true }).click()

  const copied = await page.evaluate(() => navigator.clipboard.readText())
  expect(copied).toContain("Navigate to Wikipedia")
  expect(copied).toContain(LONG_TAIL)
  await expect(message.getByRole("button", { name: "Copied", exact: true })).toHaveCount(1)
})

story("edits the complete text of a collapsed message", async ({ mount }) => {
  const root = await mount(STORY)
  const message = root.locator('[data-component="user-message"]').first()
  // A textarea normalizes CRLF to LF, so compare against the text the editor holds.
  const full = (
    await message.locator('[data-slot="user-message-clamp"]').evaluate((element) => element.textContent ?? "")
  ).replaceAll("\r\n", "\n")
  const edited = full.replace("Spring Boot", "Gradle").replace(LONG_TAIL, "Finally, stop there")

  await message.hover()
  await message.getByRole("button", { name: "Edit message", exact: true }).click()

  const editor = message.locator('[data-slot="user-message-editor-input"]')
  await expect(editor).toBeVisible()
  await expect(editor).toHaveValue(full)
  await expect(message.locator('[data-slot="user-message-text"]')).toHaveCount(0)

  await editor.fill(edited)
  await message.locator('[data-slot="user-message-editor-save"]').click()

  // The action receives the edited prompt in full, not the four line preview.
  await expect(root.locator("output")).toHaveText(`Edited msg_user_browser_task: ${edited.length} characters`)
  await expect(editor).toHaveCount(0)
  await expect(message.locator('[data-slot="user-message-text"]')).toHaveCount(1)
})

story("cancels an edit by pointer and by Escape", async ({ mount, page }) => {
  const root = await mount(STORY)
  const message = root.locator('[data-component="user-message"]').first()
  const edit = message.getByRole("button", { name: "Edit message", exact: true })

  await message.hover()
  await edit.click()
  await message.locator('[data-slot="user-message-editor-input"]').fill("Something else entirely")
  await message.locator('[data-slot="user-message-editor-cancel"]').click()

  await expect(message.locator('[data-slot="user-message-editor"]')).toHaveCount(0)
  await expect(message.locator('[data-slot="user-message-text"]')).toContainText("Navigate to Wikipedia")
  await expect(root.locator("output")).toHaveText("Ready")

  await message.hover()
  await edit.click()
  await page.keyboard.press("Escape")

  await expect(message.locator('[data-slot="user-message-editor"]')).toHaveCount(0)
  await expect(root.locator("output")).toHaveText("Ready")
})

story("selects part of a message and copies only the selection", async ({ mount, page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  const root = await mount(STORY)
  const bubble = root.locator('[data-component="user-message"]').first().locator('[data-slot="user-message-clamp"]')

  expect(await bubble.evaluate((element) => getComputedStyle(element).userSelect)).toBe("text")
  const selected = await bubble.evaluate((element) => {
    const node = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()
    const text = node?.textContent ?? ""
    const start = text.indexOf("Wikipedia")

    if (start < 0) return ""

    const range = document.createRange()
    range.setStart(node!, start)
    range.setEnd(node!, start + "Wikipedia".length)
    const selection = window.getSelection()
    selection?.removeAllRanges()
    selection?.addRange(range)

    return selection?.toString() ?? ""
  })

  expect(selected).toBe("Wikipedia")
  await page.keyboard.press("ControlOrMeta+c")
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("Wikipedia")

  // Selecting text never opens the editor or drops the message.
  await expect(root.locator('[data-slot="user-message-editor"]')).toHaveCount(0)
  await expect(root.locator('[data-component="user-message"]')).toHaveCount(2)
})

story("copies the whole assistant response and keeps it selectable", async ({ mount, page }) => {
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"])
  const root = await mount(STORY)
  // The floating message toolbar owns Copy now, so the reply itself carries no inline copy row. The reply's own
  // part is the last row carrying that id; the earlier rows of the turn only carry the attribute for quoting.
  const message = root
    .locator('[data-quote-role="assistant"][data-quote-message-id="msg_assistant_browser_task"]')
    .last()
  const body = message.locator('[data-slot="text-part-body"]').first()
  const response = (await body.innerText()).trim()

  expect(response.length).toBeGreaterThan(0)
  expect(await body.evaluate((element) => getComputedStyle(element).userSelect)).toBe("text")

  await message.hover()
  await message.getByRole("button", { name: "Copy message as Markdown", exact: true }).click()

  expect((await page.evaluate(() => navigator.clipboard.readText())).trim()).toBe(response)
})
