import { expect, test } from "bun:test"
import { App } from "@openbots/core/app"

test("formats app metadata as a user agent", () => {
  expect(App.useragent(App.make({ name: "sdk", version: "1.2.3", channel: "beta" }))).toBe("openbots/beta/1.2.3/sdk")
})

test("an unconfigured app still identifies as OpenBots", () => {
  // The defaults are what the SDK and tests send, so they must never name another product.
  expect(App.make()).toMatchObject({ name: "openbots" })
  expect(App.useragent(App.make())).toBe("openbots/unknown/unknown/openbots")
  expect(App.useragent(App.make()).startsWith("openbots/")).toBe(true)
  expect(App.useragent(App.make())).not.toContain("opencode")
})
