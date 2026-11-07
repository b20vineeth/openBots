import { describe, expect, test } from "bun:test"
import {
  copyMarkdown,
  decode,
  encode,
  has,
  list,
  outline,
  search,
  toggle,
  unread,
  type Annotation,
  type NavMessage,
} from "../src/timeline/conversation-nav.js"

const message = (input: Partial<NavMessage> & { id: string; text: string }): NavMessage => ({
  role: "assistant",
  at: 1,
  ...input,
})

const messages: readonly NavMessage[] = [
  message({ id: "m1", role: "user", text: "Create Playwright tests for login", at: 1 }),
  message({ id: "m2", text: "## Implementation\n\nAdded the login spec.", at: 2 }),
  message({ id: "m3", role: "tool", text: "login: 3 passed", at: 3 }),
]

describe("conversation navigation model", () => {
  test("searches every role and reports the first match position", () => {
    const result = search("ses-1", messages, "login")
    expect(result.matches.map((match) => match.messageID)).toEqual(["m1", "m2", "m3"])
    const first = result.matches[0]!
    expect(first.snippet.slice(first.start, first.end).toLowerCase()).toBe("login")
  })

  test("an empty query and a short limit behave predictably", () => {
    expect(search("ses-1", messages, "").matches).toEqual([])
    const limited = search("ses-1", messages, "login", 1)
    expect(limited.matches).toHaveLength(1)
    expect(limited.truncated).toBe(true)
  })

  test("outline keeps headings and drops ordinary prose", () => {
    expect(outline(messages)).toEqual([{ messageID: "m2", title: "Implementation", kind: "heading" }])
  })

  test("toggling a bookmark adds once and removes on repeat", () => {
    const added = toggle([], { sessionID: "ses-1", messageID: "m1", kind: "bookmark", at: 5 })
    expect(added).toHaveLength(1)
    expect(has(added, "ses-1", "m1", "bookmark")).toBe(true)
    expect(toggle(added, { sessionID: "ses-1", messageID: "m1", kind: "bookmark", at: 6 })).toEqual([])
    expect(toggle(added, { sessionID: "ses-1", messageID: "m1", kind: "pin", at: 6 })).toHaveLength(2)
  })

  test("list is scoped to one session and kind", () => {
    const annotations: readonly Annotation[] = [
      { sessionID: "ses-1", messageID: "m1", kind: "pin", at: 1 },
      { sessionID: "ses-2", messageID: "m2", kind: "pin", at: 2 },
      { sessionID: "ses-1", messageID: "m3", kind: "bookmark", at: 3 },
    ]
    expect(list(annotations, "ses-1", "pin").map((item) => item.messageID)).toEqual(["m1"])
    expect(list(annotations, "ses-1", "bookmark").map((item) => item.messageID)).toEqual(["m3"])
  })

  test("unread counts only assistant messages newer than the read mark", () => {
    expect(unread(messages, 0)).toBe(1)
    expect(unread(messages, 10)).toBe(0)
  })

  test("copy markdown quotes user text and keeps assistant formatting", () => {
    expect(copyMarkdown(messages[0]!)).toBe("> Create Playwright tests for login")
    expect(copyMarkdown(messages[1]!)).toContain("## Implementation")
  })

  test("stored annotations round-trip and reject foreign or malformed payloads", () => {
    const annotations: readonly Annotation[] = [{ sessionID: "ses-1", messageID: "m1", kind: "pin", at: 1 }]
    expect(decode(encode(annotations))).toEqual(annotations)
    expect(decode("not json")).toEqual([])
    expect(decode(JSON.stringify({ version: 2, annotations }))).toEqual([])
    expect(decode(JSON.stringify({ version: 1, annotations: [{ sessionID: 1 }] }))).toEqual([])
  })
})
