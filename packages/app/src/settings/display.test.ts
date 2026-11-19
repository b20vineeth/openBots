import { describe, expect, test } from "bun:test"
import {
  APP_ZOOM,
  CHAT_FONT_SIZE,
  MENU_FONT_SIZE,
  clampChatFontSize,
  clampMenuFontSize,
  clampZoomPercent,
  zoomFactor,
  zoomPercent,
} from "./display"

describe("display preferences", () => {
  test("chat font stays within 11-14px", () => {
    expect(CHAT_FONT_SIZE.default).toBe(13)
    expect(clampChatFontSize(8)).toBe(11)
    expect(clampChatFontSize(11)).toBe(11)
    expect(clampChatFontSize(13)).toBe(13)
    expect(clampChatFontSize(14)).toBe(14)
    expect(clampChatFontSize(20)).toBe(14)
    expect(clampChatFontSize(12.6)).toBe(13)
  })

  test("menu font stays within 11-15px", () => {
    expect(MENU_FONT_SIZE.default).toBe(13)
    expect(clampMenuFontSize(8)).toBe(11)
    expect(clampMenuFontSize(15)).toBe(15)
    expect(clampMenuFontSize(18)).toBe(15)
  })

  test("zoom is stored as a 5% step between 80 and 120", () => {
    expect(APP_ZOOM.default).toBe(100)
    expect(clampZoomPercent(75)).toBe(80)
    expect(clampZoomPercent(130)).toBe(120)
    expect(clampZoomPercent(103)).toBe(105)
    expect(clampZoomPercent(107)).toBe(105)
    expect(clampZoomPercent(Number.NaN)).toBe(100)
  })

  test("zoom factor round-trips", () => {
    expect(zoomFactor(80)).toBeCloseTo(0.8)
    expect(zoomFactor(120)).toBeCloseTo(1.2)
    expect(zoomPercent(1)).toBe(100)
    expect(zoomPercent(0.9)).toBe(90)
    expect(zoomPercent(1.23)).toBe(120)
  })
})
