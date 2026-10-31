import { expect, test } from "bun:test"
import {
  browserCardTabID,
  browserExecutePage,
  browserOperationLabel,
  browserOperations,
  browserTabID,
  browserToolName,
} from "./browser-operations"

const tabID = "tab_11111111-1111-4111-8111-111111111111"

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

test("a code mode row reports the same operation as the registered tool", () => {
  // The agent reaches browser tools through the Code Mode catalog, whose paths keep the dots.
  expect(browserOperationLabel("browser.tabs.open")).toBe("tabs.open")
  expect(browserOperationLabel("browser.tabs.list")).toBe("tabs.list")
  expect(browserOperationLabel("browser.navigate")).toBe("navigate")
  expect(browserOperationLabel("browser.files.upload")).toBe("files.upload")
  expect(browserOperationLabel("browser_files_list")).toBe("files.list")
  expect(browserOperationLabel("browser")).toBeUndefined()
  expect(browserOperationLabel("browsers")).toBeUndefined()
  expect(browserOperationLabel("read")).toBeUndefined()
})

test("a code mode part presents the newest page call, not an observation", () => {
  const call = (tool: string, input: Record<string, unknown> = {}, status = "completed") => ({ tool, input, status })

  expect(browserExecutePage({})).toBeUndefined()
  expect(browserExecutePage({ toolCalls: [call("browser.snapshot", { tabID })] })).toBeUndefined()
  expect(browserExecutePage({ toolCalls: [call("read", { path: "a.ts" })] })).toBeUndefined()

  expect(
    browserExecutePage({
      toolCalls: [
        call("browser.tabs.open", { url: "https://example.com/" }),
        call("browser.snapshot", { tabID }),
        call("browser.click", { tabID, ref: "e1" }),
      ],
    }),
  ).toEqual({
    // The card needs the page and the tab, not the element the call acted on.
    input: { tabID, url: "https://example.com/" },
    metadata: { tabID },
    operation: "click",
    status: "completed",
  })

  // An opened page names no tab, so the card follows the one the host resolves for it.
  expect(browserExecutePage({ toolCalls: [call("browser.tabs.open", { url: "https://example.com/" }, "running")] }))
    .toEqual({ input: { url: "https://example.com/" }, metadata: {}, operation: "tabs.open", status: "running" })

  // Only an exact tab ID names a tab, and a failure keeps it so the card can report on that page.
  expect(browserExecutePage({ toolCalls: [call("browser.navigate", { tabID: "tab-not-a-tab" }, "error")] })).toEqual({
    input: { tabID: "tab-not-a-tab" },
    metadata: {},
    operation: "navigate",
    status: "error",
  })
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
