export * as ConversationNav from "./conversation-nav.js"

/**
 * Conversation navigation state for one session: bookmarks, pins, outline and bounded text search.
 *
 * Everything here is keyed by the session and stable message ID, so one conversation can never see or
 * annotate another's messages. The model is pure; the panel persists it separately.
 */
export type Role = "user" | "assistant" | "tool" | "system"

export interface NavMessage {
  readonly id: string
  readonly role: Role
  readonly text: string
  readonly at: number
}

export type AnnotationKind = "bookmark" | "pin"

export interface Annotation {
  readonly sessionID: string
  readonly messageID: string
  readonly kind: AnnotationKind
  readonly at: number
}

export interface SearchMatch {
  readonly messageID: string
  readonly role: Role
  readonly snippet: string
  readonly start: number
  readonly end: number
}

export interface OutlineEntry {
  readonly messageID: string
  readonly title: string
  readonly kind: "heading" | "task" | "verification"
}

export interface Stored {
  readonly version: 1
  readonly annotations: readonly Annotation[]
}

export const STORAGE_VERSION = 1
export const SEARCH_LIMIT = 100
export const SNIPPET_WIDTH = 140

/** Case-insensitive search over one session, bounded and truncated rather than unbounded. */
export function search(
  sessionID: string,
  messages: readonly NavMessage[],
  query: string,
  limit = SEARCH_LIMIT,
): { matches: readonly SearchMatch[]; truncated: boolean } {
  const needle = query.trim().toLowerCase()
  if (needle.length === 0) return { matches: [], truncated: false }
  const matches: SearchMatch[] = []
  for (const message of messages) {
    if (matches.length >= limit) return { matches, truncated: true }
    const at = message.text.toLowerCase().indexOf(needle)
    if (at === -1) continue
    const start = Math.max(0, at - Math.floor(SNIPPET_WIDTH / 3))
    matches.push({
      messageID: message.id,
      role: message.role,
      snippet: message.text.slice(start, start + SNIPPET_WIDTH),
      start: at - start,
      end: at - start + needle.length,
    })
  }
  return { matches, truncated: matches.length >= limit }
}

/** Headings only; a task summary is an outline entry when the host marks it as one. */
export function outline(messages: readonly NavMessage[]): readonly OutlineEntry[] {
  return messages.flatMap((message): OutlineEntry[] => {
    const heading = /^#{1,6}\s+(.+)$/m.exec(message.text)
    if (heading?.[1] === undefined) return []
    return [{ messageID: message.id, title: heading[1].trim(), kind: "heading" }]
  })
}

/** One bookmark and one pin per message; toggling an existing kind removes it. */
export function toggle(
  annotations: readonly Annotation[],
  input: { sessionID: string; messageID: string; kind: AnnotationKind; at: number },
): readonly Annotation[] {
  const exists = annotations.some(
    (item) =>
      item.sessionID === input.sessionID && item.messageID === input.messageID && item.kind === input.kind,
  )
  if (exists)
    return annotations.filter(
      (item) =>
        !(item.sessionID === input.sessionID && item.messageID === input.messageID && item.kind === input.kind),
    )
  return [...annotations, { sessionID: input.sessionID, messageID: input.messageID, kind: input.kind, at: input.at }]
}

export function has(
  annotations: readonly Annotation[],
  sessionID: string,
  messageID: string,
  kind: AnnotationKind,
): boolean {
  return annotations.some(
    (item) => item.sessionID === sessionID && item.messageID === messageID && item.kind === kind,
  )
}

export function list(
  annotations: readonly Annotation[],
  sessionID: string,
  kind: AnnotationKind,
): readonly Annotation[] {
  return annotations.filter((item) => item.sessionID === sessionID && item.kind === kind)
}

/** Messages the user has not seen yet: assistant messages after the last read timestamp. */
export function unread(messages: readonly NavMessage[], readAt: number): number {
  return messages.filter((message) => message.role === "assistant" && message.at > readAt).length
}

/**
 * Message text as portable Markdown. The host supplies already-authorized text; hidden tool metadata
 * never reaches this function, and a long body is copied in full because the user asked for it.
 */
export function copyMarkdown(message: NavMessage): string {
  const body = message.text.trim()
  if (message.role === "user") return `> ${body.replace(/\n/g, "\n> ")}`
  return body
}

export function encode(annotations: readonly Annotation[]): string {
  return JSON.stringify({ version: STORAGE_VERSION, annotations } satisfies Stored)
}

/** Unknown or older payloads decode to nothing, so a stale entry cannot corrupt the panel. */
export function decode(value: string | null): readonly Annotation[] {
  if (value === null) return []
  try {
    const parsed: unknown = JSON.parse(value)
    if (typeof parsed !== "object" || parsed === null) return []
    const record = parsed as { version?: unknown; annotations?: unknown }
    if (record.version !== STORAGE_VERSION || !Array.isArray(record.annotations)) return []
    return record.annotations.filter((item): item is Annotation => {
      if (typeof item !== "object" || item === null) return false
      const entry = item as { sessionID?: unknown; messageID?: unknown; kind?: unknown; at?: unknown }
      return (
        typeof entry.sessionID === "string" &&
        typeof entry.messageID === "string" &&
        (entry.kind === "bookmark" || entry.kind === "pin") &&
        typeof entry.at === "number"
      )
    })
  } catch {
    return []
  }
}
