import { render } from "solid-js/web"
import { EmbeddedBrowser, type BrowserOwnership } from "../../../../../session-ui/src/components/embedded-browser"

/**
 * The real chat card, laid out in a scrollable chat like the timeline's. The bridge forwards to the
 * harness main process, which owns the real embed manager and a real Chromium page per tab.
 */
type Resolve = "page" | "none" | "pending" | "unauthorized"
/** How the host answers a handoff, and the user's own back/forward/reload. */
type Answer = "accept" | "slow" | "refuse"
type Mount = {
  sessionID?: string
  tabID?: string
  url?: string
  label?: string
  resolve?: Resolve
  handoff?: Answer
  history?: Answer
}

const cards = new Map<string, { element: HTMLDivElement; dispose: () => void }>()
const ownership: BrowserOwnership[] = []
const asked: { sessionID: string; tabID?: string }[] = []

function bridge(sessionID: string, resolve: Resolve, handoff: Answer, history: Answer) {
  return {
    async resolveEmbed(id: string, tabID?: string) {
      asked.push({ sessionID: id, tabID })

      if (resolve === "none") return undefined
      if (resolve === "pending") return new Promise<undefined>(() => {})
      if (resolve === "unauthorized") throw new Error("browser.pane.unavailable")

      return window.harness.lookup(id, tabID)
    },
    // The app's browser bridge marks the chat as the presenter; the harness mirrors it so the card
    // takes the box from the pane exactly as it does in the app.
    embed: (id: string, layout?: object) => void window.harness.embed(id, { ...layout, presenter: "chat" }),
    release: (id: string) => void window.harness.release(id),
    capture: (id: string) =>
      window.harness.capture(id).then((data) => (data ? Uint8Array.from(atob(data), (c) => c.charCodeAt(0)) : undefined)),
    // A backend that has not answered yet, and one that keeps the owner it had, are both real answers.
    transitionOwnership: (sessionID: string, state: BrowserOwnership) => {
      if (handoff === "slow") return new Promise<boolean>(() => {})
      if (handoff === "refuse") return false
      ownership.push(state)

      return true
    },
    // The card's back/forward/reload move the real page main owns for this session's tab.
    history: (sessionID: string, tabID: string | undefined, action: string) =>
      history === "refuse"
        ? Promise.reject(new Error("browser.pane.unavailable"))
        : window.harness.history(sessionID, tabID, action),
  }
}

declare global {
  interface Window {
    harness: {
      fixtureURL(): Promise<string>
      open(sessionID: string, tabID: string): Promise<{ tabID: string; embed: string }>
      lookup(sessionID: string, tabID?: string): Promise<{ tabID: string; embed: string }>
      focus(sessionID: string, tabID: string): Promise<void>
      close(sessionID: string, tabID: string): Promise<void>
      embed(id: string, layout: unknown): Promise<void>
      release(id: string): Promise<void>
      state(id: string): Promise<
        | {
            bounds: { x: number; y: number; width: number; height: number }
            clip?: { x: number; y: number; width: number; height: number }
            visible: boolean
            url: string
            title: string
          }
        | undefined
      >
      text(id: string): Promise<string | undefined>
      capture(id: string): Promise<string | undefined>
      windowShot(): Promise<string | undefined>
      resize(width: number, height: number): Promise<void>
      zoom(factor: number): Promise<void>
      viewEval(id: string, script: string): Promise<unknown>
      click(id: string, x: number, y: number): Promise<void>
      type(id: string, text: string): Promise<void>
      key(id: string, keyCode: string, modifiers?: string[]): Promise<void>
      wheel(id: string, deltaX: number, deltaY: number, x: number, y: number): Promise<void>
      clipboard(): Promise<string>
      history(
        sessionID: string,
        tabID: string | undefined,
        action: string,
      ): Promise<{ tabID: string; canGoBack: boolean; canGoForward: boolean; url: string }>
      navigate(id: string, url: string): Promise<void>
      views(): Promise<string[]>
      // A page the production browser page built, for its own zoom and automatic fit.
      zoomPage(width: number, url?: string): Promise<string>
      zoomAt(id: string, width: number): Promise<void>
      zoomOf(id: string): Promise<{ zoom: number; url: string; auto: boolean } | undefined>
      zoomDo(id: string, action: string): Promise<{ zoom: number; auto: boolean }>
      zoomChoices(): Promise<Record<string, number>>
    }
    harnessUI: {
      mount(key: string, mount: Mount): void
      unmount(key: string): void
      scrollTo(y: number): void
      scrollBy(y: number): void
      scrollTop(): number
      expand(key: string): void
      cardTop(key: string): number | undefined
      viewportRect(key: string): { x: number; y: number; width: number; height: number } | undefined
      presenting(key: string): boolean
      placeholderVisible(key: string): boolean
      ownership(): BrowserOwnership[]
      asked(): { sessionID: string; tabID?: string }[]
    }
  }
}

window.harnessUI = {
  mount(key, mount) {
    window.harnessUI.unmount(key)
    const element = document.createElement("div")
    element.dataset.card = key
    document.getElementById("cards")!.append(element)
    const sessionID = mount.sessionID ?? "ses_harness"
    const dispose = render(
      () => (
        <EmbeddedBrowser
          url={mount.url ?? "https://harness.test/fixture"}
          sessionID={sessionID}
          tabID={mount.tabID}
          label={mount.label}
          bridge={bridge(sessionID, mount.resolve ?? "page", mount.handoff ?? "accept", mount.history ?? "accept")}
        />
      ),
      element,
    )
    cards.set(key, { element, dispose })
  },
  unmount(key) {
    const card = cards.get(key)
    if (!card) return
    card.dispose()
    card.element.remove()
    cards.delete(key)
  },
  scrollTo(y) {
    document.getElementById("chat")!.scrollTop = y
  },
  scrollBy(y) {
    document.getElementById("chat")!.scrollTop += y
  },
  scrollTop() {
    return document.getElementById("chat")!.scrollTop
  },
  expand(key) {
    const card = cards.get(key)?.element
    const button = [...(card?.querySelectorAll("button") ?? [])].find((item) =>
      (item.getAttribute("aria-label") ?? item.getAttribute("title") ?? "").includes("Expand"),
    )
    button?.click()
  },
  cardTop(key) {
    const card = cards.get(key)
    return card ? card.element.getBoundingClientRect().top : undefined
  },
  viewportRect(key) {
    const viewport = cards.get(key)?.element.querySelector('[data-slot="embedded-browser-viewport"]')
    if (!viewport) return undefined
    const rect = viewport.getBoundingClientRect()
    return { x: rect.left, y: rect.top, width: rect.width, height: rect.height }
  },
  presenting(key) {
    const card = cards.get(key)?.element.querySelector('[data-component="embedded-browser-card"]')
    return card?.hasAttribute("data-presenting") ?? false
  },
  placeholderVisible(key) {
    const placeholder = cards.get(key)?.element.querySelector<HTMLElement>('[data-slot="embedded-browser-placeholder"]')

    return !!placeholder && getComputedStyle(placeholder).visibility !== "hidden"
  },
  ownership() {
    return [...ownership]
  },
  asked() {
    return [...asked]
  },
}
