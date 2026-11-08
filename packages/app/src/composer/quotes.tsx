import { For, Show, createMemo, createSignal } from "solid-js"
import { useComposerState } from "./persistence"
import type { QuotePart } from "./state"

const QUOTE_PREVIEW_CHARS = 220

export function ComposerQuotes() {
  const composer = useComposerState()
  const [expanded, setExpanded] = createSignal<Record<string, boolean>>({})
  const quotes = createMemo(() => composer.current().filter((part): part is QuotePart => part.type === "quote"))

  const key = (quote: QuotePart) => `${quote.sessionID}:${quote.messageID}`

  const focusEditor = () =>
    requestAnimationFrame(() => document.querySelector<HTMLElement>('[data-component="composer-editor"]')?.focus())

  const remove = (quote: QuotePart) => {
    composer.set(
      composer.current().filter((part) => part.type !== "quote" || key(part) !== key(quote)),
      composer.cursor(),
    )
    focusEditor()
  }

  const clear = () => {
    composer.set(
      composer.current().filter((part) => part.type !== "quote"),
      composer.cursor(),
    )
    focusEditor()
  }

  const toggle = (quote: QuotePart) =>
    setExpanded((current) => ({ ...current, [key(quote)]: !current[key(quote)] }))

  return (
    <Show when={quotes().length > 0}>
      <div data-component="composer-quotes" role="group" aria-label="Quoted messages" class="flex flex-col gap-1.5">
        <div class="flex items-center justify-between gap-2 px-0.5">
          <span class="text-[11px] font-[530] text-v2-text-text-muted">
            Quoted {quotes().length === 1 ? "message" : `${quotes().length} messages`}
          </span>
          <button
            type="button"
            class="text-[11px] font-[530] text-v2-text-text-muted hover:text-v2-text-text-base"
            aria-label="Clear all quoted messages"
            onClick={clear}
          >
            Clear all
          </button>
        </div>
        <For each={quotes()}>
          {(quote) => {
            const isExpanded = () => !!expanded()[key(quote)]
            const long = () => quote.text.length > QUOTE_PREVIEW_CHARS
            return (
              <div
                data-slot="composer-quote"
                data-role={quote.role}
                class="group flex items-start gap-2 rounded-[4px] border border-v2-border-border-base bg-v2-background-bg-base px-2.5 py-2"
              >
                <span class="mt-0.5 shrink-0 text-[11px] font-[530] text-v2-text-text-muted">
                  {quote.role === "user" ? "You" : "Assistant"}
                </span>
                <div class="min-w-0 flex-1">
                  <p classList={{ "line-clamp-2": long() && !isExpanded() }} class="whitespace-pre-wrap break-words text-[12px] leading-text-compact text-v2-text-text-base">
                    {quote.text}
                  </p>
                  <div class="mt-1 flex items-center gap-2">
                    <Show when={long()}>
                      <button
                        type="button"
                        class="text-[11px] font-[530] text-v2-text-text-muted hover:text-v2-text-text-base"
                        aria-expanded={isExpanded()}
                        onClick={() => toggle(quote)}
                      >
                        {isExpanded() ? "Show less" : "Show more"}
                      </button>
                    </Show>
                    <Show when={quote.truncated}>
                      <span class="text-[11px] text-v2-text-text-faint">Truncated to fit context limits</span>
                    </Show>
                  </div>
                </div>
                <button
                  type="button"
                  class="shrink-0 rounded-[2px] px-1 text-v2-text-text-muted hover:bg-v2-overlay-simple-overlay-hover hover:text-v2-text-text-base focus-visible:outline focus-visible:outline-v2-border-border-focus"
                  aria-label={`Remove quote from ${quote.role === "user" ? "you" : "assistant"}`}
                  onClick={() => remove(quote)}
                >
                  ×
                </button>
              </div>
            )
          }}
        </For>
      </div>
    </Show>
  )
}
