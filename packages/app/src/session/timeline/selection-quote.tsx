import { Show, createSignal, onCleanup, onMount } from "solid-js"
import { Portal } from "solid-js/web"
import { quoteBox } from "./selection-quote-position"
import "./selection-quote.css"

type Rect = {
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly right: number
}

export type QuoteSelection = {
  readonly messageID: string
  readonly role: "user" | "assistant"
  readonly text: string
  readonly top: number
  readonly bottom: number
  readonly left: number
  readonly width: number
  readonly obstacles: readonly Rect[]
}

const elementOf = (node: Node | null): Element | undefined => {
  if (node === null) return undefined

  // SAFETY: the node type was checked above, so an element node is an Element.
  return node.nodeType === Node.ELEMENT_NODE ? (node as Element) : node.parentElement ?? undefined
}

const editable = (element: Element): boolean =>
  element.closest("input, textarea, select, [contenteditable='true'], [data-component='composer-editor']") !== null

/**
 * The chrome a selected message shares its space with: its author line, its action toolbar, and
 * the sticky conversation header. Placement must never cover them.
 */
const obstaclesOf = (host: Element): Rect[] => {
  const scope = host.closest('[data-slot="session-timeline-scroll"]') ?? document
  const elements = new Set([
    ...scope.querySelectorAll(
      '[data-slot="session-turn-message-header"], [data-component="conversation-message-actions"]',
    ),
    ...document.querySelectorAll("[data-session-title]"),
  ])

  return [...elements].map((element) => {
    const box = element.getBoundingClientRect()

    return { top: box.top, bottom: box.bottom, left: box.left, right: box.right }
  })
}

/**
 * Quotes the text a person selected inside a message.
 *
 * A whole-message quote and a text-selection quote share the composer's one quote list; this only
 * decides which message the selection belongs to and keeps the exact selected text. It never
 * appears for empty selections, for selections inside editable controls, or across messages.
 */
export function SelectionQuote(props: {
  onQuote: (selection: { messageID: string; role: "user" | "assistant"; text: string }) => void
}) {
  const [target, setTarget] = createSignal<QuoteSelection>()
  // The control reports its rendered size so placement clamps against the real box, not a guess.
  const [buttonSize, setButtonSize] = createSignal<{ width: number; height: number }>()
  let frame = 0
  // Every mounted conversation keeps its own popup, but they all observe one document selection.
  // This marker ties the popup to the timeline that contains the selected message, so switching
  // chats cannot leave a second Quote control from the previous conversation on screen.
  let owner: HTMLSpanElement | undefined

  const hide = () => {
    cancelAnimationFrame(frame)
    frame = 0
    setTarget(undefined)
  }

  const read = () => {
    const selection = window.getSelection()

    if (!selection || selection.isCollapsed || selection.rangeCount === 0) return hide()
    const range = selection.getRangeAt(0)
    const start = elementOf(range.startContainer)
    const end = elementOf(range.endContainer)
    const host = start?.closest("[data-quote-message-id]")
    const role = host?.getAttribute("data-quote-role")

    if (!host || host !== end?.closest("[data-quote-message-id]")) return hide()

    if (host.closest('[data-slot="session-timeline-scroll"]') !== owner?.closest('[data-slot="session-timeline-scroll"]'))
      return hide()

    if (role !== "user" && role !== "assistant") return hide()

    if (editable(host)) return hide()
    // Only the selection's own edges are trimmed; its line breaks, spacing and Unicode stay exact.
    const text = selection.toString().trim()

    if (text.length === 0) return hide()
    const rect = range.getBoundingClientRect()

    if (rect.width === 0 && rect.height === 0) return hide()
    setTarget({
      messageID: host.getAttribute("data-quote-message-id") ?? "",
      role,
      text,
      top: rect.top,
      bottom: rect.bottom,
      left: rect.left,
      width: rect.width,
      obstacles: obstaclesOf(host),
    })
  }

  const schedule = () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(read)
  }

  const quote = () => {
    const current = target()

    if (current === undefined) return
    props.onQuote({ messageID: current.messageID, role: current.role, text: current.text })
    window.getSelection()?.removeAllRanges()
    setTarget(undefined)
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.key !== "Escape" || target() === undefined) return
    event.stopPropagation()
    window.getSelection()?.removeAllRanges()
    hide()
  }

  const onPointerDown = (event: PointerEvent) => {
    const current = target()

    if (current === undefined) return
    const element = event.target instanceof Element ? event.target : undefined

    if (element?.closest("[data-component='selection-quote']")) return
    hide()
  }

  onMount(() => {
    document.addEventListener("selectionchange", schedule)
    document.addEventListener("pointerup", schedule)
    document.addEventListener("keyup", schedule)
    document.addEventListener("keydown", onKeyDown)
    document.addEventListener("pointerdown", onPointerDown, true)
    window.addEventListener("resize", schedule)
    window.addEventListener("scroll", schedule, true)
    onCleanup(() => {
      cancelAnimationFrame(frame)
      document.removeEventListener("selectionchange", schedule)
      document.removeEventListener("pointerup", schedule)
      document.removeEventListener("keyup", schedule)
      document.removeEventListener("keydown", onKeyDown)
      document.removeEventListener("pointerdown", onPointerDown, true)
      window.removeEventListener("resize", schedule)
      window.removeEventListener("scroll", schedule, true)
    })
  })

  const box = () => {
    const current = target()

    if (current === undefined) return { left: 0, top: 0 }

    const size = buttonSize()

    return quoteBox({
      top: current.top,
      bottom: current.bottom,
      left: current.left,
      width: current.width,
      viewportWidth: window.innerWidth,
      viewportHeight: window.innerHeight,
      buttonWidth: size?.width,
      buttonHeight: size?.height,
      obstacles: current.obstacles,
    })
  }

  return (
    <>
      <span ref={(element) => (owner = element)} data-slot="selection-quote-owner" hidden aria-hidden="true" />
      <Show when={target()}>
        <Portal>
          <div
            data-component="selection-quote"
            style={{ left: `${box().left}px`, top: `${box().top}px` }}
          >
            <button
              type="button"
              data-slot="selection-quote-trigger"
              aria-label="Quote selected text"
              ref={(element) => {
                const width = element.offsetWidth
                const height = element.offsetHeight
                const current = buttonSize()

                if (width === 0 || (current?.width === width && current?.height === height)) return
                setButtonSize({ width, height })
              }}
              onClick={quote}
            >
              <span data-slot="selection-quote-icon" aria-hidden="true" style={{ display: "inline-flex", "align-items": "center" }}>
                <svg width="13" height="13" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                  <path d="M5.4 2.5C3.5 3.4 2.4 5 2.4 7.1c0 1.6 1 2.7 2.4 2.7 1.3 0 2.2-.9 2.2-2.2 0-1.2-.8-2.1-2-2.2.2-.9.8-1.6 1.7-2.1l-1.3-.8Z" />
                  <path d="M10.4 2.5C8.5 3.4 7.4 5 7.4 7.1c0 1.6 1 2.7 2.4 2.7 1.3 0 2.2-.9 2.2-2.2 0-1.2-.8-2.1-2-2.2.2-.9.8-1.6 1.7-2.1l-1.3-.8Z" />
                </svg>
              </span>
              Quote
            </button>
          </div>
        </Portal>
      </Show>
    </>
  )
}
