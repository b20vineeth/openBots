import { Show, createSignal } from "solid-js"
import { Icon } from "@openbots/ui/icon"
import { ConversationNav, type NavMessage } from "./conversation-nav.js"
import { isAnnotated, toggleAnnotation, toggleReaction } from "./conversation-nav-store.js"
import { writeClipboard } from "../message/message-content"
import "./conversation-message-actions.css"

/**
 * Compact per-message actions, shown only while the message is hovered or holds keyboard focus.
 *
 * The toolbar floats above the message rather than sitting in its flow, so hiding it by default
 * reserves no height and revealing it never shifts the conversation. Quoting a message is a
 * selection action (`SelectionQuote`), not a message action, so it is deliberately absent here.
 */
export function ConversationMessageActions(props: { sessionID: string; message: NavMessage }) {
  const [copied, setCopied] = createSignal(false)

  const copy = async () => {
    if (!(await writeClipboard(ConversationNav.copyMarkdown(props.message)))) return
    setCopied(true)
    setTimeout(() => setCopied(false), 1500)
  }

  const button = "conversation-message-action"

  return (
    <div
      data-component="conversation-message-actions"
      role="toolbar"
      aria-label="Message actions"
    >
      <button
        type="button"
        class={button}
        aria-pressed={isAnnotated(props.sessionID, props.message.id, "bookmark")}
        aria-label="Bookmark message"
        title="Bookmark message"
        onClick={() => toggleAnnotation(props.sessionID, props.message.id, "bookmark", Date.now())}
      >
        <Icon name="bookmark" />
      </button>
      <button
        type="button"
        class={button}
        aria-pressed={isAnnotated(props.sessionID, props.message.id, "pin")}
        aria-label="Pin message"
        title="Pin message"
        onClick={() => toggleAnnotation(props.sessionID, props.message.id, "pin", Date.now())}
      >
        <Icon name="pin" />
      </button>
      <button
        type="button"
        class={button}
        aria-pressed={isAnnotated(props.sessionID, props.message.id, "reaction")}
        aria-label="React to message"
        title="React to message"
        onClick={() => toggleReaction(props.sessionID, props.message.id)}
      >
        <Icon name="thumbs-up" />
      </button>
      <button
        type="button"
        class={button}
        aria-label={copied() ? "Copied message as Markdown" : "Copy message as Markdown"}
        title="Copy as Markdown"
        onClick={() => void copy()}
      >
        <Icon name={copied() ? "check" : "copy"} />
      </button>
      <span data-slot="conversation-message-actions-status" role="status" aria-live="polite">
        <Show when={copied()}>Copied</Show>
      </span>
    </div>
  )
}
