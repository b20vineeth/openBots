import { For, Show, createMemo, createSignal } from "solid-js"
import { ConversationNav, type Annotation, type NavMessage } from "./conversation-nav.js"
import { load, save } from "./conversation-nav-storage.js"

type Tab = "outline" | "bookmarks" | "pins"

/**
 * Compact conversation navigation: outline, bookmarks and pins, with jump-to-message.
 *
 * It renders inside the existing timeline header and never creates a top-level screen. Annotations are
 * keyed by the active session, so switching conversations shows only that conversation's entries.
 */
export function ConversationNavPanel(props: {
  sessionID: string
  messages: readonly NavMessage[]
  onJump: (messageID: string) => void
}) {
  const [open, setOpen] = createSignal(false)
  const [tab, setTab] = createSignal<Tab>("outline")
  const [annotations, setAnnotations] = createSignal<readonly Annotation[]>(load(props.sessionID))

  const entries = createMemo(() => ConversationNav.outline(props.messages))
  const bookmarks = createMemo(() => ConversationNav.list(annotations(), props.sessionID, "bookmark"))
  const pins = createMemo(() => ConversationNav.list(annotations(), props.sessionID, "pin"))
  const titleOf = (messageID: string) => {
    const message = props.messages.find((item) => item.id === messageID)
    return message === undefined ? messageID : message.text.replace(/\s+/g, " ").slice(0, 80)
  }

  const jump = (messageID: string) => {
    props.onJump(messageID)
    setOpen(false)
  }

  const toggle = (messageID: string, kind: "bookmark" | "pin") => {
    const next = ConversationNav.toggle(annotations(), {
      sessionID: props.sessionID,
      messageID,
      kind,
      at: Date.now(),
    })
    setAnnotations(next)
    save(props.sessionID, next)
  }

  return (
    <div data-component="conversation-nav" class="relative shrink-0">
      <button
        type="button"
        class="flex h-7 items-center gap-1 rounded-[2px] border-0 bg-transparent px-2 text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-v2-border-border-focus"
        aria-expanded={open()}
        aria-label="Conversation navigation"
        onClick={() => setOpen((value) => !value)}
      >
        <span aria-hidden="true">☰</span>
        <Show when={bookmarks().length + pins().length > 0}>
          <span data-slot="conversation-nav-count" class="text-[11px] tabular-nums">
            {bookmarks().length + pins().length}
          </span>
        </Show>
      </button>
      <Show when={open()}>
        <div
          data-slot="conversation-nav-panel"
          role="dialog"
          aria-label="Conversation navigation"
          class="absolute right-0 top-8 z-20 grid w-[320px] max-w-[80vw] gap-2 rounded-md border border-v2-border-border-base bg-v2-background-background-base p-2 shadow-lg"
        >
          <div role="tablist" class="flex gap-1">
            <For each={["outline", "bookmarks", "pins"] as const}>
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
                  {value}
                </button>
              )}
            </For>
          </div>
          <Show when={tab() === "outline"}>
            <Show when={entries().length > 0} fallback={<p class="m-0 text-[11px] text-v2-text-text-muted">No headings in this conversation.</p>}>
              <ul class="m-0 grid max-h-[40vh] list-none gap-1 overflow-y-auto p-0">
                <For each={entries()}>
                  {(entry) => (
                    <li>
                      <button
                        type="button"
                        class="w-full truncate rounded-[2px] px-1 py-0.5 text-left text-[12px] hover:bg-v2-overlay-simple-overlay-hover"
                        onClick={() => jump(entry.messageID)}
                      >
                        {entry.title}
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
          <Show when={tab() !== "outline"}>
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
                        onClick={() => toggle(annotation.messageID, annotation.kind)}
                      >
                        ✕
                      </button>
                    </li>
                  )}
                </For>
              </ul>
            </Show>
          </Show>
          <div class="flex justify-between gap-1 border-t border-v2-border-border-muted pt-1">
            <button
              type="button"
              class="rounded-[2px] px-2 py-1 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
              onClick={() => {
                const target = props.messages.at(-1)
                if (target !== undefined) toggle(target.id, "bookmark")
              }}
            >
              Bookmark latest
            </button>
            <button
              type="button"
              class="rounded-[2px] px-2 py-1 text-[11px] text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
              onClick={() => {
                const target = props.messages.at(-1)
                if (target !== undefined) toggle(target.id, "pin")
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
      </Show>
    </div>
  )
}
