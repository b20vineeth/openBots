import { Show, createMemo } from "solid-js"
import { useComposerState } from "@/composer/persistence"
import type { Prompt } from "@/composer/state"
import { ConversationNav, type NavMessage } from "@openbots/session-ui/timeline/conversation-nav-model"
import { ConversationNavStore } from "@openbots/session-ui/timeline/conversation-nav-store"

/**
 * Inserts selected messages as one bounded Markdown quote. The composer keeps any existing text and
 * mentions; source message IDs stay in the quote so the user can find the original later.
 */
export function ConversationQuoteBar(props: { sessionID: string; messages: readonly NavMessage[] }) {
  const prompt = useComposerState()
  const selected = createMemo(() => ConversationNavStore.selected(props.sessionID))
  const quote = createMemo(() => ConversationNav.quote(props.messages, selected()))

  const insert = () => {
    if (!quote()) return
    const current = prompt.current()
    const existing = current.flatMap((part) => (part.type === "text" ? [part.content] : [])).join("")
    const text = existing.trim() ? `${quote()}\n\n${existing}` : quote()
    const shift = text.length - existing.length
    const rest: Prompt = []

    for (const part of current) {
      if (part.type === "text") continue
      rest.push(
        part.type === "file" || part.type === "agent" || part.type === "skill"
          ? { ...part, start: part.start + shift, end: part.end + shift }
          : part,
      )
    }

    prompt.set([{ type: "text", content: text, start: 0, end: text.length }, ...rest])
    ConversationNavStore.clearSelected(props.sessionID)
  }

  return (
    <Show when={selected().length > 0}>
      <div
        data-component="conversation-quote-bar"
        class="flex h-7 shrink-0 items-center gap-1 rounded-[2px] border border-v2-border-border-base bg-v2-background-bg-base px-1.5 text-[11px] text-v2-text-text-muted"
      >
        <span class="tabular-nums">{selected().length} selected</span>
        <button
          type="button"
          class="rounded-[2px] px-1.5 py-0.5 hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-v2-border-border-focus"
          onClick={insert}
        >
          Add to composer
        </button>
        <button
          type="button"
          class="rounded-[2px] px-1 text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover"
          aria-label="Clear selected messages"
          onClick={() => ConversationNavStore.clearSelected(props.sessionID)}
        >
          ✕
        </button>
      </div>
    </Show>
  )
}
