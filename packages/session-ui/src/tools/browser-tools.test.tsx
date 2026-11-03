import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { isServer, render } from "solid-js/web"
import type { JSX } from "solid-js"
import { DialogProvider } from "@openbots/ui/context/dialog"
import { DataProvider } from "../context/data"
import { browserOperations, browserToolName } from "../components/browser-operations"
import { ToolRegistry, type ToolProps } from "./tool-renderer"

beforeAll(() => {
  GlobalRegistrator.register()
  // happy-dom omits the legacy clipboard path the copy button falls back to.
  Object.assign(document, { execCommand: () => true })
})
afterAll(() => GlobalRegistrator.unregister())

function show(name: string, props: Pick<ToolProps, "input"> & Partial<ToolProps>) {
  const container = document.createElement("div")
  document.body.appendChild(container)

  const component = ToolRegistry.render(name)!
  // SAFETY: the registry returns the component it registered for this tool, which takes ToolProps.
  const Tool = component as (props: ToolProps) => JSX.Element
  // `Dynamic` would pass the component as a plain value in this test runtime, so call it directly.
  const dispose = render(
    () => (
      <DialogProvider>
        <DataProvider data={{ session: [], session_status: {}, session_diff: {} }} directory=".">
          {Tool({ metadata: {}, status: "completed", ...props, tool: name })}
        </DataProvider>
      </DialogProvider>
    ),
    container,
  )

  return { container, dispose }
}

test("page operations share one row and observations do not", () => {
  for (const operation of browserOperations) expect(ToolRegistry.render(browserToolName(operation.name))).toBeDefined()

  expect(ToolRegistry.render("browser_navigate")).toBe(ToolRegistry.render("browser_click"))
  expect(ToolRegistry.render("browser_snapshot")).toBe(ToolRegistry.render("browser_console"))
  expect(ToolRegistry.render("browser_navigate")).not.toBe(ToolRegistry.render("browser_snapshot"))
})

test("an observation keeps its result as a row instead of a second viewport", () => {
  if (isServer) return
  const { container, dispose } = show("browser_snapshot", {
    input: { tabID: "tab_1" },
    output: 'button "Submit"',
    open: true,
  })

  expect(container.querySelector('[data-component="embedded-browser-card"]')).toBeNull()
  expect(container.textContent).toContain("snapshot")
  expect(container.textContent).toContain('button "Submit"')

  dispose()
  container.remove()
})

test("a code mode page call records the page from the part the agent actually produced", () => {
  if (isServer) return
  const tabID = "tab_11111111-1111-4111-8111-111111111111"
  const { container, dispose } = show("execute", {
    sessionID: "ses_test",
    input: { code: 'await tools.browser.tabs.open({ url: "https://example.com" })' },
    metadata: {
      toolCalls: [{ tool: "browser.tabs.open", status: "completed", input: { url: "https://example.com" } }],
    },
    status: "completed",
  })

  // The page stays in the side panel; the message keeps one compact row and the way in to it.
  expect(container.querySelector('[data-component="embedded-browser-card"]')).toBeNull()
  expect(container.querySelector('[data-slot="browser-open-panel"]')).not.toBeNull()
  expect(container.textContent).toContain("tabs.open")

  dispose()
  container.remove()

  // A run that only observed the page stays a row: it must not stack a second viewport.
  const observed = show("execute", {
    input: { code: 'await tools.browser.snapshot({ tabID: "' + tabID + '" })' },
    metadata: { toolCalls: [{ tool: "browser.snapshot", status: "completed", input: { tabID } }] },
    status: "completed",
  })

  expect(observed.container.querySelector('[data-component="embedded-browser-card"]')).toBeNull()
  expect(observed.container.textContent).toContain("Execute")

  observed.dispose()
  observed.container.remove()
})

test("a file preview shows its file instead of a page", () => {
  if (isServer) return
  const { container, dispose } = show("browser_preview", { input: { path: "dist/index.html" }, open: true })

  expect(container.querySelector('[data-component="embedded-browser-card"]')).toBeNull()
  expect(container.textContent).toContain("preview")

  dispose()
  container.remove()
})
