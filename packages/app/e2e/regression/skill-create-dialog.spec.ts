import { expect, test, type Locator, type Page } from "@playwright/test"
import { NO_PROVIDER } from "../utils/app"
import { openSettings, type WorkspaceInput } from "../utils/workspace"

const directory = "C:/Projects/skill-modal"

const installed = {
  id: "release-notes-generator",
  name: "Release Notes Generator",
  description: "Draft release notes from the last merge.",
  path: "C:/Users/qa/.config/openbots/skills/release-notes-generator/SKILL.md",
  content: "# Release Notes Generator\n\nSummarise the merged work.",
  origin: "global",
  editable: true,
}

const projectSkill = {
  id: "release-checklist",
  name: "release-checklist",
  description: "Checklist for this project's release process.",
  path: `${directory}/.openbots/skills/release-checklist/SKILL.md`,
  content: "# release-checklist",
  origin: "project",
  editable: true,
}

const builtin = {
  id: "openbots",
  name: "openbots",
  description: "Built-in runtime skill.",
  path: "/builtin/openbots.md",
  content: "# openbots",
  origin: "builtin",
  editable: false,
}

const external = {
  id: "external-review",
  name: "external-review",
  description: "Read-only skill from an external source.",
  path: "C:/Users/qa/.claude/skills/external-review/SKILL.md",
  content: "# external-review",
  origin: "external",
  editable: false,
}

// The Skills page needs a connected server, so every test boots the same fixture.
async function openCreate(page: Page, input: Partial<WorkspaceInput> = {}) {
  const opened = await openSettings(page, {
    name: "Skill modal",
    directory,
    provider: NO_PROVIDER,
    skills: [installed, builtin, external],
    ...input,
  })
  await opened.settings.getByRole("tab", { name: "Skills", exact: true }).first().click()
  await opened.settings.getByRole("button", { name: "Create Skill", exact: true }).click()

  const dialog = page.getByRole("dialog", { name: "Create skill", exact: true })
  await expect(dialog).toBeVisible()

  return { ...opened, dialog }
}

// Each field's label also carries its hint, so the accessible name matches by prefix.
const field = (dialog: Locator, name: RegExp) => dialog.getByRole("textbox", { name })

async function fill(dialog: Locator) {
  await field(dialog, /Skill name/).fill("release-checklist")
  await field(dialog, /^Description/).fill("Checklist to work through before tagging a release.")
  await field(dialog, /Skill instructions/).fill("# release-checklist\n\n1. Run the unit tests.\n2. Draft the notes.")
}

const panel = (page: Page) => page.locator('[data-slot="global-dialog-panel"]')

test("lists only user-managed custom skills and captures both themes", async ({ page }) => {
  const opened = await openSettings(page, {
    name: "Skill modal",
    directory,
    provider: NO_PROVIDER,
    skills: [installed, projectSkill, builtin, external],
  })
  await opened.settings.getByRole("tab", { name: "Skills", exact: true }).first().click()
  await opened.settings.getByRole("button", { name: "Refresh", exact: true }).click()

  await expect(opened.settings.getByText("Release Notes Generator", { exact: true })).toBeVisible()
  await expect(opened.settings.getByText("release-checklist", { exact: true })).toBeVisible()
  await expect(opened.settings.getByText("openbots", { exact: true })).toHaveCount(0)
  await expect(opened.settings.getByText("external-review", { exact: true })).toHaveCount(0)
  await expect(opened.settings.getByText("Built-in", { exact: true })).toHaveCount(0)
  await expect(opened.settings.getByText("Read only", { exact: true })).toHaveCount(0)

  for (const scheme of ["light", "dark"] as const) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute("data-color-scheme", value)
      document.documentElement.setAttribute("data-theme", value)
    }, scheme)
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", scheme)
    await page.screenshot({ path: `../../doc/skills_management_${scheme}.png`, animations: "disabled" })
  }
})

test.describe("create skill dialog at 1366x768", () => {
  test.use({ viewport: { width: 1366, height: 768 } })

  test("is 640px wide, centred, and keeps its header and footer outside the body scroll", async ({ page }) => {
    // The panel scales in on mount, so reduced motion keeps the measured box exact.
    await page.emulateMedia({ reducedMotion: "reduce" })
    const { dialog } = await openCreate(page)
    const board = panel(page)
    const box = await board.boundingBox()

    expect(box).not.toBeNull()
    // 640px is the maximum width; a rounded border can trim a pixel from the measured box.
    expect(await board.evaluate((element) => getComputedStyle(element).width)).toBe("640px")
    expect(box!.width).toBeLessThanOrEqual(641)
    expect(box!.height).toBeLessThanOrEqual(768 * 0.9 + 1)
    // Centred on both axes within the 16px overlay padding.
    expect(Math.abs(box!.x + box!.width / 2 - 683)).toBeLessThanOrEqual(1)
    expect(Math.abs(box!.y + box!.height / 2 - 384)).toBeLessThanOrEqual(1)

    const measured = await board.evaluate((element) => {
      const read = (slot: string) => getComputedStyle(element.querySelector(`[data-slot="${slot}"]`)!)
      const body = element.querySelector<HTMLElement>('[data-slot="global-dialog-body"]')!
      const header = element.querySelector<HTMLElement>('[data-slot="global-dialog-header"]')!
      const footer = element.querySelector<HTMLElement>('[data-slot="global-dialog-footer"]')!

      return {
        radius: getComputedStyle(element).borderRadius,
        header: {
          top: read("global-dialog-header").paddingTop,
          right: read("global-dialog-header").paddingRight,
          bottom: read("global-dialog-header").paddingBottom,
          left: read("global-dialog-header").paddingLeft,
        },
        body: {
          top: read("global-dialog-body").paddingTop,
          right: read("global-dialog-body").paddingRight,
          bottom: read("global-dialog-body").paddingBottom,
          left: read("global-dialog-body").paddingLeft,
          overflow: read("global-dialog-body").overflowY,
        },
        footer: {
          top: read("global-dialog-footer").paddingTop,
          right: read("global-dialog-footer").paddingRight,
          left: read("global-dialog-footer").paddingLeft,
          borderTop: read("global-dialog-footer").borderTopWidth,
        },
        // The form itself must not become a second scroll container inside the body.
        formOverflow: getComputedStyle(body.firstElementChild!).overflowY,
        headerHeight: header.getBoundingClientRect().height,
        footerBottom: footer.getBoundingClientRect().bottom,
      }
    })

    expect(measured.radius).toBe("14px")
    expect(measured.header).toEqual({ top: "24px", right: "24px", bottom: "0px", left: "24px" })
    expect(measured.body).toEqual({
      top: "24px",
      right: "24px",
      bottom: "24px",
      left: "24px",
      overflow: "auto",
    })
    expect(measured.footer).toEqual({ top: "16px", right: "24px", left: "24px", borderTop: "1px" })
    expect(measured.formOverflow).toBe("visible")

    // A window tall enough for the whole form needs no scrollbar; the body only scrolls when content needs it.
    await page.setViewportSize({ width: 1366, height: 1100 })
    await expect
      .poll(() =>
        dialog
          .locator('[data-slot="global-dialog-body"]')
          .evaluate((element) => element.scrollHeight - element.clientHeight),
      )
      .toBeLessThanOrEqual(1)
    await page.setViewportSize({ width: 1366, height: 768 })

    const headerBefore = await dialog
      .locator('[data-slot="global-dialog-header"]')
      .evaluate((element) => element.getBoundingClientRect().top)
    await field(dialog, /Skill instructions/).fill(
      Array.from({ length: 40 }, (_, index) => `Step ${index + 1}`).join("\n"),
    )

    const scrolled = await dialog.locator('[data-slot="global-dialog-body"]').evaluate((element) => {
      element.scrollTop = element.scrollHeight

      return {
        scrollable: element.scrollHeight > element.clientHeight,
        scrollTop: element.scrollTop,
        formOverflow: getComputedStyle(element.firstElementChild!).overflowY,
      }
    })
    expect(scrolled.scrollable).toBe(true)
    expect(scrolled.scrollTop).toBeGreaterThan(0)
    expect(scrolled.formOverflow).toBe("visible")
    // The header and footer stay put while the body scrolls under them.
    await expect
      .poll(() => dialog.locator('[data-slot="global-dialog-header"]').evaluate((element) => element.getBoundingClientRect().top))
      .toBe(headerBefore)
    await expect(dialog.locator('[data-slot="global-dialog-footer"]')).toBeInViewport()
  })
})

test("validation stays quiet until the first submit and then explains each field", async ({ page }) => {
  const { dialog } = await openCreate(page)
  const name = field(dialog, /Skill name/)
  const description = field(dialog, /^Description/)

  const untouched = await name.evaluate((element) => getComputedStyle(element).borderTopColor)
  const untouchedDescription = await description.evaluate((element) => getComputedStyle(element).borderTopColor)
  await expect(dialog.getByRole("alert")).toHaveCount(0)

  await dialog.getByRole("button", { name: "Create Skill", exact: true }).click()

  // Errors land directly below their own field, and the invalid fields now read as errors.
  const nameError = dialog.getByRole("alert").filter({ hasText: "Use lowercase letters, numbers, and single hyphens." })
  await expect(nameError).toBeVisible()
  await expect(dialog.getByRole("alert").filter({ hasText: "Describe when this skill should be used." })).toBeVisible()
  await expect(dialog.getByRole("alert").filter({ hasText: "Add the instructions this skill should follow." })).toBeVisible()
  expect(await name.evaluate((element) => getComputedStyle(element).borderTopColor)).not.toBe(untouched)
  expect(await description.evaluate((element) => getComputedStyle(element).borderTopColor)).not.toBe(untouchedDescription)
  expect(
    await nameError.evaluate((element) => element.previousElementSibling?.tagName.toLowerCase()),
  ).toBe("input")

  // The existing naming rules reject uppercase, spaces, and punctuation.
  await name.fill("Release Notes!")
  await dialog.getByRole("button", { name: "Create Skill", exact: true }).click()
  await expect(nameError).toBeVisible()

  await name.fill("release-checklist")
  await expect(nameError).toBeHidden()
  await expect(dialog.getByRole("alert").filter({ hasText: "Describe when this skill should be used." })).toBeVisible()
})

test("focuses the name field, tabs through the form, and closes on Escape", async ({ page }) => {
  const { dialog, settings } = await openCreate(page)
  const name = field(dialog, /Skill name/)
  const description = field(dialog, /^Description/)

  await expect(name).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(description).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(dialog.getByRole("button", { name: "Global", exact: true })).toBeFocused()
  await page.keyboard.press("Tab")
  await expect(field(dialog, /Skill instructions/)).toBeFocused()

  await page.keyboard.press("Escape")
  await expect(dialog).toBeHidden()
  await expect(settings.getByRole("button", { name: "Create Skill", exact: true })).toBeFocused()
})

test("creates the SKILL.md payload and closes, ignoring a second submit while it runs", async ({ page }) => {
  const creates: unknown[] = []
  const release = Promise.withResolvers<void>()
  const { dialog, settings } = await openCreate(page, { onSkillCreate: (body) => creates.push(body) })
  let posts = 0

  // Hold the create request so the busy state and the disabled action stay observable.
  await page.route("**/api/skill/create", async (route) => {
    posts += 1
    await release.promise
    await route.fallback()
  })

  await fill(dialog)
  await dialog.getByRole("button", { name: "Global", exact: true }).click()
  await expect(page.getByRole("option", { name: "Global", exact: true })).toHaveAttribute("aria-selected", "true")
  await page.keyboard.press("Escape")

  const create = dialog.getByRole("button", { name: "Create Skill", exact: true })
  const posted = page.waitForRequest(
    (request) => request.method() === "POST" && new URL(request.url()).pathname === "/api/skill/create",
  )
  await create.click()

  await expect(create).toBeDisabled()
  await expect(create).toHaveAttribute("aria-busy", "true")
  await expect.poll(() => posts).toBe(1)

  release.resolve()
  expect((await posted).postDataJSON()).toMatchObject({
    scope: "global",
    name: "release-checklist",
    description: "Checklist to work through before tagging a release.",
    instructions: "# release-checklist\n\n1. Run the unit tests.\n2. Draft the notes.",
  })
  await expect(dialog).toBeHidden()
  expect(creates).toHaveLength(1)
  await expect(settings.getByRole("heading", { name: "Skills", exact: true })).toBeVisible()
})

test("renders the light and dark modal themes and captures both", async ({ page }) => {
  const { dialog } = await openCreate(page)
  await fill(dialog)

  const board = panel(page)
  const cancel = dialog.getByRole("button", { name: "Cancel", exact: true })
  const create = dialog.getByRole("button", { name: "Create Skill", exact: true })
  const panelColors = new Map<string, string>()

  const accent = () =>
    page.evaluate(() => {
      const probe = document.createElement("div")
      probe.style.backgroundColor = "var(--v2-background-bg-accent)"
      document.body.append(probe)
      const color = getComputedStyle(probe).backgroundColor
      probe.remove()
      return color
    })

  for (const scheme of ["light", "dark"] as const) {
    await page.evaluate((value) => {
      document.documentElement.setAttribute("data-color-scheme", value)
      document.documentElement.setAttribute("data-theme", value)
    }, scheme)
    await expect(page.locator("html")).toHaveAttribute("data-color-scheme", scheme)
    // Theme tokens cross-fade, so wait for both footer actions to reach their settled theme colours before capturing.
    await expect.poll(() => create.evaluate((element) => getComputedStyle(element).backgroundColor)).toBe(await accent())
    await expect
      .poll(() => cancel.evaluate((element) => getComputedStyle(element).color))
      .toBe(await board.evaluate((element) => getComputedStyle(element).color))
    panelColors.set(scheme, await board.evaluate((element) => getComputedStyle(element).backgroundColor))
    await expect(dialog).toBeVisible()
    await page.screenshot({ path: `../../doc/skill_create_dialog_${scheme}.png` })
  }

  expect(panelColors.get("light")).not.toBe(panelColors.get("dark"))
  await expect(cancel).toBeInViewport()
})
