import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { allowElectronSandbox } from "../support/electron-access"
import { captureEvidence, type Source } from "../support/evidence"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

const shots = path.join(import.meta.dirname, "..", "..", "..", "..", "node_modules", ".cache", "browser-e2e")

const main = path.join(import.meta.dirname, "out", "main", "index.mjs")

type Rect = { x: number; y: number; width: number; height: number }

type Mount = { sessionID?: string; tabID?: string; label?: string; resolve?: "page" | "none" | "pending" | "unauthorized" }

const SESSION = "ses_harness"

const TAB_A = `tab_${"a".repeat(8)}-aaaa-4aaa-8aaa-${"a".repeat(12)}`

const TAB_B = `tab_${"b".repeat(8)}-bbbb-4bbb-8bbb-${"b".repeat(12)}`

let app: ElectronApplication

let page: Page

/** The window's zoom: native views take DIPs while the renderer measures CSS px. */
let zoom = 1

const state = (id: string) => page.evaluate((id) => window.harness.state(id), id)

const text = (id: string) => page.evaluate((id) => window.harness.text(id), id)

const views = () => page.evaluate(() => window.harness.views())

const near = (actual: number, expected: number, tolerance = 2) => Math.abs(actual - expected) <= tolerance

const open = (tabID: string, sessionID = SESSION) => page.evaluate(({ sessionID, tabID }) => window.harness.open(sessionID, tabID), { sessionID, tabID })

const close = (tabID: string, sessionID = SESSION) => page.evaluate(({ sessionID, tabID }) => window.harness.close(sessionID, tabID), { sessionID, tabID })

/** The card's viewport box in DIPs, which is the space native bounds are measured in. */
async function box(key: string) {
  const rect = (await page.evaluate((key) => window.harnessUI.viewportRect(key), key)) as Rect | undefined

  return (
    rect && {
      x: rect.x * zoom,
      y: rect.y * zoom,
      width: rect.width * zoom,
      height: rect.height * zoom,
    }
  )
}

/** Waits until a page is on screen exactly where the card's viewport is. */
async function presented(id: string, key: string) {
  await expect
    .poll(
      async () => {
        const target = await box(key)
        const value = await state(id)

        if (!target || !value?.visible) return false

        return (
          near(value.bounds.x, target.x) &&
          near(value.bounds.y, target.y) &&
          near(value.bounds.width, target.width) &&
          near(value.bounds.height, target.height)
        )
      },
      { timeout: 15_000 },
    )
    .toBe(true)
}

/** Mounts a card and waits for the page it asks for to be laid out where its viewport is. */
async function mount(key: string, mount: Mount) {
  await page.evaluate(({ key, mount }) => window.harnessUI.mount(key, mount), { key, mount })

  if (mount.resolve === "none" || mount.resolve === "pending" || mount.resolve === "unauthorized") return undefined

  const user = mount.sessionID ?? SESSION

  const id = await page.evaluate(
    ({ user, tabID }) => window.harness.lookup(user, tabID).then((result) => result.embed),
    { user, tabID: mount.tabID },
  )

  await presented(id, key)

  return id
}

async function shot(name: string, data: string, source: Source = "window") {
  const info = test.info()
  await captureEvidence({
    name,
    feature: "browser",
    testCaseID: info.title,
    executionID: info.testId,
    base64: data,
    source,
  })
  await mkdir(shots, { recursive: true })
  await writeFile(path.join(shots, `${name}.png`), Buffer.from(data, "base64"))
}

async function roomForCards() {
  await page.evaluate(() => {
    document.getElementById("before")!.style.height = "0px"

    return window.harness.resize(1000, 1000)
  })
}

test.beforeEach(async () => {
  allowElectronSandbox(path.dirname(String(electronPath)))
  app = await electron.launch({ executablePath: electronPath as unknown as string, args: [main] })
  page = await app.firstWindow()
  await page.waitForFunction(() => typeof window.harnessUI !== "undefined")
  zoom = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor())
})

test.afterEach(async () => {
  await app?.close()
})

test("a real Chromium page renders where the chat card asks for it", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A, label: "navigate" }))!

  const value = (await state(id))!
  const target = (await box("card-a"))!

  expect(near(value.bounds.x, target.x)).toBe(true)
  expect(near(value.bounds.y, target.y)).toBe(true)
  expect(near(value.bounds.width, target.width)).toBe(true)
  expect(near(value.bounds.height, target.height)).toBe(true)
  expect(value.url).toContain("/fixture")
  expect(value.title).toBe(`Harness fixture ${TAB_A}`)
  expect(await page.evaluate(() => window.harnessUI.placeholderVisible("card-a"))).toBe(false)

  await shot("card", (await page.screenshot()).toString("base64"), "component")
  await shot("page", (await page.evaluate((id) => window.harness.capture(id), id))!, "browser-tab")
  const windowShot = await page.evaluate(() => window.harness.windowShot())

  if (windowShot) await shot("window", windowShot, "window")
})

test("a partially scrolled page is clipped to the visible chat region", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  await page.evaluate(() => window.harnessUI.scrollTo(500))
  await expect
    .poll(async () => {
      const value = await state(id)

      return !!value?.clip && value.clip.height > 0 && value.clip.height < value.bounds.height
    })
    .toBe(true)

  expect((await state(id))?.visible).toBe(true)
  const windowShot = await page.evaluate(() => window.harness.windowShot())

  if (windowShot) await shot("partially-clipped", windowShot)
})

test("a page fully outside the chat viewport is hidden without closing it", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  await page.evaluate(() => window.harnessUI.scrollTo(900))
  await expect.poll(async () => (await state(id))?.visible).toBe(false)
  expect(await views()).toEqual([id])

  await page.evaluate(() => window.harnessUI.scrollTo(0))
  await presented(id, "card-a")
})

test("the page follows the chat as it scrolls", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!
  const before = (await state(id))!.bounds.y

  await page.evaluate(() => window.harnessUI.scrollBy(120))

  await expect
    .poll(async () => {
      const value = (await state(id))!.bounds
      const target = (await box("card-a"))!

      return near(value.y, target.y) && near(value.y, before - 120 * zoom, 4)
    })
    .toBe(true)
})

test("the page follows a window resize", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  await page.evaluate(() => window.harness.resize(1180, 720))

  await expect
    .poll(async () => {
      const value = (await state(id))!.bounds
      const target = (await box("card-a"))!

      return near(value.width, target.width) && near(value.x, target.x) && near(value.height, target.height)
    })
    .toBe(true)
})

test("the page follows the window zoom", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  await page.evaluate(() => window.harness.zoom(1.5))
  zoom = 1.5

  await expect
    .poll(async () => {
      const value = (await state(id))!.bounds
      const target = (await box("card-a"))!

      return near(value.width, target.width) && near(value.y, target.y) && near(value.height, target.height)
    })
    .toBe(true)
})

test("cards without a page do not take the viewport", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!
  const held = (await state(id))!

  // A delayed lookup, one that answers with nothing, and one the host refuses.
  await mount("card-pending", { tabID: TAB_B, resolve: "pending" })
  await mount("card-none", { tabID: TAB_B, resolve: "none" })
  await mount("card-denied", { sessionID: "ses_other", tabID: TAB_A, resolve: "unauthorized" })

  // They show their own placeholder chrome, but present nothing: they never claim a page.
  for (const key of ["card-pending", "card-none", "card-denied"])
    await expect.poll(() => page.evaluate((key) => window.harnessUI.presenting(key), key)).toBe(false)

  // Only the tab that has its page is on screen, exactly where it was.
  expect(await views()).toHaveLength(1)
  const value = (await state(id))!
  expect(value.visible).toBe(true)
  expect(value.bounds).toEqual(held.bounds)
})

test("a second resolved card takes the page and the first card stops presenting", async () => {
  await roomForCards()
  await open(TAB_A)
  await open(TAB_B)
  await mount("card-a", { tabID: TAB_A })
  const second = (await mount("card-b", { tabID: TAB_B, label: "click" }))!

  await expect
    .poll(async () => {
      const value = await state(second)
      const target = (await box("card-b"))!

      return !!value && value.visible && near(value.bounds.y, target.y)
    })
    .toBe(true)

  await shot("takeover", (await page.screenshot()).toString("base64"), "component")
})

test("take control and return to AI switch ownership", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!
  const card = page.locator('[data-card="card-a"]')

  await card.getByText("Take Control").click()
  await expect.poll(() => page.evaluate(() => window.harnessUI.ownership())).toContain("USER_CONTROL")
  await expect(card.getByText("Return to AI")).toBeVisible()

  await card.getByText("Return to AI").click()
  await expect.poll(() => page.evaluate(() => window.harnessUI.ownership())).toContain("AI_CONTROL")
  await expect(card.getByText("Take Control")).toBeVisible()

  // The handoff never recreates the page.
  expect(await views()).toHaveLength(1)
  expect((await state(id))?.visible).toBe(true)
  await shot("user-control", (await page.screenshot()).toString("base64"), "component")
})

test("expanding the card grows the page with it", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!
  const collapsed = (await state(id))!.bounds.height

  await page.evaluate(() => window.harnessUI.expand("card-a"))

  await expect
    .poll(async () => {
      const value = (await state(id))!.bounds
      const target = (await box("card-a"))!

      return value.height > collapsed && near(value.height, target.height)
    })
    .toBe(true)
})

test("a dialog over the card hides the page until it closes", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  await page.evaluate(() => {
    const overlay = document.createElement("div")
    overlay.dataset.popperPositioner = ""
    overlay.style.cssText = "position:fixed;inset:0;background:rgba(0,0,0,.4);z-index:10"
    overlay.id = "overlay"
    document.body.append(overlay)
    // Opening a dialog is not itself a measurement; the card re-measures on scroll and resize.
    window.harnessUI.scrollBy(1)
  })

  await expect.poll(async () => (await state(id))?.visible).toBe(false)

  await page.evaluate(() => {
    document.getElementById("overlay")?.remove()
    window.harnessUI.scrollBy(-1)
  })

  await expect.poll(async () => (await state(id))?.visible).toBe(true)
})

test("the user drives the same page the agent shows", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  const hit = (await page.evaluate(
    (id) =>
      window.harness.viewEval(
        id,
        "(() => { const r = document.getElementById('hit').getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()",
      ),
    id,
  )) as { x: number; y: number }

  await page.evaluate(({ id, hit }) => window.harness.click(id, hit.x, hit.y), { id, hit })
  await expect
    .poll(() => page.evaluate((id) => window.harness.viewEval(id, "document.getElementById('out').textContent"), id))
    .toContain("clicked")

  await page.evaluate((id) => window.harness.viewEval(id, "document.getElementById('field').focus()"), id)
  await page.evaluate((id) => window.harness.type(id, "hello"), id)
  await expect
    .poll(() => page.evaluate((id) => window.harness.viewEval(id, "document.getElementById('typed').textContent"), id))
    .toBe("typed:hello")
})

test("leaving the chat keeps the page and returning shows it again", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  await page.evaluate(() => window.harnessUI.unmount("card-a"))
  await expect.poll(async () => (await state(id))?.visible).toBe(false)
  expect(await views()).toHaveLength(1)

  await mount("card-a", { tabID: TAB_A, label: "click" })
  await expect.poll(async () => (await state(id))?.visible).toBe(true)
})

test("closing a card releases its page", async () => {
  await open(TAB_A)
  await mount("card-a", { tabID: TAB_A })

  await page.evaluate(() => window.harnessUI.unmount("card-a"))
  await close(TAB_A)

  await expect.poll(views).toHaveLength(0)
})

test("two tabs in one chat show their own pages", async () => {
  await roomForCards()
  const first = (await open(TAB_A)).embed
  const second = (await open(TAB_B)).embed

  await mount("card-a", { tabID: TAB_A, label: "tabs.open" })
  await mount("card-b", { tabID: TAB_B, label: "tabs.open" })

  // Each tab keeps its own page on screen, in its own card.
  await presented(first, "card-a")
  await presented(second, "card-b")
  expect(await views()).toHaveLength(2)

  // Neither card shows the other tab's content.
  expect(await text(first)).toContain(`HARNESS FIXTURE ${TAB_A}`)
  expect(await text(second)).toContain(`HARNESS FIXTURE ${TAB_B}`)
  expect(await text(first)).not.toContain(TAB_B)

  // Each card asked for its own tab.
  expect(await page.evaluate(() => window.harnessUI.asked())).toEqual([
    { sessionID: SESSION, tabID: TAB_A },
    { sessionID: SESSION, tabID: TAB_B },
  ])

  // Each tab's own page, and the real window with the first card's page composited over it.
  await shot("two-tabs-a", (await page.evaluate((id) => window.harness.capture(id), first))!, "browser-tab")
  await shot("two-tabs-b", (await page.evaluate((id) => window.harness.capture(id), second))!, "browser-tab")
  await page.evaluate(() => window.harnessUI.scrollTo(240))
  const windowShot = await page.evaluate(() => window.harness.windowShot())

  if (windowShot) await shot("two-tabs-window", windowShot, "window")
})

test("cards for one tab share a single page and hand it back", async () => {
  await roomForCards()
  const tab = (await open(TAB_A)).embed

  await mount("card-a1", { tabID: TAB_A, label: "navigate" })
  await mount("card-a2", { tabID: TAB_A, label: "click" })

  // The newer card holds the page; the older one keeps its record without a live viewport.
  await presented(tab, "card-a2")
  await expect.poll(() => page.evaluate(() => window.harnessUI.presenting("card-a1"))).toBe(false)
  expect(await views()).toHaveLength(1)

  // Unmounting the newer card hands the same page back to the older one.
  await page.evaluate(() => window.harnessUI.unmount("card-a2"))
  await presented(tab, "card-a1")
  expect(await views()).toHaveLength(1)
})

test("an opened tab's card joins the cards that act on that tab", async () => {
  await roomForCards()
  // `browser.tabs.open` names no tab, so its card learns the tab from the host's answer.
  const opened = (await open(TAB_A)).embed
  await mount("card-open", { label: "tabs.open" })
  await presented(opened, "card-open")

  // A later action on the same tab is the same page, so its card takes the lease.
  await mount("card-act", { tabID: TAB_A, label: "click" })
  await presented(opened, "card-act")
  await expect.poll(() => page.evaluate(() => window.harnessUI.presenting("card-open"))).toBe(false)
  expect(await views()).toHaveLength(1)
})

test("a card for a missing or unauthorized tab presents nothing", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!
  const held = (await state(id))!

  // A tab this session does not own, and one that does not exist at all.
  await mount("card-foreign", { sessionID: "ses_other", tabID: TAB_A, resolve: "unauthorized" })
  await mount("card-missing", { tabID: TAB_B, resolve: "none" })

  await expect.poll(() => page.evaluate(() => window.harnessUI.presenting("card-foreign"))).toBe(false)
  await expect.poll(() => page.evaluate(() => window.harnessUI.presenting("card-missing"))).toBe(false)

  // The card that owns its page keeps exactly the box it had.
  const value = (await state(id))!
  expect(value.visible).toBe(true)
  expect(value.bounds).toEqual(held.bounds)
})

test("another chat cannot look up this chat's tab", async () => {
  await open(TAB_A)

  const rejection = await page.evaluate(
    (tabID) =>
      window.harness
        .lookup("ses_other", tabID)
        .then(() => undefined)
        .catch((error: Error) => error.message),
    TAB_A,
  )

  expect(rejection).toContain("browser.pane.unavailable")
})

test("switching chats hides one chat's page and restores it on return", async () => {
  await open(TAB_A)
  const first = (await mount("card-a", { tabID: TAB_A }))!

  // Leaving the chat unmounts its timeline; the page stays in main.
  await page.evaluate(() => window.harnessUI.unmount("card-a"))
  await expect.poll(async () => (await state(first))?.visible).toBe(false)
  expect(await views()).toHaveLength(1)

  await mount("card-a", { tabID: TAB_A })
  await presented(first, "card-a")
})

test("closing one tab leaves the other tab's page alone", async () => {
  await roomForCards()
  const first = (await open(TAB_A)).embed
  const second = (await open(TAB_B)).embed

  await mount("card-a", { tabID: TAB_A })
  await mount("card-b", { tabID: TAB_B })

  await close(TAB_A)

  await expect.poll(views).toHaveLength(1)
  expect(await views()).toEqual([second])
  const value = (await state(second))!
  expect(value.visible).toBe(true)
  expect(value.title).toBe(`Harness fixture ${TAB_B}`)
  expect(await state(first)).toBeUndefined()
})

test("take control applies to the tab whose card asked for it", async () => {
  await roomForCards()
  await open(TAB_A)
  await open(TAB_B)

  const first = (await mount("card-a", { tabID: TAB_A }))!
  const second = (await mount("card-b", { tabID: TAB_B }))!

  await page.locator('[data-card="card-b"]').getByText("Take Control").click()
  await expect.poll(() => page.evaluate(() => window.harnessUI.ownership())).toContain("USER_CONTROL")

  // Both pages stay exactly where they were; taking control recreates nothing.
  await presented(second, "card-b")
  await presented(first, "card-a")
  expect(await views()).toHaveLength(2)

  await page.locator('[data-card="card-b"]').getByText("Return to AI").click()
  await expect.poll(() => page.evaluate(() => window.harnessUI.ownership())).toContain("AI_CONTROL")
  expect(await views()).toHaveLength(2)
})

/** Real keyboard input into the page, with the platform's own shortcut key. */
const command = process.platform === "darwin" ? "meta" : "control"

test("the user's back, forward and reload drive the same page", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!
  const card = page.locator('[data-card="card-a"]')

  // Nothing has told the card where the page's history stands yet, so it offers the move.
  await expect(card.locator('[data-slot="browser-back"]')).toBeEnabled()

  // The page's own link, clicked the way a user clicks it: scrolled into view first, because the card
  // is shorter than the fixture, so an unscrolled link sits outside the view where no click can land.
  const link = (await page.evaluate(
    (id) =>
      window.harness.viewEval(
        id,
        "(() => { const a = document.getElementById('next'); a.scrollIntoView({ block: 'center' }); return new Promise((resolve) => requestAnimationFrame(() => { const r = a.getBoundingClientRect(); resolve({ x: r.x + r.width / 2, y: r.y + r.height / 2 }) })) })()",
      ),
    id,
  )) as { x: number; y: number }

  await page.evaluate(({ id, point }) => window.harness.click(id, point.x, point.y), { id, point: link })
  await expect.poll(async () => (await state(id))?.url).toContain("/next")

  await expect(card.locator('[data-slot="browser-back"]')).toBeEnabled()
  await card.locator('[data-slot="browser-back"]').click()
  await expect.poll(async () => (await state(id))?.url).toContain("/fixture")

  await card.locator('[data-slot="browser-forward"]').click()
  await expect.poll(async () => (await state(id))?.url).toContain("/next")

  // Reload keeps the page and the tab, and moves no history.
  await page.evaluate((id) => window.harness.viewEval(id, "document.title = 'before reload'"), id)
  await card.locator('[data-slot="browser-reload"]').click()
  await expect.poll(async () => (await state(id))?.title).toBe(`Second page ${TAB_A}`)
  expect(await views()).toHaveLength(1)

  await shot("history", (await page.screenshot()).toString("base64"), "component")
})

test("the user scrolls the page in both directions", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  // A wheel turned away from the reader, which Chromium reports as a negative delta.
  await page.evaluate((id) => window.harness.wheel(id, 0, -400, 200, 200), id)
  await expect.poll(() => page.evaluate((id) => window.harness.viewEval(id, "window.scrollY"), id)).toBeGreaterThan(0)

  await page.evaluate((id) => window.harness.wheel(id, -300, 0, 200, 200), id)
  await expect.poll(() => page.evaluate((id) => window.harness.viewEval(id, "window.scrollX"), id)).toBeGreaterThan(0)

  // Scrolling inside the page moves no chrome: the page stays where the card put it.
  await presented(id, "card-a")
})

test("the user types, submits a form, and moves focus with Tab", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  await page.evaluate((id) => window.harness.viewEval(id, "document.getElementById('name').focus()"), id)
  await page.evaluate((id) => window.harness.type(id, "Ada"), id)
  await expect
    .poll(() => page.evaluate((id) => window.harness.viewEval(id, "document.getElementById('name').value"), id))
    .toBe("Ada")

  await page.evaluate((id) => window.harness.key(id, "Enter"), id)

  await expect
    .poll(() => page.evaluate((id) => window.harness.viewEval(id, "document.getElementById('submitted').textContent"), id))
    .toBe("submitted:Ada")

  // Tab walks the page's own focus order.
  await page.evaluate((id) => window.harness.key(id, "Tab"), id)
  await expect
    .poll(() => page.evaluate((id) => window.harness.viewEval(id, "document.activeElement.tagName"), id))
    .not.toBe("BODY")
})

test("the user picks an option and selects text", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  await page.evaluate((id) => window.harness.viewEval(id, "document.getElementById('choice').focus()"), id)
  await page.evaluate((id) => window.harness.key(id, "Down"), id)
  await expect
    .poll(() => page.evaluate((id) => window.harness.viewEval(id, "document.getElementById('chosen').textContent"), id))
    .toBe("chosen:beta")

  // Select-all and copy through the page's own shortcuts, then read what the clipboard got.
  await page.evaluate((id) => window.harness.viewEval(id, "document.body.focus()"), id)
  await page.evaluate(({ id, command }) => window.harness.key(id, "A", [command]), { id, command })
  await expect
    .poll(() => page.evaluate((id) => window.harness.viewEval(id, "window.getSelection().toString()"), id))
    .toContain("HARNESS FIXTURE")

  await page.evaluate(({ id, command }) => window.harness.key(id, "C", [command]), { id, command })
  await expect.poll(() => page.evaluate(() => window.harness.clipboard())).toContain("HARNESS FIXTURE")
})

test("a redirect lands in the same page and leaves one visit in its history", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  const origin = new URL(await page.evaluate(() => window.harness.fixtureURL())).origin
  await page.evaluate(({ id, url }) => window.harness.navigate(id, url), { id, url: `${origin}/redirect?tab=${TAB_A}` })

  await expect.poll(async () => (await state(id))?.url).toContain("/next")

  // Back reaches the document the redirect started from, not the redirect itself.
  await page.locator('[data-card="card-a"] [data-slot="browser-back"]').click()
  await expect.poll(async () => (await state(id))?.url).toContain("/fixture")
})

test("an OIDC redirect keeps its HttpOnly SameSite cookie through navigation, reload, and logout", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!
  const origin = new URL(await page.evaluate(() => window.harness.fixtureURL())).origin

  await page.evaluate(({ id, url }) => window.harness.navigate(id, url), {
    id,
    url: `${origin}/oidc/authorize`,
  })
  await expect.poll(async () => (await state(id))?.title).toBe("OIDC authenticated")

  await page.locator('[data-card="card-a"] [data-slot="browser-reload"]').click()
  await expect.poll(async () => (await state(id))?.title).toBe("OIDC authenticated")

  await page.evaluate(({ id, url }) => window.harness.navigate(id, url), { id, url: `${origin}/oidc/logout` })
  await expect.poll(async () => (await state(id))?.title).toBe("OIDC signed out")
})

test("a page cannot leave the embedded browser through a new window", async () => {
  const fixtureURL = await page.evaluate(() => window.harness.fixtureURL())
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A }))!

  await page.evaluate(
    ({ id, url }) => window.harness.navigate(id, url),
    { id, url: `${new URL(fixtureURL).origin}/popup` },
  )

  // The window request was refused, so the page stays where it is.
  await expect
    .poll(() => page.evaluate((id) => window.harness.viewEval(id, "document.getElementById('result')?.textContent"), id))
    .toBe("blocked")
  expect(await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().length)).toBe(1)
  expect((await state(id))?.url).toContain("/popup")
})

test("a handoff the backend has not answered is not the user's yet", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A, handoff: "slow" }))!
  const card = page.locator('[data-card="card-a"]')

  await card.getByText("Take Control").click()

  await expect(card.locator('[data-component="embedded-browser-card"]')).toHaveAttribute(
    "data-control-state",
    "TRANSITIONING",
  )
  await expect(card.getByRole("button", { name: /Take Control/ })).toBeDisabled()
  await expect(card.getByText("Return to AI")).toBeHidden()
  // The page is untouched while the answer is outstanding.
  expect((await state(id))?.visible).toBe(true)
})

test("a refused handoff says why and leaves the agent in control", async () => {
  await open(TAB_A)
  await mount("card-a", { tabID: TAB_A, handoff: "refuse" })
  const card = page.locator('[data-card="card-a"]')

  await card.getByText("Take Control").click()

  await expect(card.locator('[data-component="embedded-browser-card"]')).toHaveAttribute("data-control-state", "ERROR")
  await expect(card.locator('[data-slot="embedded-browser-request-error"]')).toBeVisible()
  await expect(card.getByText("Take Control")).toBeVisible()
  expect(await page.evaluate(() => window.harnessUI.ownership())).toEqual([])
  await shot("handoff-refused", (await page.screenshot()).toString("base64"), "component")
})

test("a navigation the host refuses says so and keeps the page", async () => {
  await open(TAB_A)
  const id = (await mount("card-a", { tabID: TAB_A, history: "refuse" }))!
  const card = page.locator('[data-card="card-a"]')
  const before = (await state(id))!

  await card.locator('[data-slot="browser-back"]').click()

  await expect(card.locator('[data-slot="embedded-browser-request-error"]')).toBeVisible()
  const after = (await state(id))!
  expect(after.url).toBe(before.url)
})
