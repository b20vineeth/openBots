import { expect, test } from "bun:test"
import { browserPartition } from "./auth"

const profile = "00000000-0000-4000-8000-000000000001"

test("temporary and persistent authentication profiles use isolated Electron partitions", () => {
  expect(browserPartition({ persistent: false, profile })).toBe(`opencode-browser-${profile}`)
  expect(browserPartition({ persistent: true, profile })).toBe(`persist:opencode-browser-${profile}`)
  expect(browserPartition({ persistent: false, profile: "00000000-0000-4000-8000-000000000002" })).not.toBe(
    browserPartition({ persistent: false, profile }),
  )
})
