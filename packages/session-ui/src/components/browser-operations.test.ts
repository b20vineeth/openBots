import { expect, test } from "bun:test"
import { browserOperationLabel, browserOperations, browserToolName } from "./browser-operations"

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
