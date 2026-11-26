import { describe, expect, test } from "bun:test"
import { parseOptions } from "./plugin-options"

/**
 * The options an operator types are validated against the API contract before an approval is
 * requested. These cases are the restored check: a JSON object is accepted unchanged, and anything
 * the backend would reject is refused locally with the message the dialog shows.
 */

describe("plugin options", () => {
  test("accepts a JSON object unchanged", () => {
    expect(parseOptions('{"region":"eu","retries":3}')).toEqual({
      ok: true,
      options: { region: "eu", retries: 3 },
    })
  })

  test("keeps nested values and unexpected properties, which the contract allows", () => {
    const text = '{"matrix":[[1,2],[3]],"nested":{"enabled":true,"threshold":null},"unknownKey":"kept"}'

    expect(parseOptions(text)).toEqual({
      ok: true,
      options: { matrix: [[1, 2], [3]], nested: { enabled: true, threshold: null }, unknownKey: "kept" },
    })
  })

  test("treats blank input as no options", () => {
    expect(parseOptions("")).toEqual({ ok: true, options: undefined })
    expect(parseOptions("   \n")).toEqual({ ok: true, options: undefined })
  })

  test("accepts an empty object, which is a legitimate empty configuration", () => {
    expect(parseOptions("{}")).toEqual({ ok: true, options: {} })
  })

  test("refuses malformed JSON", () => {
    expect(parseOptions("{region:eu}")).toEqual({ ok: false, reason: "invalid-json" })
  })

  test("refuses an array, a scalar and null, which are not option objects", () => {
    for (const text of ["[]", "[1,2]", '"text"', "42", "true", "null"]) {
      expect(parseOptions(text)).toEqual({ ok: false, reason: "not-an-object" })
    }
  })

  test("a request that was valid before the check existed still parses the same way", () => {
    // Same input an existing installation sends today: a flat object of primitives.
    const parsed = parseOptions('{"endpoint":"https://example.com","timeout":5000,"verbose":false}')

    expect(parsed.ok).toBe(true)
    expect(parsed.ok && parsed.options).toEqual({ endpoint: "https://example.com", timeout: 5000, verbose: false })
  })
})
