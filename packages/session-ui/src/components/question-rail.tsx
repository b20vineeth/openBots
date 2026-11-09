import { For, Show, createEffect, createMemo, createSignal, onCleanup, onMount } from "solid-js"
import { questionPreview, questionTitle, activeQuestionIndex, type QuestionItem } from "./question-rail-model"
import "./question-rail.css"

/**
 * Slim navigation rail for the questions in the open conversation.
 *
 * One marker per user turn; assistant streams, tools and task updates never create markers. Markers
 * carry no labels, counter or export control. Hovering or focusing a marker opens a single tooltip
 * for the whole rail, so a conversation with hundreds of questions still has one tooltip mounted.
 */
export function QuestionRail(props: {
  questions: readonly QuestionItem[]
  onJump: (id: string) => void
  /** Viewport offset of the sticky conversation header. */
  top?: number
  bottom?: number
}) {
  const [active, setActive] = createSignal(-1)
  const [hovered, setHovered] = createSignal<number>()
  let rail: HTMLDivElement | undefined
  let host: HTMLElement | undefined
  let frame: number | undefined
  const [anchor, setAnchor] = createSignal<{ top: number; right: number }>()

  const top = () => props.top ?? 56
  const bottom = () => props.bottom ?? 96
  const items = createMemo(() => props.questions)
  const current = createMemo(() => {
    const index = hovered() ?? active()
    return index >= 0 ? items()[index] : undefined
  })
  const currentIndex = () => (hovered() ?? active())

  const place = () => {
    const target = rail?.querySelector<HTMLElement>(`[data-question-index="${currentIndex()}"]`)
    if (!target) return
    const rect = target.getBoundingClientRect()
    setAnchor({ top: Math.min(Math.max(rect.top + rect.height / 2, top() + 48), window.innerHeight - bottom()), right: window.innerWidth - rect.left + 10 })
  }

  const measure = () => {
    frame = undefined
    if (!host) return
    // The rail is overlaid on the timeline, so every mounted turn is a descendant of its host.
    const threshold = host.getBoundingClientRect().top + top() + 8
    const mounted = [...host.querySelectorAll<HTMLElement>("[data-message-id]")].flatMap((element) => {
      const id = element.dataset.messageId
      return id ? [{ id, top: element.getBoundingClientRect().top }] : []
    })

    setActive(activeQuestionIndex(items(), mounted, threshold))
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
    host = rail?.parentElement ?? undefined
    // Scroll does not bubble, but it still captures; one listener then covers whichever nested
    // element the timeline actually scrolls.
    host?.addEventListener("scroll", schedule, { capture: true, passive: true })
    window.addEventListener("resize", schedule)
    schedule()

    onCleanup(() => {
      host?.removeEventListener("scroll", schedule, { capture: true })
      window.removeEventListener("resize", schedule)
      if (frame !== undefined) cancelAnimationFrame(frame)
    })
  })

  const dismiss = () => setHovered(undefined)

  const show = (index: number) => {
    setHovered(index)
    place()
  }

  const move = (event: KeyboardEvent) => {
    if (!["ArrowUp", "ArrowDown", "Home", "End", "Escape"].includes(event.key)) return
    event.preventDefault()

    if (event.key === "Escape") {
      dismiss()
      return
    }
    const count = items().length
    const index = hovered() ?? active()
    const next =
      event.key === "Home"
        ? 0
        : event.key === "End"
          ? count - 1
          : Math.min(count - 1, Math.max(0, index + (event.key === "ArrowUp" ? -1 : 1)))

    show(next)
    rail?.querySelector<HTMLElement>(`[data-question-index="${next}"]`)?.focus()
  }

  const gap = () => {
    const count = items().length
    return count > 80 ? 1 : count > 40 ? 2 : count > 20 ? 3 : 6
  }

  return (
    <Show when={items().length > 0}>
      <div
        ref={(element) => (rail = element)}
        data-component="question-rail"
        class="question-rail"
        role="navigation"
        aria-label="Conversation questions"
        onMouseLeave={dismiss}
        onKeyDown={move}
      >
        <div class="question-rail-markers" style={{ gap: `${gap()}px` }}>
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
