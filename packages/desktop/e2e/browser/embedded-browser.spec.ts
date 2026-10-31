import { _electron as electron, expect, test, type ElectronApplication, type Page } from "@playwright/test"
import electronPath from "electron"
import { mkdir, writeFile } from "node:fs/promises"
import path from "node:path"

const shots = path.join(import.meta.dirname, "..", "..", "..", "..", "node_modules", ".cache", "browser-e2e")
const main = path.join(import.meta.dirname, "out", "main", "index.mjs")

type Rect = { x: number; y: number; width: number; height: number }

let app: ElectronApplication
let page: Page
/** The window's zoom: native views take DIPs while the renderer measures CSS px. */
let zoom = 1

const state = (id: string) => page.evaluate((id) => window.harness.state(id), id)
const views = () => page.evaluate(() => window.harness.views())
const near = (actual: number, expected: number, tolerance = 2) => Math.abs(actual - expected) <= tolerance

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

/** Waits until a view is on screen exactly where the card's viewport is. */
async function presented(key: string) {
  await expect
    .poll(
      async () => {
        const target = await box(key)
        if (!target) return false
        for (const id of await views()) {
          const value = await state(id)
          if (value?.visible && near(value.bounds.y, target.y) && near(value.bounds.width, target.width)) return true
        }
        return false
      },
      { timeout: 15_000 },
    )
    .toBe(true)

  const target = (await box(key))!
  for (const id of await views()) {
    const value = await state(id)
    if (value && near(value.bounds.y, target.y)) return id
  }
  throw new Error("no presented view")
}

/** Mounts a card and waits for the page it asks for to be laid out where its viewport is. */
async function mount(key: string, mount: { tabID: string; label?: string; resolve?: "page" | "none" | "pending" }) {
  await page.evaluate(({ key, mount }) => window.harnessUI.mount(key, mount), { key, mount })
  if (mount.resolve === "none" || mount.resolve === "pending") return undefined

  return presented(key)
}

async function shot(name: string, data: string) {
  await mkdir(shots, { recursive: true })
  await writeFile(path.join(shots, `${name}.png`), Buffer.from(data, "base64"))
}

test.beforeEach(async () => {
  app = await electron.launch({ executablePath: electronPath as unknown as string, args: [main] })
  page = await app.firstWindow()
  await page.waitForFunction(() => typeof window.harnessUI !== "undefined")
  zoom = await app.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows()[0]!.webContents.getZoomFactor())
})

test.afterEach(async () => {
  await app?.close()
})

test("a real Chromium page renders where the chat card asks for it", async () => {
  const id = (await mount("card-a", { tabID: "tab-a", label: "navigate" }))!

  const value = (await state(id))!
  const target = (await box("card-a"))!

  expect(near(value.bounds.x, target.x)).toBe(true)
  expect(near(value.bounds.y, target.y)).toBe(true)
  expect(near(value.bounds.width, target.width)).toBe(true)
  expect(near(value.bounds.height, target.height)).toBe(true)
  expect(value.url).toContain("/fixture")
  expect(value.title).toBe("Harness fixture")

  await shot("card", (await page.screenshot()).toString("base64"))
  await shot("page", (await page.evaluate((id) => window.harness.capture(id), id))!)
  const windowShot = await page.evaluate(() => window.harness.windowShot())
  if (windowShot) await shot("window", windowShot)
})

test("the page follows the chat as it scrolls", async () => {
  const id = (await mount("card-a", { tabID: "tab-a" }))!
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
  const id = (await mount("card-a", { tabID: "tab-a" }))!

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
  const id = (await mount("card-a", { tabID: "tab-a" }))!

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
  const id = (await mount("card-a", { tabID: "tab-a" }))!
  const held = (await state(id))!

  // A lookup that never answers, and one that answers with no page this session owns.
  await mount("card-pending", { tabID: "tab-pending", resolve: "pending" })
  await expect.poll(() => page.evaluate(() => window.harnessUI.viewportRect("card-pending"))).toBeUndefined()
  expect((await state(id))!.bounds).toEqual(held.bounds)

  await mount("card-none", { tabID: "tab-missing", resolve: "none" })
  await expect.poll(() => page.evaluate(() => window.harnessUI.viewportRect("card-none"))).toBeUndefined()
  expect((await state(id))!.bounds).toEqual(held.bounds)
})

test("a second resolved card takes the page and the first card stops presenting", async () => {
  await mount("card-a", { tabID: "tab-a" })
  const second = (await mount("card-b", { tabID: "tab-b", label: "click" }))!

  await expect.poll(views).toHaveLength(2)
  const target = (await box("card-b"))!
  const value = (await state(second))!
  expect(value.visible).toBe(true)
  expect(near(value.bounds.y, target.y)).toBe(true)

  // The older card keeps its record but no longer shows a viewport.
  await expect.poll(() => page.evaluate(() => window.harnessUI.viewportRect("card-a"))).toBeUndefined()
  await shot("takeover", (await page.screenshot()).toString("base64"))
})

test("take control and return to AI switch ownership", async () => {
  const id = (await mount("card-a", { tabID: "tab-a" }))!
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
  await shot("user-control", (await page.screenshot()).toString("base64"))
})

test("expanding the card grows the page with it", async () => {
  const id = (await mount("card-a", { tabID: "tab-a" }))!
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
  const id = (await mount("card-a", { tabID: "tab-a" }))!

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
  const id = (await mount("card-a", { tabID: "tab-a" }))!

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
  const id = (await mount("card-a", { tabID: "tab-a" }))!

  await page.evaluate(() => window.harnessUI.unmount("card-a"))
  await expect.poll(async () => (await state(id))?.visible).toBe(false)
  expect(await views()).toHaveLength(1)

  await mount("card-a", { tabID: "tab-a", label: "click" })

  const target = (await box("card-a"))!
  const value = (await state(id))!
  expect(value.visible).toBe(true)
  expect(near(value.bounds.y, target.y)).toBe(true)
})

test("closing a card releases its page", async () => {
  await mount("card-a", { tabID: "tab-a" })

  await page.evaluate(() => window.harnessUI.unmount("card-a"))
  await page.evaluate(() => window.harness.close("tab-a"))

  await expect.poll(views).toHaveLength(0)
})
