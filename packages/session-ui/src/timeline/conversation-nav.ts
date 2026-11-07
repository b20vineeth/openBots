export * as ConversationNav from "./conversation-nav.js"

/**
 * Conversation navigation state for one session: bookmarks, pins, checkpoints, outline and bounded text search.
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
  /** A task result that belongs in the outline beside markdown headings. */
  readonly task?: { readonly summary: string; readonly status: string }
}

export type AnnotationKind = "bookmark" | "pin" | "checkpoint" | "reaction"
export type ToggleKind = "bookmark" | "pin"

export interface Annotation {
  readonly sessionID: string
  readonly messageID: string
  readonly kind: AnnotationKind
  /** A checkpoint's user-facing name; bookmarks and pins have no value. */
  readonly value?: string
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

export interface Summary {
  readonly overview: string
  readonly decisions: readonly string[]
  readonly tasks: readonly string[]
  readonly unresolved: readonly string[]
  readonly sources: readonly { readonly messageID: string; readonly label: string }[]
}

export interface Stored {
  readonly version: 1
  readonly annotations: readonly Annotation[]
}

export const STORAGE_VERSION = 1
export const SEARCH_LIMIT = 100
export const SNIPPET_WIDTH = 140
export const QUOTE_LIMIT = 600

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

/** Markdown headings plus task and verification results the host supplies. */
export function outline(messages: readonly NavMessage[]): readonly OutlineEntry[] {
  return messages.flatMap((message): OutlineEntry[] => {
    const headings = [...message.text.matchAll(/^#{1,6}\s+(.+)$/gm)].flatMap((heading): OutlineEntry[] =>
      heading[1] === undefined ? [] : [{ messageID: message.id, title: heading[1].trim(), kind: "heading" }],
    )
    if (message.task === undefined) return headings
    return [
      ...headings,
      {
        messageID: message.id,
        title: message.task.summary,
        kind: /\bverif/i.test(message.task.summary) ? "verification" : "task",
      },
    ]
  })
}

/** One bookmark and one pin per message; toggling an existing kind removes it. */
export function toggle(
  annotations: readonly Annotation[],
  input: { sessionID: string; messageID: string; kind: ToggleKind; at: number },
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

/** A named position in the conversation. It is a reference, never a replayable execution boundary. */
export function reaction(
  annotations: readonly Annotation[],
  input: { sessionID: string; messageID: string; value: string; at: number },
): readonly Annotation[] {
  const existing = annotations.find(
    (item) =>
      item.sessionID === input.sessionID &&
      item.messageID === input.messageID &&
      item.kind === "reaction" &&
      item.value === input.value,
  )
  if (existing)
    return annotations.filter(
      (item) =>
        !(
          item.sessionID === input.sessionID &&
          item.messageID === input.messageID &&
          item.kind === "reaction" &&
          item.value === input.value
        ),
    )
  return [...annotations, { ...input, kind: "reaction" }]
}

export function checkpoint(
  annotations: readonly Annotation[],
  input: { sessionID: string; messageID: string; name: string; at: number },
): readonly Annotation[] {
  return [
    ...annotations.filter(
      (item) =>
        !(
          item.sessionID === input.sessionID &&
          item.messageID === input.messageID &&
          item.kind === "checkpoint"
        ),
    ),
    { sessionID: input.sessionID, messageID: input.messageID, kind: "checkpoint", value: input.name, at: input.at },
  ]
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
  const body = redact(message.text.trim())
  if (message.role === "user") return `> ${body.replace(/\n/g, "\n> ")}`
  return body
}

/**
 * A bounded quote block for the composer. Source IDs stay with the text, while credential-shaped
 * values are removed before the quote can leave the conversation.
 */
export function summary(messages: readonly NavMessage[]): Summary {
  const lines = messages.flatMap((message) =>
    message.text
      .split(/\r?\n/)
      .map((line) => line.replace(/^\s*(?:[-*+]|#{1,6})\s*/, "").trim())
      .filter(Boolean)
      .map((line) => ({ messageID: message.id, role: message.role, line })),
  )
  const unique = (values: readonly string[]) => [...new Set(values.map((value) => redact(value)))].slice(0, 6)
  const firstUser = messages.find((message) => message.role === "user")
  const headings = messages.flatMap((message) =>
    [...message.text.matchAll(/^#{1,6}\s+(.+)$/gm)].flatMap((heading) =>
      heading[1] === undefined ? [] : [heading[1].trim()],
    ),
  )
  const decisions = lines.filter((item) => /\b(decided|decision|chose|chosen|approved|resolved)\b/i.test(item.line))
  const tasks = [
    ...messages.flatMap((message) => (message.task === undefined ? [] : [message.task.summary])),
    ...lines.filter((item) => /\b(todo|task|next step|remaining|follow-up)\b/i.test(item.line)).map((item) => item.line),
  ]
  const unresolved = lines.filter((item) =>
    /\b(unresolved|open question|not resolved|remaining|blocked|failed)\b/i.test(item.line),
  )
  const sourceIDs = [
    ...(firstUser === undefined ? [] : [firstUser.id]),
    ...decisions.map((item) => item.messageID),
    ...tasks.flatMap((task) => messages.filter((message) => message.text.includes(task)).map((message) => message.id)),
    ...unresolved.map((item) => item.messageID),
  ]
  const sources = [...new Set(sourceIDs)].flatMap((messageID) => {
    const message = messages.find((item) => item.id === messageID)
    return message === undefined ? [] : [{ messageID, label: `${message.role} · ${message.id}` }]
  })

  return {
    overview: [
      firstUser === undefined ? undefined : redact(firstUser.text.replace(/\s+/g, " ").slice(0, 240)),
      ...headings.slice(0, 4),
    ]
      .filter((value): value is string => value !== undefined && value.length > 0)
      .join(" · "),
    decisions: unique(decisions.map((item) => item.line)),
    tasks: unique(tasks),
    unresolved: unique(unresolved.map((item) => item.line)),
    sources,
  }
}

export function quote(messages: readonly NavMessage[], messageIDs: readonly string[]): string {
  const selected = new Set(messageIDs)
  return messages
    .filter((message) => selected.has(message.id))
    .map((message) => {
      const text = redact(message.text.trim())
      const excerpt = text.length > QUOTE_LIMIT ? `${text.slice(0, QUOTE_LIMIT)}…` : text
      return `> **${message.role} · ${message.id}**\n>\n> ${excerpt.replace(/\n/g, "\n> ")}`
    })
    .join("\n\n")
}

export function exportMarkdown(input: {
  sessionID: string
  title: string
  messages: readonly NavMessage[]
  annotations?: readonly Annotation[]
}): string {
  const lines = [`# ${input.title}`, "", `Session: ${input.sessionID}`, ""]
  for (const message of input.messages) {
    if (message.id.length === 0) continue
    lines.push(
      `## ${message.role} · ${message.id} · ${new Date(message.at).toISOString()}`,
      "",
      redact(message.text.trim()),
      "",
    )
  }
  const annotations = (input.annotations ?? []).filter((item) => item.sessionID === input.sessionID)
  if (annotations.length > 0) {
    lines.push("## Navigation", "")
    for (const annotation of annotations) {
      lines.push(
        `- ${annotation.kind}: ${annotation.value ?? annotation.messageID} (${annotation.messageID})`,
      )
    }
  }
  return lines.join("\n")
}

function redact(text: string) {
  return text.replace(
    /((?:token|password|secret|api[_-]?key|authorization)\s*[:=]\s*)\S+/gi,
    "$1[redacted]",
  )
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
      const entry = item as {
        sessionID?: unknown
        messageID?: unknown
        kind?: unknown
        value?: unknown
        at?: unknown
      }
      return (
        typeof entry.sessionID === "string" &&
        typeof entry.messageID === "string" &&
        (entry.kind === "bookmark" ||
          entry.kind === "pin" ||
          entry.kind === "checkpoint" ||
          entry.kind === "reaction") &&
        (entry.value === undefined || typeof entry.value === "string") &&
        typeof entry.at === "number"
      )
    })
  } catch {
    return []
  }
}
