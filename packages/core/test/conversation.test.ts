import { describe, expect, test } from "bun:test"
import type { Conversation } from "@openbots/schema/conversation"
import { annotate, json, markdown, outline, search, unannotate, type Message } from "../src/session/conversation.js"

const message = (input: Partial<Message> & { id: string; text: string }): Message => ({
  sessionID: "ses-1",
  role: "assistant",
  at: 1,
  ...input,
})

const messages: readonly Message[] = [
  message({ id: "m1", role: "user", text: "Create Playwright tests for the login page", at: 1 }),
  message({ id: "m2", text: "## Implementation\n\nI added the login spec.", at: 2 }),
  message({ id: "m3", sessionID: "ses-2", text: "login in another conversation", at: 3 }),
  message({ id: "m4", text: "Verification passed for the login workflow.", at: 4, task: { summary: "Verification passed for login", status: "passed" } }),
]

describe("conversation search", () => {
  test("finds matches only inside the requested conversation", () => {
    const result = search({ sessionID: "ses-1", query: "login", messages })
    expect(result.matches.map((match) => match.messageID)).toEqual(["m1", "m2", "m4"])
    expect(result.truncated).toBe(false)
  })

  test("reports highlight ranges and a bounded snippet", () => {
    const result = search({ sessionID: "ses-1", query: "login", messages, snippet: 30 })
    const first = result.matches[0]
    expect(first?.snippet).toContain("login")
    const highlight = first?.highlights[0]
    expect(first?.snippet.slice(highlight!.start, highlight!.end).toLowerCase()).toBe("login")
  })

  test("an empty query returns no matches", () => {
    expect(search({ sessionID: "ses-1", query: "   ", messages }).matches).toEqual([])
  })

  test("stops at the limit and marks the result truncated", () => {
    const many = Array.from({ length: 5 }, (_, index) => message({ id: `x${index}`, text: "needle" }))
    const result = search({ sessionID: "ses-1", query: "needle", messages: many, limit: 2 })
    expect(result.matches).toHaveLength(2)
    expect(result.truncated).toBe(true)
  })

  test("does not treat another session's identical text as a match", () => {
    const result = search({ sessionID: "ses-2", query: "login", messages })
    expect(result.matches.map((match) => match.messageID)).toEqual(["m3"])
  })
})

describe("conversation outline and annotations", () => {
  test("outlines headings and verification results", () => {
    const entries = outline(messages)
    expect(entries).toEqual([
      { messageID: "m2", title: "Implementation", kind: "heading", at: 2 },
      { messageID: "m4", title: "Verification passed for login", kind: "verification", at: 4 },
    ])
  })

  test("one bookmark per message, removable", () => {
    const first: Conversation.Annotation = { sessionID: "ses-1", messageID: "m1", kind: "bookmark", at: 1 }
    const replaced = annotate(annotate([], first), { ...first, at: 2 })
    expect(replaced).toHaveLength(1)
    expect(replaced[0]?.at).toBe(2)
    expect(unannotate(replaced, { sessionID: "ses-1", messageID: "m1", kind: "bookmark" })).toEqual([])
  })

  test("a different session's annotation is untouched", () => {
    const annotation: Conversation.Annotation = { sessionID: "ses-2", messageID: "m1", kind: "pin", at: 1 }
    expect(unannotate([annotation], { sessionID: "ses-1", messageID: "m1", kind: "pin" })).toEqual([annotation])
  })
})

describe("conversation export", () => {
  test("markdown includes only this session and preserves headings", () => {
    const document = markdown({ sessionID: "ses-1", title: "Login work", messages })
    expect(document.messages).toBe(3)
    expect(document.content).toContain("## Implementation")
    expect(document.content).not.toContain("another conversation")
  })

  test("json keeps stable ids and redacts secrets", () => {
    const document = json({
      sessionID: "ses-1",
      messages: [message({ id: "m1", text: "token=abc123 leaked", role: "user" })],
    })
    const parsed = JSON.parse(document.content) as { messages: Array<{ id: string; text: string }> }
    expect(parsed.messages[0]?.id).toBe("m1")
    expect(parsed.messages[0]?.text).not.toContain("abc123")
  })

  test("annotations of other sessions never enter the export", () => {
    const document = json({
      sessionID: "ses-1",
      messages,
      annotations: [{ sessionID: "ses-2", messageID: "m1", kind: "pin", at: 1 }],
    })
    expect(document.content).not.toContain("ses-2")
  })
})
