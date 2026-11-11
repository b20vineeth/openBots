import { expect, test } from "bun:test"
import { RAIL_WIDTH, SIDEBAR_PANEL_WIDTH, TITLEBAR_EDGE_INSET, tabStripLeadingWidth } from "./tab-strip-offset"

test("the strip starts after the rail when the sidebar is collapsed", () => {
  expect(tabStripLeadingWidth(true)).toBe(`calc(${RAIL_WIDTH} - ${TITLEBAR_EDGE_INSET}px)`)
})

test("the strip starts at the workspace edge when the sidebar is expanded", () => {
  expect(tabStripLeadingWidth(false)).toBe(
    `calc(${RAIL_WIDTH} + ${SIDEBAR_PANEL_WIDTH} - ${TITLEBAR_EDGE_INSET}px)`,
  )
})
