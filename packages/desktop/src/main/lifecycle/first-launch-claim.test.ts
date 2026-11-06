import { expect, test } from "bun:test"
import { createFirstLaunchClaim } from "./first-launch-claim"

test("the first caller claims first launch and a concurrent window is refused", () => {
  const claim = createFirstLaunchClaim()

  expect(claim.claim()).toBe(true)
  expect(claim.claim()).toBe(false)
})

test("releasing allows a retry after a failed completion", () => {
  const claim = createFirstLaunchClaim()

  expect(claim.claim()).toBe(true)
  claim.release()
  expect(claim.claim()).toBe(true)
})
