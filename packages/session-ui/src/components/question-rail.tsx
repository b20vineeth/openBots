import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { questionPreview, questionTitle, activeQuestionIndex, type QuestionItem } from "./question-rail-model"
import "./question-rail.css"

/**
 * Constant gap between marker targets. Points never compress for long conversations: the marker
 * column scrolls instead, so every point keeps a consistent, selectable spacing.
 *
 * A target is 12px tall, so a 4px gap gives a 16px pitch. The visible line inside it is only 2px.
 */
const markerGap = 4

/** One turn is not a conversation to navigate; the rail appears with the second turn. */
const minimumTurns = 2

/**
 * Minimal navigation rail for the questions in the open conversation.
 *
 * One short horizontal line per user turn; assistant streams, tools and task updates never create
 * markers. The lines are a tight vertical stack with a fixed gap, pinned to the right edge and
 * centred in the available height, so their distance never depends on the conversation length.
 * Hovering or focusing a marker opens a single tooltip for the whole rail, so a conversation with
 * hundreds of questions still has one tooltip mounted.
 */
export function QuestionRail(props: {
  questions: readonly QuestionItem[]
  onJump: (id: string) => void
  /** Viewport offset of the sticky conversation header. */
  top?: number
  bottom?: number
}) {
  const [active, setActive] = createSignal(-1)
  const [opened, setOpened] = createSignal<number>()
  let rail: HTMLDivElement | undefined
  let markers: HTMLDivElement | undefined
  let tooltip: HTMLDivElement | undefined
  let host: HTMLElement | undefined
  let observer: ResizeObserver | undefined
  let frame: number | undefined
  const [anchor, setAnchor] = createSignal<{ top: number; right: number }>()

  const top = () => props.top ?? 56
  const bottom = () => props.bottom ?? 96
  const items = createMemo(() => props.questions)
  // Only an intentional hover or keyboard focus opens the tooltip; the active point never does.
  const currentIndex = () => opened() ?? -1
  const current = createMemo(() => {
    const index = currentIndex()
    return index >= 0 ? items()[index] : undefined
  })

  /**
   * Opens the tooltip to the left of the hovered point and clamps it into the window. The point's
   * own position is the anchor, so the bubble follows the compact rail instead of the conversation
   * scroll offset.
   */
  const place = () => {
    const index = currentIndex()
    if (index < 0) return
    const target = rail?.querySelector<HTMLElement>(`[data-question-index="${index}"]`)
    if (!target) return

    const rect = target.getBoundingClientRect()
    const height = tooltip?.offsetHeight ?? 0
    const minimum = top() + 8
    const maximum = window.innerHeight - bottom() - height - 8
    const centred = rect.top + rect.height / 2 - height / 2

    setAnchor({
      top: Math.min(Math.max(centred, minimum), Math.max(minimum, maximum)),
      // The rail's right offset (10px) plus the gap keeps the bubble clear of the marker column.
      right: window.innerWidth - rect.left + 10,
    })
  }

  /** Keeps the active point reachable when the marker column scrolls for a long conversation. */
  const keepVisible = (index: number) => {
    if (!markers || index < 0) return
    const marker = markers.querySelector<HTMLElement>(`[data-question-index="${index}"]`)
    if (!marker) return

    const view = markers.getBoundingClientRect()
    const box = marker.getBoundingClientRect()
    if (box.top < view.top + markerGap) markers.scrollTop -= view.top + markerGap - box.top
    else if (box.bottom > view.bottom - markerGap) markers.scrollTop += box.bottom - (view.bottom - markerGap)
  }

  /**
   * Binds the rail to whichever element currently contains the conversation.
   *
   * The overlay host is not guaranteed to be the same node at mount time: the timeline can replace
   * the layer it renders its overlay into, and a cached parent then measures an empty tree and never
   * reports an active turn. Binding again on measure keeps the same single scroll listener.
   */
  const attach = () => {
    const next = rail?.parentElement ?? undefined

    if (next === host) return
    host?.removeEventListener("scroll", schedule, { capture: true })
    observer?.disconnect()
    if (host) delete host.dataset.questionRailHost
    host = next
    host?.addEventListener("scroll", schedule, { capture: true, passive: true })
    if (host) observer?.observe(host)
    // Reserving the gutter on the timeline wrapper keeps the rail out of the reading column.
    if (host) host.dataset.questionRailHost = ""
  }

  const measure = () => {
    frame = undefined
    attach()
    if (!host) return
    // The rail is overlaid on the timeline, so every mounted turn is a descendant of its host.
    const threshold = host.getBoundingClientRect().top + top() + 8
    const mounted = [...host.querySelectorAll<HTMLElement>("[data-message-id]")].flatMap((element) => {
      const id = element.dataset.messageId
      return id ? [{ id, top: element.getBoundingClientRect().top }] : []
    })

    setActive(activeQuestionIndex(items(), mounted, threshold))
    keepVisible(active())
    place()
  }

  const schedule = () => {
    if (frame !== undefined) return
    frame = requestAnimationFrame(measure)
  }

  createEffect(() => {
    items()
    currentIndex()
    schedule()
  })

  onMount(() => {
    // Scroll does not bubble, but it still captures; one listener then covers whichever nested
    // element the timeline actually scrolls.
    // Opening or closing a side panel resizes the conversation without a window resize, so the
    // reading position has to be re-measured when the host itself changes size.
    observer = new ResizeObserver(schedule)
    attach()
    window.addEventListener("resize", schedule)
    schedule()

    onCleanup(() => {
      host?.removeEventListener("scroll", schedule, { capture: true })
      if (host) delete host.dataset.questionRailHost
      window.removeEventListener("resize", schedule)
      observer?.disconnect()
      if (frame !== undefined) cancelAnimationFrame(frame)
    })
  })

  const dismiss = () => setOpened(undefined)

  // A preview opened by hover has no focused marker, so Escape has to work from the document, not
  // only from the rail's own key handler.
  createEffect(() => {
    if (opened() === undefined) return

    const close = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      dismiss()
    }

    document.addEventListener("keydown", close)
    onCleanup(() => document.removeEventListener("keydown", close))
  })

  const show = (index: number) => {
    setOpened(index)
    schedule()
  }

  // A tooltip belongs to the conversation it was opened in, so a different question list starts closed.
  let signature: string | undefined
  createEffect(() => {
    const next = items().map((question) => question.id).join("|")
    if (signature !== undefined && signature !== next) dismiss()
    signature = next
  })

  const move = (event: KeyboardEvent) => {
    if (!["ArrowUp", "ArrowDown", "Home", "End", "Escape"].includes(event.key)) return
    event.preventDefault()

    if (event.key === "Escape") {
      dismiss()
      return
    }
    const count = items().length
    // Keyboard navigation continues from the point that actually holds focus, so a rail whose
    // reading position is not established still moves one point at a time.
    const focused = Number((document.activeElement as HTMLElement | null)?.dataset.questionIndex)
    const index = Number.isInteger(focused) && focused >= 0 ? focused : (opened() ?? active())
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? count - 1
          : Math.min(count - 1, Math.max(0, index + (event.key === "ArrowUp" ? -1 : 1)))

    show(next)
    rail?.querySelector<HTMLElement>(`[data-question-index="${next}"]`)?.focus()
  }

  return (
    <Show when={items().length >= minimumTurns}>
      <div
        ref={(element) => (rail = element)}
        data-component="question-rail"
        class="question-rail"
        role="navigation"
        aria-label="Conversation questions"
        onMouseLeave={dismiss}
        onKeyDown={move}
      >
        <div
          ref={(element) => (markers = element)}
          data-slot="question-rail-markers"
          class="question-rail-markers"
          style={{ gap: `${markerGap}px` }}
          onMouseLeave={dismiss}
        >
          <For each={items()}>
            {(question, index) => (
              <button
                type="button"
                data-question-index={index()}
                data-active={index() === active() ? "" : undefined}
                class="question-rail-marker"
                aria-label={`Question ${index() + 1} of ${items().length}: ${questionTitle(question.text)}`}
                aria-current={index() === active() ? "true" : undefined}
                onMouseEnter={() => show(index())}
                onFocus={() => show(index())}
                onBlur={dismiss}
                onClick={() => {
                  setActive(index())
                  props.onJump(question.id)
                  dismiss()
                }}
              >
                <span class="question-rail-tick" />
              </button>
            )}
          </For>
        </div>
        <Show when={current()}>
          {(question) => (
            <div
              ref={(element) => (tooltip = element)}
              data-slot="question-rail-tooltip"
              class="question-rail-tooltip"
              role="tooltip"
              style={{
                top: `${anchor()?.top ?? top()}px`,
                right: `${anchor()?.right ?? 40}px`,
              }}
            >
              <p class="question-rail-tooltip-title">
                {`Q${currentIndex() + 1} · ${questionTitle(question().text)}`}
              </p>
              <Show when={questionPreview(question().text)}>
                {(preview) => <p class="question-rail-tooltip-preview">{preview()}</p>}
              </Show>
              <p class="question-rail-tooltip-position">
                {`Question ${currentIndex() + 1} of ${items().length}`}
              </p>
            </div>
          )}
        </Show>
      </div>
    </Show>
  )
}
