import { expect, test } from "bun:test"
import { claimPresenter, movePresenter, presenterCount, presenterToken, releasePresenter } from "./browser-presenters"

test("the newest card for a session presents the page", () => {
  const older = claimPresenter("ses_order")
  const newer = claimPresenter("ses_order")

  expect(presenterToken("ses_order")).toBe(newer)
  expect(presenterCount("ses_order")).toBe(2)

  releasePresenter(newer)
  expect(presenterToken("ses_order")).toBe(older)

  releasePresenter(older)
  expect(presenterToken("ses_order")).toBeUndefined()
  expect(presenterCount("ses_order")).toBe(0)
})

test("sessions present independently", () => {
  const first = claimPresenter("ses_first")
  const second = claimPresenter("ses_second")

  expect(presenterToken("ses_first")).toBe(first)
  expect(presenterToken("ses_second")).toBe(second)

  releasePresenter(first)
  expect(presenterToken("ses_second")).toBe(second)

  releasePresenter(second)
})

test("a card follows the session it presents for", () => {
  const token = claimPresenter("ses_before")

  movePresenter(token, "ses_after")

  expect(presenterToken("ses_before")).toBeUndefined()
  expect(presenterToken("ses_after")).toBe(token)

  releasePresenter(token)
})

test("a released claim cannot present again", () => {
  const token = claimPresenter("ses_released")

  releasePresenter(token)
  movePresenter(token, "ses_stolen")

  expect(presenterToken("ses_released")).toBeUndefined()
  expect(presenterToken("ses_stolen")).toBeUndefined()
  expect(presenterCount("ses_released")).toBe(0)
})
