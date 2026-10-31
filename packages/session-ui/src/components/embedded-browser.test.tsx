import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { createSignal } from "solid-js"
import { isServer, render } from "solid-js/web"
import { EmbeddedBrowser, type BrowserBridgeLayout } from "./embedded-browser"
import { claimPresenter, presenterCount, releasePresenter } from "./browser-presenters"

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
    () => <EmbeddedBrowser url="https://example.com" expanded={expanded()} onExpandedChange={setExpanded} />,
    container,
  )

  const card = container.querySelector('[data-component="embedded-browser-card"]')
  expect(card?.getAttribute("data-expanded")).toBeNull()

  // Find expand button (second button: take control is 1st, expand is 2nd)
  const buttons = container.querySelectorAll('[data-slot="embedded-browser-header"] button')
  const expandButton = Array.from(buttons).find(
    (b) => b.getAttribute("aria-label")?.includes("Expand") || b.getAttribute("title")?.includes("Expand"),
  )
  expect(expandButton).not.toBeUndefined()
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
  const closeButton = Array.from(buttons).find(
    (b) => b.getAttribute("aria-label")?.includes("Close") || b.getAttribute("title")?.includes("Close"),
  )
  expect(closeButton).not.toBeUndefined()
  ;(closeButton as HTMLButtonElement).click()

  expect(closed).toBe(true)

  dispose()
  container.remove()
})

test("supports user takeover and return control transitions", async () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const transitions: string[] = []
  const mockBridge = {
    embed: () => {},
    transitionOwnership: (sessionID: string, to: string) => {
      transitions.push(`${sessionID}:${to}`)
      return true
    },
  }

  let ownership = "AI_CONTROL"
  const dispose = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_test123"
        bridge={mockBridge as any}
        onOwnershipChange={(s) => {
          ownership = s
        }}
      />
    ),
    container,
  )

  const buttons = () => container.querySelectorAll('[data-slot="embedded-browser-header"] button')
  let takeControlButton = Array.from(buttons()).find((b) => b.textContent?.includes("Take Control"))
  expect(takeControlButton).not.toBeNull()
  if (!takeControlButton) return
  ;(takeControlButton as HTMLButtonElement).click()
  // Wait a microtask for Solid's reactive state to update
  await Promise.resolve()

  expect(ownership).toBe("USER_CONTROL")
  expect(transitions).toEqual(["ses_test123:USER_CONTROL"])

  let returnControlButton = Array.from(buttons()).find((b) => b.textContent?.includes("Return to AI"))
  expect(returnControlButton).toBeDefined()
  if (returnControlButton) {
    ;(returnControlButton as HTMLButtonElement).click()
    await Promise.resolve()
    expect(ownership).toBe("AI_CONTROL")
    expect(transitions).toEqual(["ses_test123:USER_CONTROL", "ses_test123:AI_CONTROL"])
  }

  dispose()
  container.remove()
})

test("keeps the agent in control when the backend refuses a takeover", async () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const changes: string[] = []
  const dispose = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_test123"
        bridge={{
          transitionOwnership: () => Promise.resolve(false),
        }}
        onOwnershipChange={(state) => changes.push(state)}
      />
    ),
    container,
  )

  const takeControl = Array.from(container.querySelectorAll("button")).find((button) =>
    button.textContent?.includes("Take Control"),
  )
  expect(takeControl).toBeDefined()
  ;(takeControl as HTMLButtonElement).click()
  await Promise.resolve()
  await Promise.resolve()

  expect(changes).toEqual([])
  expect((takeControl as HTMLButtonElement).style.display).not.toBe("none")

  dispose()
  container.remove()
})

test("presents the tab's host embed and gives the box back on unmount", async () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const presented: string[] = []
  const released: string[] = []
  const dispose = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_test123"
        tabID="tab_test"
        bridge={{
          resolveEmbed: async () => "embed-1",
          embed: (id: string) => presented.push(id),
          release: (id: string) => released.push(id),
        }}
      />
    ),
    container,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(presented).toContain("embed-1")

  dispose()
  expect(released).toEqual(["embed-1"])
  container.remove()
})

test("resolves the pane's focused tab when the tool names none", async () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const asked: (string | undefined)[] = []
  const presented: string[] = []
  const dispose = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_test123"
        bridge={{
          resolveEmbed: async (_sessionID: string, tabID?: string) => {
            asked.push(tabID)
            return "embed-focus"
          },
          embed: (id: string) => presented.push(id),
        }}
      />
    ),
    container,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(asked).toEqual([undefined])
  expect(presented).toContain("embed-focus")

  dispose()
  container.remove()
})

test("presents nothing when the session does not own the tab", async () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const presented: string[] = []
  const dispose = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_test123"
        tabID="tab_other"
        bridge={{
          resolveEmbed: async () => Promise.reject(new Error("browser.pane.unavailable")),
          embed: (id: string) => presented.push(id),
        }}
      />
    ),
    container,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(presented).toEqual([])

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

test("keeps one live viewport when a newer card takes over the page", async () => {
  if (isServer) return
  const older = document.createElement("div")
  document.body.append(older)

  const presented: string[] = []
  const released: string[] = []
  const dispose = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_shared"
        label="navigate"
        bridge={{
          resolveEmbed: async () => "embed-shared",
          embed: (id: string) => presented.push(id),
          release: (id: string) => released.push(id),
        }}
      />
    ),
    older,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(presented).toContain("embed-shared")

  // A newer action card takes the page, as mounting below this one would.
  const newer = claimPresenter("ses_shared")
  const held = presented.length

  // Scrolling reaches this card too, but the card without the page does not lay it out again.
  window.dispatchEvent(new Event("scroll"))
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(presented.length).toBe(held)

  // Handing the page back lays it out from the card that still shows it.
  releasePresenter(newer)
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(presented.length).toBeGreaterThan(held)

  // Unmounting while another card holds the page leaves the box alone.
  const stillHeld = claimPresenter("ses_shared")
  dispose()
  expect(released).toEqual([])

  releasePresenter(stillHeld)
  older.remove()
})

test("a card waiting for its page does not take the box from the card showing it", async () => {
  if (isServer) return
  const shown = document.createElement("div")
  const waiting = document.createElement("div")
  document.body.append(shown, waiting)

  const live: string[] = []
  const unresolved: string[] = []

  const disposeShown = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_handoff"
        label="navigate"
        bridge={{
          resolveEmbed: async () => "embed-live",
          embed: (id: string) => live.push(id),
        }}
      />
    ),
    shown,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(live).toContain("embed-live")
  expect(presenterCount("ses_handoff")).toBe(1)

  // The newer action's lookup has not answered, so it has no page to lay out yet.
  const disposeWaiting = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_handoff"
        label="click"
        bridge={{
          resolveEmbed: () => new Promise<string | undefined>(() => {}),
          embed: (id: string) => unresolved.push(id),
        }}
      />
    ),
    waiting,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))

  expect(unresolved).toEqual([])
  // The card still showing the page keeps the box; nothing hands it back to the pane.
  expect(presenterCount("ses_handoff")).toBe(1)
  expect(waiting.querySelector('[data-slot="embedded-browser-viewport"]')).toBeNull()

  disposeWaiting()
  disposeShown()
  waiting.remove()
  shown.remove()
})

test("two tabs in one session present one viewport at a time", async () => {
  if (isServer) return
  const first = document.createElement("div")
  const second = document.createElement("div")
  document.body.append(first, second)

  const firstTabs: string[] = []
  const secondTabs: string[] = []
  const disposeFirst = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com/a"
        sessionID="ses_tabs"
        tabID="tab_a"
        bridge={{ resolveEmbed: async () => "embed-a", embed: (id: string) => firstTabs.push(id) }}
      />
    ),
    first,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(firstTabs).toContain("embed-a")

  const disposeSecond = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com/b"
        sessionID="ses_tabs"
        tabID="tab_b"
        bridge={{ resolveEmbed: async () => "embed-b", embed: (id: string) => secondTabs.push(id) }}
      />
    ),
    second,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))

  // Both tabs have pages, but the newer card holds the one native box.
  expect(secondTabs).toContain("embed-b")
  expect(presenterCount("ses_tabs")).toBe(2)
  const firstHeld = firstTabs.length
  window.dispatchEvent(new Event("scroll"))
  expect(firstTabs.length).toBe(firstHeld)

  // Closing it hands the box back to the tab that is still open.
  disposeSecond()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(firstTabs.length).toBeGreaterThan(firstHeld)

  disposeFirst()
  first.remove()
  second.remove()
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
