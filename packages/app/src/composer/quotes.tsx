import { For, Show, createMemo, createSignal } from "solid-js"
import { quoteAuthor, quoteKey, removeQuote } from "./quote-model"
import type { ComposerStateTarget } from "./submission-state"
import type { QuotePart } from "./state"
import "./quotes.css"

const QUOTE_PREVIEW_CHARS = 220

/**
 * The quotes a draft carries, one compact card each, above the message input.
 *
 * A card is a preview, not an attachment: it reads its own plain-text excerpt and source metadata,
 * so it renders even when the message it came from has files that are no longer available. Each card
 * is removable on its own; the rest of the draft is never touched.
 */
export function ComposerQuotes(props: { state: ComposerStateTarget }) {
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>({})
  // The cards belong to the draft the editor is editing, not to a route-scoped draft that can lag a tab switch.
  const quotes = createMemo(() => props.state.current().filter((part): part is QuotePart => part.type === "quote"))

  const focusEditor = () =>
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-component="composer-editor"]')?.focus())

  const remove = (quote: QuotePart) => {
    props.state.set(removeQuote(props.state.current(), quote), props.state.cursor())
    focusEditor()
  }

  const clear = () => {
    props.state.set(
      props.state.current().filter((part) => part.type !== "quote"),
      props.state.cursor(),
    )
    focusEditor()
  }

  const toggle = (quote: QuotePart) =>
    setExpanded((current) => ({ ...current, [quoteKey(quote)]: !current[quoteKey(quote)] }))

  return (
    <Show when={quotes().length > 0}>
      <div data-component="composer-quotes" role="group" aria-label="Quoted messages">
        <For each={quotes()}>
          {(quote) => {
            const isExpanded = () => !!expanded()[quoteKey(quote)]
            const long = () => quote.text.length > QUOTE_PREVIEW_CHARS
            const author = () => quoteAuthor(quote.role)
            return (
              <article
                data-slot="composer-quote"
                data-role={quote.role}
                aria-label={`Quote from ${author()}`}
              >
                <header data-slot="composer-quote-header">
                  <span data-slot="composer-quote-icon" aria-hidden="true">
                    <svg width="12" height="12" viewBox="0 0 12 12" fill="currentColor" aria-hidden="true">
                      <path d="M5.4 2.5C3.5 3.4 2.4 5 2.4 7.1c0 1.6 1 2.7 2.4 2.7 1.3 0 2.2-.9 2.2-2.2 0-1.2-.8-2.1-2-2.2.2-.9.8-1.6 1.7-2.1l-1.3-.8Z" />
                      <path d="M10.4 2.5C8.5 3.4 7.4 5 7.4 7.1c0 1.6 1 2.7 2.4 2.7 1.3 0 2.2-.9 2.2-2.2 0-1.2-.8-2.1-2-2.2.2-.9.8-1.6 1.7-2.1l-1.3-.8Z" />
                    </svg>
                  </span>
                  <span data-slot="composer-quote-source">{`Quoted from ${author()}`}</span>
                  <button
                    type="button"
                    data-slot="composer-quote-remove"
                    aria-label={`Remove quote from ${quote.role === "user" ? "you" : "assistant"}`}
                    title="Remove quote"
                    onClick={() => remove(quote)}
                  >
                    ×
                  </button>
                </header>
                <blockquote
                  data-slot="composer-quote-text"
                  dir="auto"
                  data-clamped={long() && !isExpanded() ? "true" : undefined}
                >
                  {quote.text}
                </blockquote>
                <footer data-slot="composer-quote-footer">
                  <Show when={long()}>
                    <button
                      type="button"
                      data-slot="composer-quote-disclosure"
                      aria-expanded={isExpanded()}
                      onClick={() => toggle(quote)}
                    >
                      {isExpanded() ? "Collapse" : "Expand"}
                    </button>
                  </Show>
                  <Show when={quote.truncated}>
                    <span data-slot="composer-quote-truncated">Truncated to fit context limits</span>
                  </Show>
                  <button
                    type="button"
                    data-slot="composer-quote-action"
                    aria-label="Clear all quoted messages"
                    onClick={clear}
                  >
                    Clear all
                  </button>
                </footer>
              </article>
            )
          }}
        </For>
      </div>
    </Show>
  )
}
