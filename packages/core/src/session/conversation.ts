export * as ConversationNavigation from "./conversation.js"

import { TaskResult } from "@openbots/schema/task-result"
import type { Conversation } from "@openbots/schema/conversation"

/**
 * Conversation-scoped search, outline and export.
 *
 * These are pure functions over messages the caller already authorized, so a search cannot widen its
 * scope and an export cannot reach another project. Matching is bounded: a long conversation returns
 * a truncated result instead of scanning indefinitely.
 */
export interface Message {
  readonly id: string
  readonly sessionID: string
  readonly role: Conversation.Role
  readonly text: string
  readonly at: number
  readonly task?: {
    readonly summary: string
    readonly status: string
  }
}

export interface SearchInput {
  readonly sessionID: string
  readonly query: string
  readonly messages: readonly Message[]
  readonly limit?: number
  readonly snippet?: number
}

export const DEFAULT_LIMIT = 100
export const DEFAULT_SNIPPET = 160

/**
 * Case-insensitive substring search over one session's messages.
 *
 * A different session's message is skipped even when the caller passes it, and an empty query returns
 * no matches, so the panel never shows every message as a "result".
 */
export function search(input: SearchInput): Conversation.SearchResult {
  const query = input.query.trim()
  if (query.length === 0) return { sessionID: input.sessionID, query, matches: [], truncated: false }
  const limit = input.limit ?? DEFAULT_LIMIT
  const width = input.snippet ?? DEFAULT_SNIPPET
  const matches: Conversation.Match[] = []
  let scanned = 0
  let truncated = false
  for (const message of input.messages) {
    if (message.sessionID !== input.sessionID) continue
    if (matches.length >= limit) {
      truncated = true
      break
    }
    scanned++
    const index = message.text.toLowerCase().indexOf(query.toLowerCase())
    if (index === -1) continue
    const start = Math.max(0, index - Math.floor(width / 3))
    const snippet = message.text.slice(start, start + width)
    matches.push({
      messageID: message.id,
      role: message.role,
      snippet,
      highlights: occurrences(snippet, query).map((at) => ({ start: at, end: at + query.length })),
      at: message.at,
    })
  }
  if (!truncated && scanned < input.messages.filter((message) => message.sessionID === input.sessionID).length)
    return { sessionID: input.sessionID, query, matches, truncated: false }
  return { sessionID: input.sessionID, query, matches, truncated }
}

function occurrences(text: string, query: string) {
  const found: number[] = []
  const needle = query.toLowerCase()
  const haystack = text.toLowerCase()
  let index = haystack.indexOf(needle)
  while (index !== -1 && found.length < 20) {
    found.push(index)
    index = haystack.indexOf(needle, index + Math.max(1, needle.length))
  }
  return found
}

/**
 * A navigable outline from markdown headings, task results and verification summaries.
 *
 * Only content the conversation actually contains becomes an entry; no section is invented to make the
 * outline look complete.
 */
export function outline(messages: readonly Message[]): readonly Conversation.OutlineEntry[] {
  return messages.flatMap((message): Conversation.OutlineEntry[] => {
    const heading = /^(#{1,6})\s+(.+)$/m.exec(message.text)
    if (heading?.[2] !== undefined)
      return [{ messageID: message.id, title: heading[2].trim(), kind: "heading", at: message.at }]
    if (message.task !== undefined) {
      const kind = /\bverif/i.test(message.task.summary) ? "verification" : "task"
      return [{ messageID: message.id, title: message.task.summary, kind, at: message.at }]
    }
    return []
  })
}

/** Adds or replaces an annotation, keeping one bookmark, one pin and one reaction per message. */
export function annotate(
  annotations: readonly Conversation.Annotation[],
  next: Conversation.Annotation,
): readonly Conversation.Annotation[] {
  return [
    ...annotations.filter(
      (item) =>
        !(item.sessionID === next.sessionID && item.messageID === next.messageID && item.kind === next.kind),
    ),
    next,
  ]
}

export function unannotate(
  annotations: readonly Conversation.Annotation[],
  input: { sessionID: string; messageID: string; kind: Conversation.AnnotationKind },
): readonly Conversation.Annotation[] {
  return annotations.filter(
    (item) =>
      !(item.sessionID === input.sessionID && item.messageID === input.messageID && item.kind === input.kind),
  )
}

/** The existing scrubber, plus credential-shaped pairs it may not know about. */
const scrub = (text: string) =>
  TaskResult.redact(text).replace(/((?:token|password|secret|api[_-]?key|authorization)\s*[:=]\s*)\S+/gi, "$1[redacted]")

/** Markdown export. Secrets are redacted before anything is written. */
export function markdown(input: {
  sessionID: string
  title: string
  messages: readonly Message[]
}): Conversation.ExportDocument {
  const lines = [`# ${input.title}`, "", `Session: ${input.sessionID}`, ""]
  for (const message of input.messages) {
    if (message.sessionID !== input.sessionID) continue
    lines.push(`## ${message.role}`, "", scrub(message.text), "")
  }
  return {
    sessionID: input.sessionID,
    format: "markdown",
    content: lines.join("\n"),
    messages: input.messages.filter((message) => message.sessionID === input.sessionID).length,
  }
}

/** JSON export keeps stable identifiers; it never serializes hidden tool metadata. */
export function json(input: {
  sessionID: string
  messages: readonly Message[]
  annotations?: readonly Conversation.Annotation[]
}): Conversation.ExportDocument {
  const messages = input.messages
    .filter((message) => message.sessionID === input.sessionID)
    .map((message) => ({
      id: message.id,
      role: message.role,
      at: message.at,
      text: scrub(message.text),
      ...(message.task === undefined ? {} : { task: message.task }),
    }))
  return {
    sessionID: input.sessionID,
    format: "json",
    content: JSON.stringify(
      {
        sessionID: input.sessionID,
        messages,
        annotations: (input.annotations ?? []).filter((item) => item.sessionID === input.sessionID),
      },
      null,
      2,
    ),
    messages: messages.length,
  }
}
