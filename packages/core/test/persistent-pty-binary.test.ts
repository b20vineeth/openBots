import { afterEach, describe, expect, test } from "bun:test"
import { resolveBinary } from "../src/persistent-pty/binary.node"

const original = {
  openbots: process.env.OPENBOTS_PTY_BIN,
  opencode: process.env.OPENCODE_PTY_BIN,
}

afterEach(() => {
  for (const [name, value] of [
    ["OPENBOTS_PTY_BIN", original.openbots],
    ["OPENCODE_PTY_BIN", original.opencode],
  ] as const) {
    if (value === undefined) delete process.env[name]
    else process.env[name] = value
  }
})

describe("persistent PTY binary", () => {
  test("prefers the openbots-pty override", async () => {
    process.env.OPENBOTS_PTY_BIN = "/tmp/openbots-pty"
    process.env.OPENCODE_PTY_BIN = "/tmp/opencode-pty"

    expect(await resolveBinary()).toBe("/tmp/openbots-pty")
  })

  test("keeps the upstream OPENCODE_PTY_BIN as a compatibility fallback", async () => {
    delete process.env.OPENBOTS_PTY_BIN
    process.env.OPENCODE_PTY_BIN = "/tmp/opencode-pty"

    expect(await resolveBinary()).toBe("/tmp/opencode-pty")
  })
})
