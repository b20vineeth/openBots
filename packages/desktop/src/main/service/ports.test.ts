import { describe, expect, test } from "bun:test"
import { freePort, isolatedPort, parsePort } from "./ports"

describe("isolated backend ports", () => {
  test("an explicit valid port is honoured", async () => {
    expect(parsePort("43123")).toBe(43123)
    expect(await isolatedPort({ openbots_DESKTOP_SERVER_PORT: "43123" })).toBe(43123)
  })

  test("an invalid or missing value falls back to a free port", async () => {
    expect(parsePort("0")).toBeUndefined()
    expect(parsePort("70000")).toBeUndefined()
    expect(parsePort("not-a-port")).toBeUndefined()
    const port = await isolatedPort({ openbots_DESKTOP_SERVER_PORT: "70000" })
    expect(port).toBeGreaterThan(0)
    expect(port).toBeLessThan(65_536)
  })

  test("two launches do not receive the same free port", async () => {
    const first = await freePort()
    const second = await freePort()
    expect(first).toBeGreaterThan(0)
    expect(second).toBeGreaterThan(0)
    expect(first).not.toBe(second)
  })
})
