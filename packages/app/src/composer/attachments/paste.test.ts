import { describe, expect, test } from "bun:test"
import { PASTE_ATTACHMENT_LINES, pasteAttachmentText } from "./paste"

const lines = (count: number) => Array.from({ length: count }, (_, index) => `line ${index + 1}`).join("\n")

describe("pasteAttachmentText", () => {
  test("keeps pastes below the threshold inline", () => {
    expect(pasteAttachmentText(lines(PASTE_ATTACHMENT_LINES - 1))).toBeUndefined()
    expect(pasteAttachmentText("one line")).toBeUndefined()
  })

  test("attaches the first paste that reaches the threshold", () => {
    expect(pasteAttachmentText(lines(PASTE_ATTACHMENT_LINES))).toBe(lines(PASTE_ATTACHMENT_LINES))
  })

  test("attaches long pastes without changing their content", () => {
    const text = lines(120)

    expect(pasteAttachmentText(text)).toBe(text)
  })
})
