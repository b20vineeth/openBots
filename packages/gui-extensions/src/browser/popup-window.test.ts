import { describe, expect, test } from "bun:test"
import { POPUP_TOOLBAR_HEIGHT, popupAction, popupPosition, popupSize, popupToolbarHTML } from "./popup-window"

describe("popup toolbar actions", () => {
  test("reads an action with its repeat counter", () => {
    expect(popupAction("#back-1")).toBe("back")
    expect(popupAction("#external-12")).toBe("external")
    expect(popupAction("#retry-3")).toBe("retry")
  })

  test("ignores hashes that name no action", () => {
    expect(popupAction("")).toBeUndefined()
    expect(popupAction("#navigate-1")).toBeUndefined()
    expect(popupAction("#backdrop-1")).toBeUndefined()
  })
})

describe("popup geometry", () => {
  const display = { x: 0, y: 0, width: 1920, height: 1080 }

  test("uses a compact default and clamps a page's request to the display", () => {
    expect(popupSize(undefined, display)).toEqual({ width: 960, height: 720 })
    expect(popupSize({ width: 100, height: 100 }, display)).toEqual({ width: 420, height: 320 })
    expect(popupSize({ width: 4000, height: 3000 }, display)).toEqual({ width: 1920, height: 1080 })
  })

  test("stays usable on a display smaller than the minimum", () => {
    expect(popupSize({ width: 900, height: 700 }, { width: 300, height: 200 })).toEqual({
      width: 300,
      height: 200,
    })
  })

  test("centers on the opener's display", () => {
    expect(popupPosition({ width: 800, height: 600 }, { x: 100, y: 50, width: 1000, height: 800 })).toEqual({
      x: 200,
      y: 150,
    })
  })
})

describe("popup toolbar markup", () => {
  const html = popupToolbarHTML()

  test("carries every control the popup promises", () => {
    for (const action of ["back", "forward", "reload", "external", "close", "retry"])
      expect(html).toContain(`data-action="${action}"`)
    expect(html).toContain('id="title"')
    expect(html).toContain('id="address"')
    expect(html).toContain('id="favicon"')
    expect(html).toContain("__openbots")
  })

  test("is locked down and leaves room for the page below the toolbar", () => {
    expect(html).toContain("default-src 'none'")
    expect(html).toContain(`${POPUP_TOOLBAR_HEIGHT}px`)
    expect(html).toContain('[data-theme="dark"]')
  })
})
