import { describe, expect, test } from "bun:test"
import { resolveWorkingPhase } from "./working-phase"

const idle = {
  busy: true,
  blocked: false,
  active: true,
  retried: false,
  failed: false,
  drafting: false,
  running: false,
  responding: false,
} as const

describe("resolveWorkingPhase", () => {
  test("thinks while the model has neither called a tool nor streamed text", () => {
    expect(resolveWorkingPhase(idle)).toBe("thinking")
  })

  test("names the tools a running call is waiting for", () => {
    expect(resolveWorkingPhase({ ...idle, running: true })).toBe("tools")
  })

  test("responds once the first token has arrived", () => {
    expect(resolveWorkingPhase({ ...idle, responding: true })).toBe("responding")
  })

  test("a running tool outranks text that is streaming beside it", () => {
    expect(resolveWorkingPhase({ ...idle, running: true, responding: true })).toBe("tools")
  })

  test.each([
    [{ busy: false }, "an idle Session"],
    [{ active: false }, "a Session with no active message"],
    [{ blocked: true }, "a pending permission or form"],
    [{ retried: true }, "a provider retry"],
    [{ failed: true }, "a failed reply"],
    [{ drafting: true }, "text the model has not streamed yet"],
  ])("shows nothing for %p (%s)", (override) => {
    expect(resolveWorkingPhase({ ...idle, ...override })).toBeUndefined()
  })

  test("returns to thinking when a tool finishes and no text has streamed", () => {
    expect(resolveWorkingPhase({ ...idle, running: false, responding: false })).toBe("thinking")
  })
})
