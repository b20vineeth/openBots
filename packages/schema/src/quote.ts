export * as Quote from "./quote.js"

import { Schema } from "effect"
import { optional } from "./schema.js"
import { SessionID } from "./session-id.js"

export const Role = Schema.Literals(["user", "assistant"]).annotate({ identifier: "Quote.Role" })
export type Role = typeof Role.Type

const MessageID = Schema.String.check(Schema.isStartingWith("msg_")).annotate({
  identifier: "Quote.MessageID",
})

/**
 * A reference sent with a prompt. `text` is an optional local preview for optimistic rendering;
 * the server resolves the authoritative text from the referenced message and ignores it.
 */
export const Reference = Schema.Struct({
  sessionID: SessionID,
  messageID: MessageID,
  role: Role,
  text: Schema.String.pipe(optional),
}).annotate({ identifier: "Quote.Reference" })
export type Reference = typeof Reference.Type

/** A reference and the bounded snapshot that travels with the sent message. */
export const Resolved = Schema.Struct({
  sessionID: SessionID,
  messageID: MessageID,
  role: Role,
  text: Schema.String,
  truncated: Schema.Boolean.pipe(optional),
}).annotate({ identifier: "Quote.Resolved" })
export type Resolved = typeof Resolved.Type
