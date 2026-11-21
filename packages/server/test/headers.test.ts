import { describe, expect, test } from "bun:test"
import { HeaderConflictError, header, headerOrUndefined } from "../src/headers"

/**
 * The compatibility boundary is the only place a released OpenCode client's header spelling is read.
 * These tests pin the two properties that make keeping it safe: one spelling is enough, and two
 * spellings that disagree are refused rather than resolved in either direction.
 */
describe("legacy request headers", () => {
  test("reads the canonical spelling", () => {
    expect(header({ "x-openbots-directory": "%2Fwork" }, "x-openbots-directory")).toBe("%2Fwork")
  })

  test("accepts the legacy spelling an earlier client sends", () => {
    expect(header({ "x-opencode-directory": "%2Fwork" }, "x-openbots-directory")).toBe("%2Fwork")
    expect(header({ "x-opencode-ticket": "1" }, "x-openbots-ticket")).toBe("1")
    expect(header({ "x-opencode-session": "ses_1" }, "x-openbots-session")).toBe("ses_1")
  })

  test("accepts the same value sent under both names", () => {
    expect(
      header({ "x-openbots-directory": "%2Fwork", "x-opencode-directory": "%2Fwork" }, "x-openbots-directory"),
    ).toBe("%2Fwork")
  })

  test("refuses conflicting values instead of choosing one", () => {
    const headers = { "x-openbots-directory": "%2Fsafe", "x-opencode-directory": "%2Fother" }
    expect(() => header(headers, "x-openbots-directory")).toThrow(HeaderConflictError)
    // Call sites that must fail closed (a PTY ticket check) see no value at all.
    expect(headerOrUndefined(headers, "x-openbots-directory")).toBeUndefined()
  })

  test("reports a missing header as undefined", () => {
    expect(header({}, "x-openbots-directory")).toBeUndefined()
    expect(headerOrUndefined({}, "x-openbots-ticket")).toBeUndefined()
  })
})
