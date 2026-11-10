import { describe, expect, test } from "bun:test"
import { windowFrameOptions } from "./chrome"

const overlay = { color: "#00000000", symbolColor: "black", height: 44 }

describe("windowFrameOptions", () => {
  test("keeps native macOS traffic lights in the hiddenInset position", () => {
    expect(windowFrameOptions("darwin", overlay)).toEqual({ titleBarStyle: "hiddenInset" })
  })

  test("keeps the Windows caption buttons over a frameless window", () => {
    expect(windowFrameOptions("win32", overlay)).toEqual({
      frame: false,
      titleBarStyle: "hidden",
      titleBarOverlay: overlay,
    })
  })

  test("leaves Linux to the native window manager", () => {
    expect(windowFrameOptions("linux", overlay)).toEqual({})
  })
})
