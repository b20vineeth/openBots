import { expect, test } from "bun:test"
import { browserCardTabID, browserOperationLabel, browserOperations, browserTabID, browserToolName } from "./browser-operations"

test("only operations that show or change the page present a viewport", () => {
  const viewports = browserOperations.filter((operation) => operation.viewport).map((operation) => operation.name)

  expect(viewports).toEqual([
    "tabs.open",
    "tabs.focus",
    "navigate",
    "back",
    "forward",
    "reload",
    "click",
    "hover",
    "drag",
    "fill",
    "select",
    "check",
    "press",
    "scroll",
  ])
})

test("each operation registers one tool name that reports back to it", () => {
  const names = browserOperations.map((operation) => browserOperationLabel(browserToolName(operation.name)))

  expect(new Set(names).size).toBe(browserOperations.length)
  expect(names).toEqual(browserOperations.map((operation) => operation.name))
})

test("reports no operation for a tool that is not one", () => {
  expect(browserOperationLabel("browser_snapshot")).toBe("snapshot")
  expect(browserOperationLabel("browser_tabs_open")).toBe("tabs.open")
  expect(browserOperationLabel("browser")).toBeUndefined()
})

test("only a tab ID names a tab for a card to lease", () => {
  expect(browserTabID("tab_11111111-1111-4111-8111-111111111111")).toBe("tab_11111111-1111-4111-8111-111111111111")
  for (const value of [undefined, null, 42, "", "tab_", "tab-not-a-uuid", "Tab_11111111-1111-4111-8111-111111111111", "./tab_1"])
    expect(browserTabID(value)).toBeUndefined()
})

test("a card takes the tab its operation reported before the one its input guessed", () => {
  const reported = { tabID: "tab_11111111-1111-4111-8111-111111111111" }
  const guessed = { tabID: "tab_22222222-2222-4222-8222-222222222222" }

  expect(browserCardTabID(reported, guessed)).toBe(reported.tabID)
  // `browser.tabs.open` names no tab, so the report is the only identity there is.
  expect(browserCardTabID(reported, {})).toBe(reported.tabID)
  // An operation that reported nothing usable falls back to the tab it was told to use.
  expect(browserCardTabID({ tabID: "tab-not-a-uuid" }, guessed)).toBe(guessed.tabID)
  expect(browserCardTabID({}, {})).toBeUndefined()
})
