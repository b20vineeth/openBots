import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { createSignal } from "solid-js"
import { isServer, render } from "solid-js/web"
import { EmbeddedBrowser, type BrowserBridgeLayout } from "./embedded-browser"

beforeAll(() => GlobalRegistrator.register())
afterAll(() => GlobalRegistrator.unregister())

test("renders embedded browser with default url and read-only text", () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const dispose = render(() => <EmbeddedBrowser url="https://example.com" />, container)

  expect(container.textContent).toContain("https://example.com")
  const card = container.querySelector('[data-component="embedded-browser-card"]')
  expect(card).not.toBeNull()

  dispose()
  container.remove()
})

test("handles expand and collapse state toggling", () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const [expanded, setExpanded] = createSignal(false)
  const dispose = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        expanded={expanded()}
        onExpandedChange={setExpanded}
      />
    ),
    container,
  )

  const card = container.querySelector('[data-component="embedded-browser-card"]')
  expect(card?.getAttribute("data-expanded")).toBeNull()

  // Find expand button
  const expandButton = container.querySelector('[data-slot="embedded-browser-header"] button')
  expect(expandButton).not.toBeNull()
  ;(expandButton as HTMLButtonElement).click()

  expect(expanded()).toBe(true)

  dispose()
  container.remove()
})

test("calls onDismiss when close button clicked", () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  let closed = false
  const handleClose = () => {
    closed = true
  }

  const dispose = render(
    () => EmbeddedBrowser({ url: "https://example.com/close-test", onDismiss: handleClose }),
    container,
  )

  const buttons = container.querySelectorAll('[data-slot="embedded-browser-header"] button')
  expect(buttons.length).toBe(2) // expand and close
  ;(buttons[1] as HTMLButtonElement).click()

  expect(closed).toBe(true)

  dispose()
  container.remove()
})

test("displays error state when error is passed", () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const dispose = render(
    () => <EmbeddedBrowser url="https://example.com" error="Failed to connect to host" />,
    container,
  )

  const errorDiv = container.querySelector('[data-slot="embedded-browser-error"]')
  expect(errorDiv).not.toBeNull()
  expect(errorDiv?.textContent).toContain("Failed to connect to host")

  dispose()
  container.remove()
})

test("synchronizes layout with bridge.embed", () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const layouts: { id: string; layout?: BrowserBridgeLayout }[] = []
  const mockBridge = {
    embed: (id: string, layout?: BrowserBridgeLayout) => {
      layouts.push({ id, layout })
    },
  }

  const dispose = render(
    () => <EmbeddedBrowser url="https://example.com" embedID="test-embed-1" bridge={mockBridge} />,
    container,
  )

  expect(layouts.length).toBeGreaterThan(0)
  expect(layouts[0].id).toBe("test-embed-1")

  dispose()
  container.remove()
})
