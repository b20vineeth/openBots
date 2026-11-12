import { describe, expect, test } from "bun:test"
import { KnowledgeText } from "../src/knowledge-text"

const encoder = new TextEncoder()

const markdown = `# Closure Summary

The browser automation agent closes the tabs it opened.

## Checklist

- Capture the current page
- Stop when the task is done

\`\`\`ts
const agent = createAgent({ browser: true })
console.log(agent.status)
\`\`\`
`

describe("KnowledgeText Markdown decoding", () => {
  test("keeps headings, lists, and fenced code blocks", () => {
    const result = KnowledgeText.extract("markdown", encoder.encode(markdown))
    expect(result).toEqual({ ok: true, text: markdown })
    if (result.ok) {
      expect(result.text).toContain("# Closure Summary")
      expect(result.text).toContain("- Capture the current page")
      expect(result.text).toContain("```ts\nconst agent = createAgent({ browser: true })")
    }
  })

  test("strips a UTF-8 BOM and normalizes CRLF line endings", () => {
    const bytes = new Uint8Array([0xef, 0xbb, 0xbf, ...encoder.encode("# Notes\r\n\r\n- one\r\n- two\r\n")])
    expect(KnowledgeText.extract("markdown", bytes)).toEqual({
      ok: true,
      text: "# Notes\n\n- one\n- two\n",
    })
  })

  test("decodes a UTF-16LE document written with a BOM", () => {
    const bytes = new Uint8Array([0xff, 0xfe, ...Buffer.from("# Résumé\r\n\r\n- café\r\n", "utf16le")])
    expect(KnowledgeText.extract("markdown", bytes)).toEqual({
      ok: true,
      text: "# Résumé\n\n- café\n",
    })
  })

  test("decodes a UTF-16BE document written with a BOM", () => {
    const text = "# Big endian\n"
    const bytes = new Uint8Array([0xfe, 0xff, ...Buffer.from(text, "utf16le").swap16()])
    expect(KnowledgeText.extract("markdown", bytes)).toEqual({ ok: true, text })
  })

  test("rejects invalid text encoding instead of guessing", () => {
    expect(KnowledgeText.extract("markdown", new Uint8Array([0xc3, 0x28]))).toEqual({
      ok: false,
      message: "This file contains invalid text encoding.",
    })
  })

  test("rejects binary content renamed to Markdown", () => {
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00])
    expect(KnowledgeText.extract("markdown", png)).toEqual({
      ok: false,
      message: "This file contains binary content, not text.",
    })
    expect(KnowledgeText.extract("markdown", new Uint8Array([0x41, 0x00, 0x42]))).toEqual({
      ok: false,
      message: "This file contains binary content, not text.",
    })
  })

  test("rejects an empty document and whitespace-only content", () => {
    expect(KnowledgeText.extract("markdown", new Uint8Array()).ok).toBe(false)
    expect(KnowledgeText.extract("markdown", encoder.encode("  \r\n\t\n"))).toEqual({
      ok: false,
      message: "This document is empty.",
    })
  })

  test("produces searchable passages for a large Markdown document", () => {
    const long = markdown.repeat(40)
    const result = KnowledgeText.extract("markdown", encoder.encode(long))
    expect(result.ok).toBe(true)
    if (!result.ok) return
    const chunks = KnowledgeText.chunk(result.text)
    expect(chunks.length).toBeGreaterThan(1)
    expect(chunks.every((chunk) => chunk.text.length > 0)).toBe(true)
  })
})
