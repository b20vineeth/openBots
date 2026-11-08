import { Show, createSignal } from "solid-js"
import { ConversationNav, type NavMessage } from "./conversation-nav.js"
import {
  isAnnotated,
  isSelected,
  toggleAnnotation,
  toggleReaction,
  toggleSelected,
} from "./conversation-nav-store.js"
import { writeClipboard } from "../message/message-content"

/**
 * Compact per-message navigation actions. These are the same actions the header panel lists, so a
 * bookmark or pin made here appears there without a second store.
 */
export function ConversationMessageActions(props: {
  sessionID: string
  message: NavMessage
  /** Render the quote control only where a composer is available to receive it. */
  quote?: boolean
  /** Add a structured quote reference; falls back to the legacy selection store. */
  onQuote?: (message: NavMessage) => void
}) {
  const [copied, setCopied] = createSignal(false)

  const copy = async () => {
    if (!(await writeClipboard(ConversationNav.copyMarkdown(props.message)))) return
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const button =
    "rounded-[2px] px-1.5 py-0.5 text-[11px] leading-4 text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover focus-visible:outline focus-visible:outline-v2-border-border-focus"

  return (
    <div
      data-component="conversation-message-actions"
      class="mt-1 flex flex-wrap items-center gap-0.5"
      role="toolbar"
      aria-label="Message navigation"
    >
      <button
        type="button"
        class={button}
        aria-pressed={isAnnotated(props.sessionID, props.message.id, "bookmark")}
        title="Bookmark message"
        onClick={() => toggleAnnotation(props.sessionID, props.message.id, "bookmark", Date.now())}
      >
        {isAnnotated(props.sessionID, props.message.id, "bookmark") ? "★" : "☆"} Bookmark
      </button>
      <button
        type="button"
        class={button}
        aria-pressed={isAnnotated(props.sessionID, props.message.id, "pin")}
        title="Pin message"
        onClick={() => toggleAnnotation(props.sessionID, props.message.id, "pin", Date.now())}
      >
        {isAnnotated(props.sessionID, props.message.id, "pin") ? "●" : "○"} Pin
      </button>
      <Show when={props.quote !== false}>
        <button
          type="button"
          class={button}
          aria-pressed={props.onQuote ? undefined : isSelected(props.sessionID, props.message.id)}
          title="Add message to the composer quote"
          onClick={() =>
            props.onQuote ? props.onQuote(props.message) : toggleSelected(props.sessionID, props.message.id)
          }
        >
          ❝ Quote
        </button>
      </Show>
      <button
        type="button"
        class={button}
        aria-pressed={isAnnotated(props.sessionID, props.message.id, "reaction")}
        title="React to message"
        onClick={() => toggleReaction(props.sessionID, props.message.id)}
      >
        👍
      </button>
      <button type="button" class={button} title="Copy message as Markdown" onClick={() => void copy()}>
        {copied() ? "Copied" : "Copy"}
      </button>
    </div>
  )
}
