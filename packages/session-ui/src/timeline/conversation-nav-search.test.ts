import { describe, expect, test } from "bun:test"
import { ConversationNav } from "./conversation-nav.js"

const message = (id: string, text: string, role: ConversationNav.Role = "assistant"): ConversationNav.NavMessage => ({
  id,
  role,
  text,
  at: 0,
})

describe("ConversationNav.search", () => {
  test("finds a case-insensitive match and marks only the matched span", () => {
    const { matches, truncated } = ConversationNav.search(
      "ses",
      [message("m1", "Fix the Cancelled request path")],
      "cancelled",
    )

    expect(truncated).toBe(false)
    expect(matches).toHaveLength(1)
    const match = matches[0]!
    expect(match.messageID).toBe("m1")
    // The offsets point at the term inside the snippet, which is what the panel underlines.
    expect(match.snippet.slice(match.start, match.end)).toBe("Cancelled")
  })

  test("returns one match per message and skips messages without the term", () => {
    const { matches } = ConversationNav.search(
      "ses",
      [message("m1", "cache warm"), message("m2", "nothing here"), message("m3", "cache cold")],
      "cache",
    )

    expect(matches.map((item) => item.messageID)).toEqual(["m1", "m3"])
  })

  test("bounds results and reports truncation", () => {
    const messages = Array.from({ length: 5 }, (_, index) => message(`m${index}`, "the same text"))

    const { matches, truncated } = ConversationNav.search("ses", messages, "same", 2)

    expect(matches).toHaveLength(2)
    expect(truncated).toBe(true)
  })

  test("ignores an empty or whitespace-only query", () => {
    expect(ConversationNav.search("ses", [message("m1", "text")], "   ")).toEqual({ matches: [], truncated: false })
  })
})
