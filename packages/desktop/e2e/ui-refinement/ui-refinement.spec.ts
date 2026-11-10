import { expect, test } from "@playwright/test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

/**
 * Desktop refinement regression coverage in the real Electron application.
 *
 * The suite drives the production renderer, the actual window chrome and the app's own isolated
 * backend. It covers the macOS window-control clearance contract where the platform allows it,
 * and the shared sidebar, welcome, composer, tabs and theme behaviour on every platform.
 */
const provider = createProviderFixture()
const project = "Refinement Project"
const directory = mkdtempSync(path.join(tmpdir(), "openbots-ui-refinement-"))
const artifacts = path.join(import.meta.dirname, "artifacts")

let harness: ReturnType<typeof createQuoteHarness>

const shell = () => harness.page!
const aside = () => shell().locator('[data-component="projects-sidebar"]')
const rail = () => shell().locator('[data-slot="sidebar-rail"]')
const panel = () => shell().locator('[data-slot="sidebar-panel"]')
const emptyState = () => shell().locator('[data-slot="sidebar-empty"]')
const projectRow = () => panel().locator("[data-project-row]").filter({ hasText: project })
const titlebar = () => shell().locator('[data-slot="titlebar-v2"]')
const editor = () => shell().locator('[data-component="composer-editor"]')
const welcome = () => shell().getByRole("heading", { name: "Welcome to OpenBots Editor", exact: true })
const cards = () => shell().locator(".ob-bento-card")
const chips = () => shell().locator(".ob-chip")
const macos = process.platform === "darwin"

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  provider.setChat("The refined layout is ready.")
  harness = createQuoteHarness(provider, { artifacts })
  await harness.launch()
})

test.afterAll(async () => {
  await harness.close()
  provider.stop()
})

/**
 * Opens the draft welcome screen through the app's own new-tab affordance. A project conversation is
 * opened first so the new-tab command has a resolved project, exactly as a person reaches it.
 */
async function openDraft() {
  if (!(await welcome().isVisible().catch(() => false))) {
    await projectRow().getByRole("button", { name: `New chat in ${project}`, exact: true }).click()
    await expect(editor()).toBeVisible({ timeout: 60_000 })
    await shell().locator('[data-action="titlebar-new-session"]').click()
  }

  await expect(welcome()).toBeVisible({ timeout: 60_000 })
}

async function boxOf(locator: ReturnType<typeof shell>) {
  const box = await locator.boundingBox()

  if (!box) throw new Error("Element has no layout box")
  return box
}

/** Reaches a control with real Tab traversal so `:focus-visible` matches, as it does for a user. */
async function focusWithKeyboard(locator: ReturnType<typeof shell>) {
  await shell().evaluate(() => (document.activeElement as HTMLElement | null)?.blur())

  for (let step = 0; step < 120; step += 1) {
    await shell().keyboard.press("Tab")
    if (await locator.evaluate((element) => element === document.activeElement)) return
  }

  throw new Error("Keyboard focus never reached the target control")
}

test("the empty project state explains the workflow and opens the real create flow", async () => {
  await expect(aside()).toBeVisible({ timeout: 120_000 })
  await expect(emptyState()).toBeVisible()
  await expect(emptyState()).toContainText("No projects yet")
  await expect(emptyState()).toContainText("New Project creates one, or Open Folder picks one up")

  const create = emptyState().getByRole("button", { name: "New Project", exact: true })
  const open = emptyState().getByRole("button", { name: "Open Folder", exact: true })
  await expect(create).toBeVisible()
  await expect(open).toBeVisible()
  await harness.capture("empty-project-state-light")

  await create.click()
  const dialog = shell().getByRole("dialog", { name: "Create Project" })
  await expect(dialog).toBeVisible()
  await shell().keyboard.press("Escape")
  await expect(dialog).toBeHidden()

  // Seed a real project with a source folder, then prove the empty state is replaced by it.
  await harness.createProjectAt(project, directory)
  await expect(projectRow()).toBeVisible({ timeout: 60_000 })
  await expect(emptyState()).toHaveCount(0)
  await harness.capture("project-list-light")
})

test("the welcome screen is bounded, centered and structured in reading order", async () => {
  await openDraft()

  await expect(shell().locator('[data-component="new-session"]')).toBeVisible()
  await expect(welcome()).toBeVisible()
  await expect(shell().getByText("Build, investigate, and automate with AI.")).toBeVisible()
  await expect(cards()).toHaveCount(4)
  await expect(chips()).toHaveCount(4)
  await expect(editor()).toBeVisible()

  const content = await boxOf(shell().locator('[data-component="new-session"] .max-w-\\[960px\\]'))
  expect(content.width).toBeLessThanOrEqual(961)
  expect(content.width).toBeGreaterThanOrEqual(600)

  // Four evenly sized actions share one row at a normal window size.
  const cardBoxes = await cards().evaluateAll((elements) =>
    elements.map((element) => {
      const box = element.getBoundingClientRect()
      return { x: box.x, y: box.y, width: box.width, height: box.height }
    }),
  )
  expect(new Set(cardBoxes.map((box) => Math.round(box.y))).size).toBe(1)
  expect(Math.max(...cardBoxes.map((box) => box.width)) - Math.min(...cardBoxes.map((box) => box.width))).toBeLessThan(1)

  // The composer and suggestions sit below the actions, not on top of them.
  const composerBox = await boxOf(shell().locator(".ob-composer-container"))
  const lastCard = cardBoxes[cardBoxes.length - 1]!
  expect(composerBox.y).toBeGreaterThan(lastCard.y + lastCard.height)
  const chipBox = await boxOf(chips().first())
  expect(chipBox.y).toBeGreaterThan(composerBox.y + composerBox.height)

  // The column is centered inside the workspace rather than pinned to its top edge.
  const pane = await boxOf(shell().locator('[data-component="new-session"]'))
  const centerDelta = Math.abs(content.x + content.width / 2 - (pane.x + pane.width / 2))
  expect(centerDelta).toBeLessThan(2)
  expect(content.y - pane.y).toBeGreaterThan(16)

  await harness.capture("welcome-expanded-light")
})

test("quick actions fill the composer once without submitting", async () => {
  const before = (await harness.sessionIDs()).length
  const card = cards().filter({ hasText: "Deep Research" })

  const resting = await card.evaluate((element) => getComputedStyle(element).backgroundColor)
  await card.hover()
  await expect
    .poll(() => card.evaluate((element) => getComputedStyle(element).backgroundColor))
    .not.toBe(resting)
  await harness.capture("quick-action-hover-light")

  await card.click()
  await expect(editor()).toContainText("Conduct a deep research on:")
  await expect
    .poll(() => shell().evaluate(() => document.activeElement?.getAttribute("data-component")))
    .toBe("composer-editor")
  expect((await harness.sessionIDs()).length).toBe(before)

  await focusWithKeyboard(card)
  const focus = await card.evaluate((element) => {
    const style = getComputedStyle(element)
    return { width: style.outlineWidth, style: style.outlineStyle }
  })
  expect(focus.style).not.toBe("none")
  expect(focus.width).not.toBe("0px")
})

test("the composer keeps focus, multiline input and its model selector", async () => {
  await editor().click()
  await shell().keyboard.type("line one")
  await shell().keyboard.press("Shift+Enter")
  await shell().keyboard.type("line two")
  await expect(editor()).toHaveText(/line one\s+line two/)
  await expect
    .poll(() => shell().evaluate(() => document.activeElement?.getAttribute("data-component")))
    .toBe("composer-editor")
  await expect(shell().locator('[data-action="composer-submit"]')).toBeEnabled()
  await harness.capture("composer-focused-light")

  const model = shell().locator('[data-action="composer-model"]').first()
  await expect(model).toBeVisible()
  await model.click()
  await expect(
    shell().locator('[data-slot="model-selector-scroll"], [role="menu"], [role="dialog"], [data-slot="dialog-body"]').first(),
  ).toBeVisible({ timeout: 15_000 })
  await shell().keyboard.press("Escape")
  await shell().keyboard.press("Escape")
})

test("suggested prompts insert once and stay keyboard reachable", async () => {
  const before = (await harness.sessionIDs()).length
  const chip = chips().filter({ hasText: "Analyze these logs" })

  await chip.click()
  await expect(editor()).toHaveText("Analyze these application logs and find the root cause:")
  await chip.click()
  await expect(editor()).toHaveText("Analyze these application logs and find the root cause:")
  expect((await harness.sessionIDs()).length).toBe(before)

  await focusWithKeyboard(chip)
  const focus = await chip.evaluate((element) => {
    const style = getComputedStyle(element)
    return { width: style.outlineWidth, style: style.outlineStyle }
  })
  expect(focus.style).not.toBe("none")
  expect(focus.width).not.toBe("0px")
})

test("the sidebar sizes, collapses from the titlebar and restores after reload", async () => {
  const railBox = await boxOf(rail())
  const panelBox = await boxOf(panel())
  const asideBox = await boxOf(aside())

  expect(Math.round(railBox.width)).toBe(52)
  expect(Math.round(panelBox.width)).toBe(268)
  // The 1px divider sits outside the 52px rail + 268px panel, so the border-inclusive width is 321.
  expect(Math.round(asideBox.width)).toBeGreaterThanOrEqual(320)
  expect(Math.round(asideBox.width)).toBeLessThanOrEqual(322)
  expect(Math.round(panelBox.x + panelBox.width - asideBox.x)).toBe(320)
  expect(asideBox.width - (panelBox.x + panelBox.width - asideBox.x)).toBeLessThanOrEqual(1)

  // The chat keeps a usable width beside the balanced sidebar.
  const mainWidth = await shell().evaluate(() => document.querySelector("main")?.getBoundingClientRect().width ?? 0)
  expect(mainWidth).toBeGreaterThan(600)
  await harness.capture("sidebar-expanded-light")

  await shell().getByRole("button", { name: "Toggle sidebar" }).first().click()
  await expect(panel()).toHaveCount(0)
  expect(Math.round((await boxOf(aside())).width)).toBeGreaterThanOrEqual(52)
  expect(Math.round((await boxOf(aside())).width)).toBeLessThanOrEqual(53)
  await harness.capture("sidebar-collapsed-light")

  await shell().reload()
  await expect(rail()).toBeVisible({ timeout: 120_000 })
  await expect(panel()).toHaveCount(0)

  await rail().getByRole("button", { name: "Expand sidebar", exact: true }).click()
  await expect(panel()).toBeVisible()
})

test("navigation keeps one active destination and explains each icon", async () => {
  await openDraft()
  await expect(rail().locator('[aria-current="page"]')).toHaveCount(1)
  await expect(rail().locator('[data-nav-section="projects"]')).toHaveAttribute("aria-current", "page")

  const order = await rail()
    .locator("[data-nav-section]")
    .evaluateAll((elements) => elements.map((element) => element.getAttribute("data-nav-section")))
  expect(order).toEqual([
    "home",
    "projects",
    "history",
    "agents",
    "skills",
    "scheduler",
    "plugins",
    "environments",
    "settings",
  ])

  await rail().locator('[data-nav-section="projects"]').hover()
  await expect(shell().getByRole("tooltip").filter({ hasText: "Projects" }).first()).toBeVisible({
    timeout: 30_000,
  })
})

test("window chrome keeps a drag region, protects controls and leaves native space", async () => {
  const regions = await shell().evaluate(() => {
    const value = (element: Element | null) => {
      if (!element) return "missing"
      const style = getComputedStyle(element) as CSSStyleDeclaration & { webkitAppRegion?: string }
      return style.getPropertyValue("app-region") || style.webkitAppRegion || ""
    }
    return {
      header: value(document.querySelector('[data-slot="titlebar-v2"]')),
      nav: value(document.querySelector('[data-slot="sidebar-rail"] [data-nav-section="home"]')),
      strip: value(document.querySelector('[data-slot="titlebar-tabs"]')),
      tab: value(document.querySelector('[data-titlebar-tab-slot] a, [data-titlebar-tab-slot] button')),
      toggle: value(document.querySelector('[data-slot="titlebar-v2"] button')),
    }
  })

  expect(regions.header).toBe("drag")
  // Chromium normalises the non-drag default to "none"; only chrome surfaces may be draggable.
  expect(regions.nav).not.toBe("drag")
  expect(regions.toggle).not.toBe("drag")
  expect(regions.tab).not.toBe("drag")
  if (regions.strip !== "missing") expect(["drag", "no-drag", "none"]).toContain(regions.strip)

  // Native window behaviour itself is unchanged.
  const chrome = await harness.application!.evaluate(({ BrowserWindow }) => {
    const window = BrowserWindow.getAllWindows().find((candidate) => candidate.webContents.getURL().startsWith("oc://"))
    if (!window) throw new Error("No application window")
    return {
      movable: window.isMovable(),
      resizable: window.isResizable(),
      minimizable: window.isMinimizable(),
      maximizable: window.isMaximizable(),
      fullscreenable: window.isFullScreenable(),
      fullscreen: window.isFullScreen(),
      // macOS uses the native hiddenInset margin instead of a custom traffic-light position.
      windowButtonPosition: window.getWindowButtonPosition?.() ?? null,
    }
  })
  expect(chrome).toEqual({
    movable: true,
    resizable: true,
    minimizable: true,
    maximizable: true,
    fullscreenable: true,
    fullscreen: false,
    windowButtonPosition: null,
  })

  const metrics = await shell().evaluate(() => {
    const header = document.querySelector('[data-slot="titlebar-v2"]')!.getBoundingClientRect()
    const railItem = document.querySelector('[data-slot="sidebar-rail"] [data-nav-section]')!.getBoundingClientRect()
    return {
      width: window.innerWidth,
      headerRight: header.right,
      headerLeft: header.left,
      railItemTop: railItem.top,
      paddingLeft: Number.parseFloat(getComputedStyle(document.querySelector('[data-slot="titlebar-v2"]')!).paddingLeft),
      paddingRight: Number.parseFloat(getComputedStyle(document.querySelector('[data-slot="titlebar-v2"]')!).paddingRight),
    }
  })

  if (macos) {
    // The sidebar owns the left edge, so the controls sit above it and the titlebar needs no inset.
    expect(metrics.railItemTop).toBeGreaterThanOrEqual(36)
    expect(metrics.paddingLeft).toBe(0)
    expect(metrics.paddingRight).toBe(0)
  } else {
    // Windows keeps its native caption overlay: no macOS inset, but the overlay width stays reserved.
    expect(metrics.paddingLeft).toBe(0)
    expect(metrics.paddingRight).toBeGreaterThanOrEqual(130)
  }

  // Fullscreen keeps the chrome contract and the native window controls reachable.
  const fullscreen = (value: boolean) =>
    harness.application!.evaluate(({ BrowserWindow }, next) => {
      const window = BrowserWindow.getAllWindows().find((candidate) => candidate.webContents.getURL().startsWith("oc://"))
      window?.setFullScreen(next)
    }, value)
  const isFullscreen = () =>
    harness.application!.evaluate(({ BrowserWindow }) =>
      BrowserWindow.getAllWindows().some(
        (candidate) => candidate.webContents.getURL().startsWith("oc://") && candidate.isFullScreen(),
      ),
    )
  await fullscreen(true)
  await expect.poll(isFullscreen).toBe(true)
  await shell().waitForTimeout(800)
  await harness.capture("welcome-fullscreen-light")
  await fullscreen(false)
  await expect.poll(isFullscreen).toBe(false)

  if (!macos) {
    test.info().annotations.push({
      type: "limitation",
      description:
        "Playwright pointer input cannot drive the OS window-move loop on Windows, so native movement is only asserted on macOS; the drag region and window capabilities are asserted here.",
    })
    return
  }

  // Dragging the chrome moves the native window.
  const position = () =>
    harness.application!.evaluate(({ BrowserWindow }) => {
      const window = BrowserWindow.getAllWindows().find((candidate) => candidate.webContents.getURL().startsWith("oc://"))
      return window?.getPosition() ?? [0, 0]
    })
  const before = await position()
  const header = await boxOf(titlebar())
  const start = { x: header.x + header.width - 240, y: header.y + header.height / 2 }
  await shell().mouse.move(start.x, start.y)
  await shell().mouse.down()
  await shell().mouse.move(start.x + 40, start.y + 28, { steps: 8 })
  await shell().mouse.up()
  await expect.poll(position, { timeout: 15_000 }).not.toEqual(before)
})

test("workspace tabs switch, and the narrow layout keeps a usable chat", async () => {
  await openDraft()
  const slots = shell().locator("[data-titlebar-tab-slot]")
  const before = await slots.count()

  await shell().locator('[data-action="titlebar-new-session"]').click()
  await expect.poll(() => slots.count(), { timeout: 60_000 }).toBeGreaterThan(before)
  await expect(shell().locator('[data-titlebar-tab-slot][data-active="true"]')).toHaveCount(1)
  await harness.capture("workspace-tabs-light")

  await harness.resize(900, 700)
  await expect(rail()).toBeVisible()
  await expect(welcome()).toBeVisible({ timeout: 60_000 })

  const layout = await shell().evaluate(() => ({
    inner: window.innerWidth,
    scroll: document.documentElement.scrollWidth,
    main: document.querySelector("main")?.getBoundingClientRect().width ?? 0,
  }))
  expect(layout.scroll).toBeLessThanOrEqual(layout.inner)
  expect(layout.main).toBeGreaterThan(480)

  const cardRows = await cards().evaluateAll((elements) =>
    elements.map((element) => Math.round(element.getBoundingClientRect().top)),
  )
  expect(new Set(cardRows).size).toBe(2)
  await harness.capture("welcome-narrow-light")

  await harness.resize(1280, 820)
})

test("dark theme keeps the same structure and readable contrast", async () => {
  await openDraft()
  await harness.openAppearance()
  await harness.selectScheme("dark")
  await harness.closeSettings()
  await expect.poll(() => shell().evaluate(() => document.documentElement.dataset.colorScheme)).toBe("dark")
  await expect(welcome()).toBeVisible({ timeout: 60_000 })
  await expect(cards()).toHaveCount(4)

  const contrast = await shell().evaluate(() => {
    const card = document.querySelector<HTMLElement>(".ob-bento-card")!
    const description = card.querySelector<HTMLElement>(".ob-bento-desc")!
    const surface = getComputedStyle(card).backgroundColor
    const text = getComputedStyle(description).color
    return { surface, text }
  })
  expect(contrast.surface).not.toBe(contrast.text)
  await harness.capture("welcome-dark")

  await harness.openAppearance()
  await harness.selectScheme("light")
  await harness.closeSettings()
  await expect.poll(() => shell().evaluate(() => document.documentElement.dataset.colorScheme)).toBe("light")
})

test("an active conversation renders the assistant reply", async () => {
  const session = await harness.ask(project, "Summarize the refined layout.")
  await expect(shell().getByText(provider.reply)).toBeVisible({ timeout: 60_000 })
  await expect(shell().locator("[data-session-title]")).toBeVisible()
  await expect(editor()).toBeVisible()
  expect(await harness.messages(session)).not.toHaveLength(0)
  await harness.capture("active-conversation-light")
})

test("restart restores the project list and the collapsed sidebar", async () => {
  await shell().getByRole("button", { name: "Toggle sidebar" }).first().click()
  await expect(panel()).toHaveCount(0)

  await harness.restart()
  await expect(rail()).toBeVisible({ timeout: 180_000 })
  await expect(panel()).toHaveCount(0)

  await rail().getByRole("button", { name: "Expand sidebar", exact: true }).click()
  await expect(projectRow()).toBeVisible({ timeout: 60_000 })
  await expect(emptyState()).toHaveCount(0)
  await harness.capture("restored-after-restart-light")
})
