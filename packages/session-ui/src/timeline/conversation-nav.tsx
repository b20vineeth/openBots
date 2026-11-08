import { For, Show, createEffect, createMemo, createSignal, onCleanup } from "solid-js"
import { Portal } from "solid-js/web"
import { ConversationNav, type Annotation, type NavMessage } from "./conversation-nav.js"
import { positionConversationNav, type NavPlacement } from "./conversation-nav-position.js"
import {
  addCheckpoint,
  annotations,
  removeAnnotation,
  toggleAnnotation,
} from "./conversation-nav-store.js"

type Tab = "search" | "outline" | "bookmarks" | "pins" | "checkpoints" | "summary"

/**
 * Compact conversation navigation: outline, bookmarks, pins and checkpoints, with jump-to-message.
 *
 * It renders inside the existing timeline header and never creates a top-level screen. Every entry is
 * keyed by the active session and stable message ID, so switching conversations shows only that
 * conversation's entries and a virtualized message can still be revealed by ID.
 */
export function ConversationNavPanel(props: {
  sessionID: string
  messages: readonly NavMessage[]
  onJump: (messageID: string) => void
}) {
  const [open, setOpen] = createSignal(false)
  const [tab, setTab] = createSignal<Tab>("outline")
  const [checkpointName, setCheckpointName] = createSignal("")
  const [placement, setPlacement] = createSignal<NavPlacement>()
  let triggerRef: HTMLButtonElement | undefined
  let panelRef: HTMLDivElement | undefined

  // The panel is fixed to the viewport so it can be clamped and flipped without clipping by the
  // timeline header. Measuring after mount keeps the clamp honest for wrapped tab labels.
  const measure = () => {
    if (!triggerRef || !panelRef) return
    const anchor = triggerRef.getBoundingClientRect()
    const panel = panelRef.getBoundingClientRect()

    setPlacement(
      positionConversationNav({
        anchor: { top: anchor.top, bottom: anchor.bottom, left: anchor.left, right: anchor.right },
        panel: { width: panel.width, height: panel.height },
        viewport: {
          width: document.documentElement.clientWidth || window.innerWidth,
          height: document.documentElement.clientHeight || window.innerHeight,
        },
      }),
    )
  }

  createEffect(() => {
    if (!open()) {
      setPlacement(undefined)
      return
    }

    const frame = requestAnimationFrame(measure)
    window.addEventListener("resize", measure)
    window.addEventListener("scroll", measure, true)
    onCleanup(() => {
      cancelAnimationFrame(frame)
      window.removeEventListener("resize", measure)
      window.removeEventListener("scroll", measure, true)
    })
  })

  createEffect(() => {
    if (!open()) return

    const dismiss = (event: PointerEvent) => {
      if (!(event.target instanceof Node)) return
      if (triggerRef?.contains(event.target) || panelRef?.contains(event.target)) return
      setOpen(false)
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return
      event.preventDefault()
      setOpen(false)
      triggerRef?.focus()
    }

    document.addEventListener("pointerdown", dismiss)
    document.addEventListener("keydown", escape)
    onCleanup(() => {
      document.removeEventListener("pointerdown", dismiss)
      document.removeEventListener("keydown", escape)
    })
  })

  const entries = createMemo(() => ConversationNav.outline(props.messages))
  const bookmarks = createMemo(() => ConversationNav.list(annotations(props.sessionID), props.sessionID, "bookmark"))
  const pins = createMemo(() => ConversationNav.list(annotations(props.sessionID), props.sessionID, "pin"))
  const checkpoints = createMemo(() =>
    ConversationNav.list(annotations(props.sessionID), props.sessionID, "checkpoint"),
  )
  const summary = createMemo(() => ConversationNav.summary(props.messages))
  const [query, setQuery] = createSignal("")
  const [matchIndex, setMatchIndex] = createSignal(0)
  const found = createMemo(() => ConversationNav.search(props.sessionID, props.messages, query()))
  /** Cycles matches and reveals each one, so Enter walks the conversation without closing the panel. */
  const move = (delta: number) => {
    const matches = found().matches
    if (matches.length === 0) return
    const next = (matchIndex() + delta + matches.length) % matches.length
    setMatchIndex(next)
    const target = matches[next]
    if (target !== undefined) props.onJump(target.messageID)
  }
  const titleOf = (messageID: string) => {
    const message = props.messages.find((item) => item.id === messageID)
    return message === undefined ? messageID : message.text.replace(/\s+/g, " ").slice(0, 80)
  }

  const jump = (messageID: string) => {
    props.onJump(messageID)
    setOpen(false)
  }

  const remove = (messageID: string, kind: "bookmark" | "pin" | "checkpoint" | "reaction") => {
    removeAnnotation(props.sessionID, messageID, kind)
  }

  const createCheckpoint = () => {
    const target = props.messages.at(-1)
    if (target === undefined) return
    const fallback = `Checkpoint ${new Intl.DateTimeFormat(undefined, { timeStyle: "short" }).format(Date.now())}`
    addCheckpoint(props.sessionID, target.id, checkpointName().trim() || fallback, Date.now())
    setCheckpointName("")
    setTab("checkpoints")
  }

  const tabLabel = (value: Tab) =>
    value === "bookmarks"
      ? `bookmarks (${bookmarks().length})`
      : value === "pins"
        ? `pins (${pins().length})`
        : value === "checkpoints"
          ? `checkpoints (${checkpoints().length})`
          : value === "summary"
            ? "summary"
            : value === "search"
              ? `search${found().matches.length === 0 ? "" : ` (${found().matches.length})`}`
              : "outline"

  return (
    <div data-component="conversation-nav" class="relative shrink-0">
      <button
        ref={(element) => (triggerRef = element)}
        type="button"
        class="flex h-7 items-center gap-1 rounded-[4px] border-0 bg-transparent px-2 text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-v2-border-border-focus"
        aria-expanded={open()}
        aria-label="Conversation navigation"
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">☰</span>
        <Show when={bookmarks().length + pins().length + checkpoints().length > 0}>
          <span data-slot="conversation-nav-count" class="text-[11px] tabular-nums">
            {bookmarks().length + pins().length + checkpoints().length}
          </span>
        </Show>
      </button>
      <Show when={open()}>
        <Portal>
        <div
          ref={(element) => (panelRef = element)}
          data-slot="conversation-nav-panel"
          role="dialog"
          aria-label="Conversation navigation"
          class="fixed z-50 grid w-[340px] max-w-[calc(100vw-16px)] gap-2 overflow-y-auto rounded-[8px] border border-v2-border-border-base bg-v2-background-bg-base p-2 shadow-[0_16px_40px_-12px_rgb(0_0_0_/_0.35)]"
          style={{
            top: `${placement()?.top ?? 0}px`,
            left: `${placement()?.left ?? 0}px`,
            "max-height": `${placement()?.maxHeight ?? 0}px`,
            visibility: placement() ? "visible" : "hidden",
          }}
        >
          <div role="tablist" class="flex flex-wrap gap-1">
            <For each={["search", "outline", "bookmarks", "pins", "checkpoints", "summary"] as const}>
              {(value) => (
                <button
                  type="button"
                  role="tab"
                  aria-selected={tab() === value}
                  class="rounded-[2px] px-2 py-1 text-[11px] capitalize"
                  classList={{
                    "bg-v2-overlay-simple-overlay-hover text-v2-text-text-base": tab() === value,
                    "text-v2-text-text-muted": tab() !== value,
                  }}
                  onClick={() => setTab(value)}
                >
                  {tabLabel(value)}
                </button>
              )}
            </For>
          </div>
          <Show when={tab() === "search"}>
            <div class="grid gap-1.5">
              <input
                type="search"
                value={query()}
                placeholder="Search this conversation"
                aria-label="Search this conversation"
                class="w-full rounded-[2px] border border-v2-border-border-base bg-transparent px-1.5 py-1 text-[12px] outline-none focus:border-v2-border-border-focus"
                onInput={(event) => {
                  setQuery(event.currentTarget.value)
                  setMatchIndex(0)
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return
                  event.preventDefault()
                  move(event.shiftKey ? -1 : 1)
                }}
              />
              <div class="flex items-center justify-between text-[11px] text-v2-text-text-muted">
                <span data-slot="conversation-nav-match-count">
                  <Show
                    when={found().matches.length > 0}
                    fallback={query().trim().length === 0 ? "Type to search this conversation" : "No matches"}
                  >
                    {`${matchIndex() + 1} of ${found().matches.length}${found().truncated ? "+" : ""}`}
                  </Show>
                </span>
                <span class="flex gap-1">
                  <button
                    type="button"
                    aria-label="Previous match"
                    class="rounded-[2px] px-1 hover:bg-v2-overlay-simple-overlay-hover"
                    onClick={() => move(-1)}
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    aria-label="Next match"
                    class="rounded-[2px] px-1 hover:bg-v2-overlay-simple-overlay-hover"
                    onClick={() => move(1)}
                  >
                    ↓
                  </button>
                </span>
              </div>
              <ul class="m-0 grid max-h-[40vh] list-none gap-1 overflow-y-auto p-0">
                <For each={found().matches}>
                  {(match) => (
                    <li>
                      <button
                        type="button"
                        class="w-full rounded-[2px] px-1 py-0.5 text-left text-[12px] hover:bg-v2-overlay-simple-overlay-hover"
                        onClick={() => jump(match.messageID)}
                      >
                        <span class="me-1 text-[10px] uppercase text-v2-text-text-muted">{match.role}</span>
                        <span>
                          {match.snippet.slice(0, match.start)}
                          <mark class="bg-transparent font-semibold text-v2-text-text-base underline">
                            {match.snippet.slice(match.start, match.end)}
                          </mark>
                          {match.snippet.slice(match.end)}
                        </span>
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </div>
          </Show>
          <Show when={tab() === "outline"}>
            <Show
              when={entries().length > 0}
              fallback={<p class="m-0 text-[11px] text-v2-text-text-muted">No headings or task results in this conversation.</p>}
            >
              <ul class="m-0 grid max-h-[40vh] list-none gap-1 overflow-y-auto p-0">
                <For each={entries()}>
                  {(entry) => (
                    <li>
                      <button
                        type="button"
                        class="w-full truncate rounded-[2px] px-1 py-0.5 text-left text-[12px] hover:bg-v2-overlay-simple-overlay-hover"
                        onClick={() => jump(entry.messageID)}
                      >
                        <span class="me-1 text-[10px] uppercase text-v2-text-text-muted">{entry.kind}</span>
                        {entry.title}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
          <Show when={tab() === "bookmarks" || tab() === "pins"}>
            <Show
              when={(tab() === "bookmarks" ? bookmarks() : pins()).length > 0}
              fallback={<p class="m-0 text-[11px] text-v2-text-text-muted">Nothing {tab() === "bookmarks" ? "bookmarked" : "pinned"} yet.</p>}
            >
              <ul class="m-0 grid max-h-[40vh] list-none gap-1 overflow-y-auto p-0">
                <For each={tab() === "bookmarks" ? bookmarks() : pins()}>
                  {(annotation) => (
                    <li class="flex items-center gap-1">
                      <button
                        type="button"
                        class="min-w-0 flex-1 truncate rounded-[2px] px-1 py-0.5 text-left text-[12px] hover:bg-v2-overlay-simple-overlay-hover"
                        onClick={() => jump(annotation.messageID)}
                      >
                        {titleOf(annotation.messageID)}
                      </button>
                      <button
                        type="button"
                        class="shrink-0 rounded-[2px] px-1 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
                        aria-label={`Remove ${annotation.kind}`}
                        onClick={() => remove(annotation.messageID, annotation.kind)}
                      >
                        ✕
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
          <Show when={tab() === "summary"}>
            <div class="grid gap-1 text-[11px] text-v2-text-text-muted">
              <p class="m-0 text-[10px] uppercase tracking-wide text-v2-text-text-faint">
                Generated from this conversation
              </p>
              <p class="m-0 text-v2-text-text-base">{summary().overview || "No content to summarize."}</p>
              <For
                each={[
                  ["Decisions", summary().decisions] as const,
                  ["Tasks", summary().tasks] as const,
                  ["Unresolved", summary().unresolved] as const,
                ]}
              >
                {([label, items]) => (
                  <Show when={items.length > 0}>
                    <div>
                      <span class="font-[530] text-v2-text-text-base">{label}</span>
                      <ul class="m-0 mt-0.5 grid list-none gap-0.5 p-0">
                        <For each={items}>{(item) => <li class="truncate">{item}</li>}</For>
                      </ul>
                    </div>
                  </Show>
                )}
              </For>
              <Show when={summary().sources.length > 0}>
                <div>
                  <span class="font-[530] text-v2-text-text-base">Sources</span>
                  <div class="mt-0.5 flex flex-wrap gap-1">
                    <For each={summary().sources}>
                      {(source) => (
                        <button
                          type="button"
                          class="rounded-[2px] bg-v2-overlay-simple-overlay-hover px-1 py-0.5 text-[10px]"
                          onClick={() => jump(source.messageID)}
                        >
                          {source.label}
                        </button>
                      )}
                    </For>
                  </div>
                </div>
              </Show>
            </div>
          </Show>
          <Show when={tab() === "checkpoints"}>
            <div class="grid gap-1">
              <div class="flex gap-1">
                <input
                  type="text"
                  value={checkpointName()}
                  placeholder="Checkpoint name"
                  aria-label="Checkpoint name"
                  class="min-w-0 flex-1 rounded-[2px] border border-v2-border-border-base bg-transparent px-1.5 py-1 text-[12px] outline-none focus:border-v2-border-border-focus"
                  onInput={(event) => setCheckpointName(event.currentTarget.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") {
                      event.preventDefault()
                      createCheckpoint()
                    }
                  }}
                />
                <button
                  type="button"
                  class="rounded-[2px] px-2 py-1 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
                  onClick={createCheckpoint}
                >
                  Add
                </button>
              </div>
              <Show
                when={checkpoints().length > 0}
                fallback={<p class="m-0 text-[11px] text-v2-text-text-muted">No checkpoints yet.</p>}
              >
                <ul class="m-0 grid max-h-[34vh] list-none gap-1 overflow-y-auto p-0">
                  <For each={checkpoints()}>
                    {(annotation) => (
                      <li class="flex items-center gap-1">
                        <button
                          type="button"
                          class="min-w-0 flex-1 truncate rounded-[2px] px-1 py-0.5 text-left text-[12px] hover:bg-v2-overlay-simple-overlay-hover"
                          title={`${annotation.value ?? "Checkpoint"} · ${new Date(annotation.at).toLocaleString()}`}
                          onClick={() => jump(annotation.messageID)}
                        >
                          {annotation.value ?? "Checkpoint"}
                        </button>
                        <button
                          type="button"
                          class="shrink-0 rounded-[2px] px-1 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
                          aria-label="Remove checkpoint"
                          onClick={() => remove(annotation.messageID, "checkpoint")}
                        >
                          ✕
                        </button>
                      </li>
                    )}
                  </For>
                </ul>
              </Show>
            </div>
          </Show>
          <div class="flex flex-wrap justify-between gap-1 border-t border-v2-border-border-muted pt-1">
            <button
              type="button"
              class="rounded-[2px] px-2 py-1 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
              onClick={() => {
                const target = props.messages.at(-1)
                if (target !== undefined) toggleAnnotation(props.sessionID, target.id, "bookmark")
              }}
            >
              Bookmark latest
            </button>
            <button
              type="button"
              class="rounded-[2px] px-2 py-1 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
              onClick={() => {
                const target = props.messages.at(-1)
                if (target !== undefined) toggleAnnotation(props.sessionID, target.id, "pin")
              }}
            >
              Pin latest
            </button>
            <button
              type="button"
              class="rounded-[2px] px-2 py-1 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
              onClick={() => {
                const target = props.messages.at(-1)
                if (target !== undefined) jump(target.id)
              }}
            >
              Jump to latest
            </button>
            <button
              type="button"
              class="rounded-[2px] px-2 py-1 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
              onClick={() => setOpen(false)}
            >
              Close
            </button>
          </div>
        </div>
        </Portal>
      </Show>
    </div>
  )
}

export type { Annotation }
