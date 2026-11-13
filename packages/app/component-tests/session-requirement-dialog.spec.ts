import { expect, story } from "../../storybook/playwright/story"

const panel = "[data-component=\"session-requirement-dock\"]"

story("holds submission until every required question is answered", async ({ mount }) => {
  const component = await mount("app-session-clarification--default")
  const dialog = component.page().locator(panel)
  const submit = dialog.getByRole("button", { name: "Submit answers", exact: true })

  await expect(dialog).toBeVisible()
  await expect(dialog.getByRole("heading", { name: "Clarify before work starts", exact: true })).toBeVisible()
  // Only the payment provider is open: the project already supplied the repository.
  await expect(dialog.getByText("1 required answer still needed", { exact: true })).toBeVisible()
  await expect(submit).toBeDisabled()
  await expect(dialog.getByRole("textbox", { name: /Which repository/ })).toHaveValue("D:/work/checkout-api")

  await dialog.getByRole("button", { name: "Stripe", exact: true }).click()
  await expect(submit).toBeEnabled()
  await submit.click()
  // The answer made the stored request executable, so the panel closes itself.
  await expect(dialog).toBeHidden()
})

story("criticises a required field only after the person leaves it", async ({ mount }) => {
  const component = await mount("app-session-clarification--suggested")
  const dialog = component.page().locator(panel)
  const field = dialog.getByRole("textbox", { name: /Which Git branch/ })
  const submit = dialog.getByRole("button", { name: "Submit answers", exact: true })

  // The project supplied the branch, so the field starts filled in and the panel is submittable.
  await expect(field).toHaveValue("release/2.4")
  await expect(dialog.getByText(/Filled in from this project/)).toBeVisible()
  await expect(submit).toBeEnabled()

  await field.fill("")
  await expect(dialog.getByRole("alert")).toHaveCount(0)
  await field.blur()

  await expect(dialog.getByRole("alert")).toHaveText("Answer this question before you submit.")
  await expect(field).toHaveAttribute("aria-invalid", "true")
  await expect(submit).toBeDisabled()
})

story("keeps optional questions out of the way", async ({ mount }) => {
  const component = await mount("app-session-clarification--default")
  const dialog = component.page().locator(panel)
  const row = dialog.locator('[data-question="q_notes"]')

  await expect(row.getByText("(optional)", { exact: false })).toBeVisible()
  await row.getByRole("button", { name: "Skip", exact: true }).click()
  await expect(row.getByText("Skipped", { exact: true })).toBeVisible()
})

story("records a cancellation and leaves the notice on screen", async ({ mount }) => {
  const component = await mount("app-session-clarification--default")
  const dialog = component.page().locator(panel)

  await dialog.getByRole("button", { name: "Cancel request", exact: true }).click()

  await expect(dialog.getByText("This request was cancelled, so none of its work will run.", { exact: true })).toBeVisible()
  await expect(dialog.getByRole("button", { name: "Submit answers", exact: true })).toBeDisabled()

  // Escape now puts the panel away instead of asking the server to cancel twice.
  await component.page().keyboard.press("Escape")
  await expect(dialog).toBeHidden()
})

story("scrolls a long form inside the dialog instead of the page", async ({ mount }) => {
  const component = await mount("app-session-clarification--long-form")
  const dialog = component.page().locator(panel)
  const body = dialog.locator('[data-slot="global-dialog-body"]')

  await expect(dialog).toBeVisible()
  const panelBox = await dialog.boundingBox()
  const viewport = component.page().viewportSize()
  expect(panelBox?.height ?? 0).toBeLessThanOrEqual((viewport?.height ?? 0) - 30)
  expect(await body.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(true)
})
