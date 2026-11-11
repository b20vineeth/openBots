import { describe, expect, test } from "bun:test"
import { buildPromptRequest } from "./request"

describe("buildPromptRequest", () => {
  test("sends pasted text with the typed message in prompt order", () => {
    const request = buildPromptRequest({
      prompt: [
        { type: "text", content: "Summarize this", start: 0, end: 14 },
        { type: "paste", id: "paste_1", filename: "Pasted text", mime: "text/plain", text: "alpha\n  beta" },
      ],
      context: [],
      images: [],
      text: "Summarize this",
      sessionDirectory: "/tmp/project",
    })

    expect(request.text).toBe("Summarize this\nalpha\n  beta")
    expect(request.displayText).toBe("Summarize this")
  })
})
