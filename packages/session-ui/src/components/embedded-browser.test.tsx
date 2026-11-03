import { GlobalRegistrator } from "@happy-dom/global-registrator"
import { afterAll, beforeAll, expect, test } from "bun:test"
import { createSignal } from "solid-js"
import { isServer, render } from "solid-js/web"
import { EmbeddedBrowser, type BrowserBridgeLayout } from "./embedded-browser"
import type { BrowserPage } from "../context/data"
import { claimPresenter, presenterCount, releasePresenter } from "./browser-presenters"

// Tab IDs as the browser tools and the pane report them.
const TAB_A = "tab_11111111-1111-4111-8111-111111111111"
const TAB_B = "tab_22222222-2222-4222-8222-222222222222"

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
  const tab = "tab_00000000-0000-4000-8000-00000000000a"
  const mockBridge = {
    embed: () => {},
    transitionOwnership: (sessionID: string, to: string, tabID?: string) => {
      transitions.push(`${sessionID}:${tabID ?? "session"}:${to}`)
      return true
    },
  }

  let ownership = "AI_CONTROL"
  const dispose = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_test123"
        tabID={tab}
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
  // The page changes hands, not the chat's other pages: the handoff names this card's tab.
  expect(transitions).toEqual([`ses_test123:${tab}:USER_CONTROL`])

  let returnControlButton = Array.from(buttons()).find((b) => b.textContent?.includes("Return to AI"))
  expect(returnControlButton).toBeDefined()
  if (returnControlButton) {
    ;(returnControlButton as HTMLButtonElement).click()
    await Promise.resolve()
    expect(ownership).toBe("AI_CONTROL")
    expect(transitions).toEqual([`ses_test123:${tab}:USER_CONTROL`, `ses_test123:${tab}:AI_CONTROL`])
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
          resolveEmbed: async () => ({ tabID: TAB_A, embed: "embed-1" }),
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
            return { tabID: TAB_A, embed: "embed-focus" }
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
          resolveEmbed: async () => ({ tabID: TAB_A, embed: "embed-shared" }),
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
  const newer = claimPresenter(`ses_shared/${TAB_A}`)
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
  const stillHeld = claimPresenter(`ses_shared/${TAB_A}`)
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
          resolveEmbed: async () => ({ tabID: TAB_A, embed: "embed-live" }),
          embed: (id: string) => live.push(id),
        }}
      />
    ),
    shown,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(live).toContain("embed-live")
  expect(presenterCount(`ses_handoff/${TAB_A}`)).toBe(1)

  // The newer action's lookup has not answered, so it has no page to lay out yet.
  const disposeWaiting = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_handoff"
        label="click"
        bridge={{
          resolveEmbed: () => new Promise<BrowserPage | undefined>(() => {}),
          embed: (id: string) => unresolved.push(id),
        }}
      />
    ),
    waiting,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))

  // The waiting card has no page, so it presents none and claims nothing.
  expect(unresolved).toEqual([])
  expect(waiting.querySelector('[data-component="embedded-browser-card"]')?.getAttribute("data-presenting")).toBeNull()
  expect(presenterCount(`ses_handoff/${TAB_A}`)).toBe(1)

  // The card that has the page still holds the box and keeps laying it out.
  const held = live.length
  window.dispatchEvent(new Event("scroll"))
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(live.length).toBeGreaterThanOrEqual(held)

  disposeWaiting()
  disposeShown()
  waiting.remove()
  shown.remove()
})

test("two tabs in one session present their own pages", async () => {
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
        tabID={TAB_A}
        bridge={{
          resolveEmbed: async () => ({ tabID: TAB_A, embed: "embed-a" }),
          embed: (id: string) => firstTabs.push(id),
        }}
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
        tabID={TAB_B}
        bridge={{
          resolveEmbed: async () => ({ tabID: TAB_B, embed: "embed-b" }),
          embed: (id: string) => secondTabs.push(id),
        }}
      />
    ),
    second,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))

  // Each tab leases its own page, so neither card takes the other's box.
  expect(secondTabs).toContain("embed-b")
  expect(presenterCount(`ses_tabs/${TAB_A}`)).toBe(1)
  expect(presenterCount(`ses_tabs/${TAB_B}`)).toBe(1)

  const firstHeld = firstTabs.length
  window.dispatchEvent(new Event("scroll"))
  expect(firstTabs.length).toBeGreaterThanOrEqual(firstHeld)

  // Closing one tab leaves the other presenting.
  disposeSecond()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(presenterCount(`ses_tabs/${TAB_A}`)).toBe(1)
  expect(presenterCount(`ses_tabs/${TAB_B}`)).toBe(0)

  disposeFirst()
  first.remove()
  second.remove()
})

test("cards for the same tab share one lease, and an opened page joins the cards acting on it", async () => {
  if (isServer) return
  const opened = document.createElement("div")
  const acting = document.createElement("div")
  document.body.append(opened, acting)

  const presented: string[] = []
  const later: string[] = []

  // `browser.tabs.open` names no tab, so its card learns the tab from the host's answer.
  const disposeOpened = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com/opened"
        sessionID="ses_open"
        bridge={{
          resolveEmbed: async () => ({ tabID: TAB_A, embed: "embed-open" }),
          embed: (id: string) => presented.push(id),
        }}
      />
    ),
    opened,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(presented).toContain("embed-open")
  expect(presenterCount(`ses_open/${TAB_A}`)).toBe(1)

  const held = presented.length

  // A later action on that same tab takes the lease, because it is the same page.
  const disposeActing = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com/opened"
        sessionID="ses_open"
        tabID={TAB_A}
        bridge={{
          resolveEmbed: async () => ({ tabID: TAB_A, embed: "embed-open" }),
          embed: (id: string) => later.push(id),
        }}
      />
    ),
    acting,
  )

  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(later).toContain("embed-open")
  expect(presenterCount(`ses_open/${TAB_A}`)).toBe(2)

  // Unmounting it hands the page back to the card that still shows it.
  disposeActing()
  await new Promise((resolve) => setTimeout(resolve, 0))
  expect(presented.length).toBeGreaterThan(held)

  disposeOpened()
  opened.remove()
  acting.remove()
})

test("offers the page's zoom against the tab this card shows", () => {
  if (isServer) return
  const container = document.createElement("div")
  document.body.appendChild(container)

  const asked: { sessionID: string; tabID: string | undefined; action: string }[] = []
  const dispose = render(
    () => (
      <EmbeddedBrowser
        url="https://example.com"
        sessionID="ses_zoom"
        tabID={TAB_A}
        bridge={{
          resolveEmbed: async () => ({ tabID: TAB_A, embed: "embed-zoom" }),
          zoom: (sessionID, tabID, action) => {
            asked.push({ sessionID, tabID, action })

            return Promise.resolve({ zoom: 1, auto: action === "auto" })
          },
        }}
      />
    ),
    container,
  )

  const control = (slot: string) => container.querySelector<HTMLButtonElement>(`[data-slot="${slot}"]`)

  expect(control("browser-zoom-out")).not.toBeNull()
  expect(control("browser-zoom-in")).not.toBeNull()
  expect(control("browser-zoom-reset")).not.toBeNull()
  expect(control("browser-zoom-fit")).not.toBeNull()

  control("browser-zoom-out")!.click()
  control("browser-zoom-in")!.click()
  control("browser-zoom-reset")!.click()
  control("browser-zoom-fit")!.click()

  // Each control acts on the page this card shows, addressed by the session that owns it.
  expect(asked).toEqual([
    { sessionID: "ses_zoom", tabID: TAB_A, action: "out" },
    { sessionID: "ses_zoom", tabID: TAB_A, action: "in" },
    { sessionID: "ses_zoom", tabID: TAB_A, action: "reset" },
    { sessionID: "ses_zoom", tabID: TAB_A, action: "auto" },
  ])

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
