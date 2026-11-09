import type { Prompt, QuotePart } from "./state"

const isQuotePart = (part: Prompt[number]): part is QuotePart => part.type === "quote"

/** A passage a person selected in a message, before it becomes part of the draft. */
export type QuoteCandidate = {
  readonly sessionID: string
  readonly messageID: string
  readonly role: "user" | "assistant"
  readonly text: string
}

export type AppendQuoteOptions = {
  /** How many quotes one draft may hold. */
  readonly limit: number
  /** How many characters one quote may keep. */
  readonly chars: number
}

export type AppendQuoteResult =
  | { readonly outcome: "appended"; readonly prompt: Prompt; readonly truncated: boolean }
  | { readonly outcome: "empty" }
  | { readonly outcome: "duplicate" }
  | { readonly outcome: "limit" }

/**
 * One quote's identity: the source message *and* the exact excerpt.
 *
 * Two different sentences from the same message are two quotes, so the key cannot stop at the
 * message: that would make removing one card delete the other, and would refuse a second excerpt.
 */
export const quoteKey = (quote: QuoteCandidate | QuotePart) =>
  `${quote.sessionID}\u0000${quote.messageID}\u0000${quote.role}\u0000${quote.text}`

/** The header a quote card shows, naming the author without exposing anything else. */
export const quoteAuthor = (role: QuoteCandidate["role"]) => (role === "user" ? "You" : "Assistant")

/**
 * Keeps the selection exactly as recorded: internal line breaks, runs of spaces and Unicode stay,
 * and only the whitespace at the two outer edges is dropped, since those are selection artifacts.
 */
export const normalizeQuoteText = (text: string) => text.trim()

/**
 * Appends one selected passage to a draft.
 *
 * The quote is plain text plus source metadata. It never becomes a file part, never reads a file,
 * and never replaces the draft: a valid selection therefore cannot fail because a file is missing.
 */
export function appendQuote(
  prompt: Prompt,
  candidate: QuoteCandidate,
  options: AppendQuoteOptions,
): AppendQuoteResult {
  const text = normalizeQuoteText(candidate.text)

  if (text.length === 0) return { outcome: "empty" }
  const quotes = prompt.filter(isQuotePart)

  if (quotes.some((quote) => quoteKey(quote) === quoteKey({ ...candidate, text }))) return { outcome: "duplicate" }
  if (quotes.length >= options.limit) return { outcome: "limit" }
  const clipped = text.slice(0, options.chars)

  return {
    outcome: "appended",
    truncated: clipped.length < text.length,
    prompt: [
      ...prompt,
      {
        type: "quote",
        sessionID: candidate.sessionID,
        messageID: candidate.messageID,
        role: candidate.role,
        text: clipped,
        ...(clipped.length < text.length ? { truncated: true } : {}),
      },
    ],
  }
}

/** Removes one quote and leaves every other part of the draft untouched. */
export function removeQuote(prompt: Prompt, quote: QuotePart): Prompt {
  const key = quoteKey(quote)

  return prompt.filter((part) => !isQuotePart(part) || quoteKey(part) !== key)
}
