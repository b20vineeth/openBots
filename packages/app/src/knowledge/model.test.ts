import { describe, expect, test } from "bun:test"
import { base64 } from "./model"

describe("knowledge upload encoding", () => {
  test("encodes bytes as standard base64 the server can decode", () => {
    const bytes = new TextEncoder().encode("# Closure Summary\n\n- one\n- two\n")
    expect(base64(bytes)).toBe(Buffer.from(bytes).toString("base64"))
    expect(Buffer.from(base64(bytes), "base64")).toEqual(Buffer.from(bytes))
  })

  test("stays aligned across the chunking boundary", () => {
    const bytes = Uint8Array.from({ length: 0x8000 * 2 + 5 }, (_, index) => index % 251)
    expect(base64(bytes)).toBe(Buffer.from(bytes).toString("base64"))
  })
})
