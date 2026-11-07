import { describe, expect, test } from "bun:test"
import {
  checkpoint,
  copyMarkdown,
  decode,
  encode,
  exportMarkdown,
  has,
  list,
  outline,
  quote,
  reaction,
  search,
  summary,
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

  test("a checkpoint is named, session-scoped and removed by message and kind", () => {
    const added = checkpoint([], { sessionID: "ses-1", messageID: "m2", name: "Before refactor", at: 20 })
    expect(added).toHaveLength(1)
    expect(list(added, "ses-1", "checkpoint")[0]?.value).toBe("Before refactor")
    expect(list(added, "ses-2", "checkpoint")).toEqual([])
  })

  test("task results join headings in the outline", () => {
    const withTask = message({
      id: "m4",
      text: "Finished the login work.",
      task: { summary: "Verification passed for login", status: "passed" },
    })
    expect(outline([withTask])).toEqual([
      { messageID: "m4", title: "Verification passed for login", kind: "verification" },
    ])
  })

  test("a reaction can be added, persisted and removed", () => {
    const added = reaction([], { sessionID: "ses-1", messageID: "m1", value: "👍", at: 1 })
    expect(has(added, "ses-1", "m1", "reaction")).toBe(true)
    expect(decode(encode(added))).toEqual(added)
    expect(reaction(added, { sessionID: "ses-1", messageID: "m1", value: "👍", at: 2 })).toEqual([])
  })

  test("quotes keep source ids and bounded text", () => {
    const result = quote(messages, ["m1", "m2"])
    expect(result).toContain("user · m1")
    expect(result).toContain("assistant · m2")
    expect(result).toContain("## Implementation")
  })

  test("copied and quoted text redacts credential-shaped values", () => {
    const secret = message({ id: "m5", text: "token=abc123 and password: hunter2" })
    const copied = copyMarkdown(secret)
    expect(copied).not.toContain("abc123")
    expect(copied).not.toContain("hunter2")
    expect(quote([secret], ["m5"])).not.toContain("abc123")
  })

  test("stored annotations round-trip and reject foreign or malformed payloads", () => {
    const annotations: readonly Annotation[] = [{ sessionID: "ses-1", messageID: "m1", kind: "pin", at: 1 }]
    expect(decode(encode(annotations))).toEqual(annotations)
    expect(decode("not json")).toEqual([])
    expect(decode(JSON.stringify({ version: 2, annotations }))).toEqual([])
    expect(decode(JSON.stringify({ version: 1, annotations: [{ sessionID: 1 }] }))).toEqual([])
  })

  test("summary separates decisions, tasks and unresolved work with source ids", () => {
    const source = [
      message({ id: "m1", role: "user", text: "Please fix the login flow" }),
      message({ id: "m2", text: "We decided to use the existing auth middleware.\nRemaining: add a regression test." }),
      message({ id: "m3", task: { summary: "Verification passed for login", status: "passed" }, text: "Done" }),
    ]
    const result = summary(source)
    expect(result.decisions[0]).toContain("decided")
    expect(result.tasks).toContain("Verification passed for login")
    expect(result.unresolved[0]).toContain("Remaining")
    expect(result.sources.map((item) => item.messageID)).toContain("m2")
  })

  test("markdown export preserves stable ids and redacts credentials", () => {
    const content = exportMarkdown({
      sessionID: "ses-1",
      title: "Login work",
      messages: [message({ id: "m1", text: "token=abc123 leaked", role: "user" })],
      annotations: [{ sessionID: "ses-1", messageID: "m1", kind: "pin", at: 1 }],
    })
    expect(content).toContain("## user · m1")
    expect(content).not.toContain("abc123")
    expect(content).toContain("- pin: m1")
  })
})
