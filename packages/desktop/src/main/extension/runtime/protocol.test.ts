import { describe, expect, test } from "bun:test"
import { Option, Schema } from "effect"
import { Protocol } from "./protocol.js"

/**
 * Envelope rules for the extension-host mailbox.
 *
 * Both sides decode every frame through these schemas, so a malformed, mistyped or mis-versioned
 * frame is refused before it reaches an operation or an invocation context.
 */

type Json = Schema.Schema.Type<typeof Schema.Json>

const request = (value: Json) => Protocol.request(JSON.stringify(value))

const call = (value: Json) => Protocol.call(JSON.stringify(value))

const response = (value: Json) => Protocol.response(JSON.stringify(value))

const authorization = "invocation-1"

describe("extension protocol", () => {
  test("accepts the three requests a host writes for a runner", () => {
    expect(request({ protocol: 1, id: "r1", method: "activate", authorization })._tag).toBe("Some")
    expect(request({ protocol: 1, id: "r2", method: "invoke", authorization, name: "echo", input: null })._tag).toBe(
      "Some",
    )
    expect(request({ protocol: 1, id: "r3", method: "shutdown" })._tag).toBe("Some")
  })

  test.each([
    { name: "a version this build does not speak", value: { protocol: 2, id: "r1", method: "shutdown" } },
    { name: "no protocol field", value: { id: "r1", method: "shutdown" } },
    { name: "an empty id", value: { protocol: 1, id: "", method: "shutdown" } },
    { name: "an oversized id", value: { protocol: 1, id: "x".repeat(129), method: "shutdown" } },
    { name: "an unknown method", value: { protocol: 1, id: "r1", method: "eval", authorization } },
    { name: "an invoke without a name", value: { protocol: 1, id: "r1", method: "invoke", authorization, input: 1 } },
    {
      name: "an invoke with an empty name",
      value: { protocol: 1, id: "r1", method: "invoke", authorization, name: "", input: 1 },
    },
  ])("refuses a host request with $name", ({ value }) => {
    expect(request(value)._tag).toBe("None")
  })

  test("refuses a call without the invocation authorization it belongs to", () => {
    expect(call({ protocol: 1, id: "c1", method: "filesystem.read", params: { path: "a.txt" } })._tag).toBe("None")
    expect(call({ protocol: 1, id: "c1", authorization: "", method: "filesystem.read", params: {} })._tag).toBe("None")
    expect(call({ protocol: 1, id: "c1", authorization, method: "", params: {} })._tag).toBe("None")
    expect(call({ protocol: 2, id: "c1", authorization, method: "filesystem.read", params: {} })._tag).toBe("None")

    expect(call({ protocol: 1, id: "c1", authorization, method: "filesystem.read", params: { path: "a.txt" } })._tag).toBe(
      "Some",
    )
  })

  test("refuses a response that is neither a result nor a bounded failure", () => {
    expect(response({ protocol: 1, id: "c1", ok: true, result: { value: 1 } })._tag).toBe("Some")
    expect(response({ protocol: 1, id: "c1", ok: false, error: { code: "denied", message: "No." } })._tag).toBe("Some")

    expect(response({ protocol: 1, id: "c1", result: 1 })._tag).toBe("None")
    expect(response({ protocol: 1, id: "c1", ok: false })._tag).toBe("None")
    expect(response({ protocol: 1, id: "c1", ok: false, error: { code: "", message: "x" } })._tag).toBe("None")
    expect(
      response({ protocol: 1, id: "c1", ok: false, error: { code: "x".repeat(65), message: "x" } })._tag,
    ).toBe("None")
    expect(
      response({ protocol: 1, id: "c1", ok: false, error: { code: "denied", message: "x".repeat(2_049) } })._tag,
    ).toBe("None")
  })

  test("refuses a frame that is not JSON at all", () => {
    expect(Option.isNone(Protocol.request("{"))).toBe(true)
    expect(Option.isNone(Protocol.call("null"))).toBe(true)
    expect(Option.isNone(Protocol.response("[]"))).toBe(true)
  })

  test("bounds one frame so a mailbox entry cannot be read without limit", () => {
    expect(Protocol.frameLimit).toBe(4 * 1024 * 1024)
    expect(Protocol.version).toBe(1)
  })
})
