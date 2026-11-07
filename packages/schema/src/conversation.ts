export * as Conversation from "./conversation.js"

import { Schema } from "effect"
import { optional, NonNegativeInt } from "./schema.js"

/**
 * The contract for conversation navigation: search, outline, annotations and exports.
 *
 * Every reference is a stable message ID, and every search is scoped to one session, so nothing here
 * can reach another conversation or duplicate message content.
 */
export const Role = Schema.Literals(["user", "assistant", "tool", "system"]).annotate({
  identifier: "Conversation.Role",
})
export type Role = typeof Role.Type

/** A highlight is a half-open character range in the matched text, not markup. */
export const Highlight = Schema.Struct({
  start: NonNegativeInt,
  end: NonNegativeInt,
}).annotate({ identifier: "Conversation.Highlight" })
export type Highlight = typeof Highlight.Type

export const Match = Schema.Struct({
  messageID: Schema.String,
  role: Role,
  /** Bounded excerpt around the first match. */
  snippet: Schema.String,
  highlights: Schema.Array(Highlight),
  at: NonNegativeInt,
}).annotate({ identifier: "Conversation.Match" })
export type Match = typeof Match.Type

export const SearchResult = Schema.Struct({
  sessionID: Schema.String,
  query: Schema.String,
  matches: Schema.Array(Match),
  /** True when the bounded search stopped before the conversation ended. */
  truncated: Schema.Boolean,
}).annotate({ identifier: "Conversation.SearchResult" })
export type SearchResult = typeof SearchResult.Type

export const AnnotationKind = Schema.Literals(["bookmark", "pin", "reaction"]).annotate({
  identifier: "Conversation.AnnotationKind",
})
export type AnnotationKind = typeof AnnotationKind.Type

export const Annotation = Schema.Struct({
  sessionID: Schema.String,
  messageID: Schema.String,
  kind: AnnotationKind,
  /** A bookmark or pin has no value; a reaction stores its short emoji or label. */
  value: optional(Schema.String),
  at: NonNegativeInt,
}).annotate({ identifier: "Conversation.Annotation" })
export type Annotation = typeof Annotation.Type

export const OutlineEntry = Schema.Struct({
  messageID: Schema.String,
  title: Schema.String,
  kind: Schema.Literals(["heading", "task", "verification"]),
  at: NonNegativeInt,
}).annotate({ identifier: "Conversation.OutlineEntry" })
export type OutlineEntry = typeof OutlineEntry.Type

export const ExportFormat = Schema.Literals(["markdown", "json"]).annotate({
  identifier: "Conversation.ExportFormat",
})
export type ExportFormat = typeof ExportFormat.Type

export const ExportDocument = Schema.Struct({
  sessionID: Schema.String,
  format: ExportFormat,
  content: Schema.String,
  messages: NonNegativeInt,
}).annotate({ identifier: "Conversation.ExportDocument" })
export type ExportDocument = typeof ExportDocument.Type
