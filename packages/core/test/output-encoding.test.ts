import { describe, expect, test } from "bun:test"
import { decodeConsoleOutput } from "@openbots/core/shell/output-encoding"

const bytes = (...values: number[]) => Uint8Array.from(values)

describe("console output decoding", () => {
  test("keeps UTF-8 text exactly as the child wrote it", () => {
    const text = "世界 Привет äöü"
    expect(decodeConsoleOutput(new TextEncoder().encode(text))).toBe(text)
  })

  test("strips a UTF-8 byte order mark", () => {
    expect(decodeConsoleOutput(Uint8Array.from([0xef, 0xbb, 0xbf, 0x68, 0x69]))).toBe("hi")
  })

  test("decodes UTF-16 output that states its byte order", () => {
    const text = "世界 ä"
    const utf16 = Buffer.from(text, "utf16le")
    expect(decodeConsoleOutput(Uint8Array.from([0xff, 0xfe, ...utf16]))).toBe(text)
  })

  test("keeps ASCII unchanged", () => {
    expect(decodeConsoleOutput(new TextEncoder().encode("plain ascii\n"))).toBe("plain ascii\n")
  })

  test.skipIf(process.platform !== "win32")("decodes the OEM code page a console child writes", () => {
    // Measured from cmd: ä 0x84, ö 0x94, ü 0x81, ß 0xE1 in the system code page.
    expect(decodeConsoleOutput(bytes(0x84, 0x94, 0x81, 0xe1), 437)).toBe("äöüß")
    expect(decodeConsoleOutput(Uint8Array.from([0x78, 0x20, 0x84]), 437)).toBe("x ä")
  })

  test.skipIf(process.platform !== "win32")("decodes a Cyrillic OEM code page", () => {
    // Привет in IBM866: П 0x8F, р 0xE0, и 0xA8, в 0xA2, е 0xA5, т 0xE2.
    expect(decodeConsoleOutput(bytes(0x8f, 0xe0, 0xa8, 0xa2, 0xa5, 0xe2), 866)).toBe("Привет")
  })

  test.skipIf(process.platform !== "win32")("decodes a Western ANSI code page", () => {
    expect(decodeConsoleOutput(bytes(0x63, 0x61, 0x66, 0xe9), 1252)).toBe("café")
  })

  test.skipIf(process.platform !== "win32")("never turns a lossy replacement into a different character", () => {
    // The child already replaced what its code page could not encode, so `?` stays `?`.
    expect(decodeConsoleOutput(new TextEncoder().encode("?? ??"), 437)).toBe("?? ??")
  })
})
