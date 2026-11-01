import { expect, story } from "../../storybook/playwright/story"

const shot = (page: import("@playwright/test").Page, name: string) =>
  page.screenshot({ path: `component-tests/screenshots/${name}.png`, fullPage: true })

story("a pending critical action asks for one decision", async ({ mount, page }) => {
  const root = await mount("session-inline-permission--pending", { globals: { theme: "dark" } })

  await expect(root.getByRole("heading")).toContainText("Permission Required")
  await expect(root.getByRole("heading")).toContainText("Awaiting Your Response")
  await expect(root.getByText("DeepSeek is requesting to run a critical action in Project A.")).toBeVisible()
  await expect(root.getByText("Delete Folder")).toBeVisible()
  // The command line also contains the path, so the target matches exactly.
  await expect(root.getByText("./test-data", { exact: true })).toBeVisible()
  await expect(root.getByText("rm -rf ./test-data")).toBeVisible()
  await expect(root.getByRole("button", { name: "Allow Once" })).toBeEnabled()
  await expect(root.getByRole("button", { name: "Deny" })).toBeEnabled()
  await expect(root.getByRole("button", { name: "Cancel" })).toBeEnabled()

  await shot(page, "inline-permission-pending-dark")
})

story("the card keeps its light theme readable", async ({ mount, page }) => {
  const root = await mount("session-inline-permission--pending", { globals: { theme: "light" } })

  await expect(root.getByText("Delete Folder")).toBeVisible()
  await shot(page, "inline-permission-pending-light")
})

story("a narrow chat stacks the details without overflowing", async ({ mount, page }) => {
  const root = await mount("session-inline-permission--narrow", { globals: { theme: "dark" } })
  const card = root.locator('[data-component="inline-permission-card"]')

  await expect(card).toBeVisible()
  const overflows = await card.evaluate((element) => element.scrollWidth > element.clientWidth + 1)
  expect(overflows).toBe(false)
  // The warning follows the action details instead of squeezing beside them.
  const target = await root.getByText("Target:").boundingBox()
  const warning = await root.getByText("This will permanently delete the folder").boundingBox()
  expect(warning!.y).toBeGreaterThan(target!.y)

  await shot(page, "inline-permission-narrow-dark")
})

story("a long command wraps inside its own area", async ({ mount, page }) => {
  const root = await mount("session-inline-permission--long-command", { globals: { theme: "dark" } })
  const card = root.locator('[data-component="inline-permission-card"]')

  const overflows = await card.evaluate((element) => element.scrollWidth > element.clientWidth + 1)
  expect(overflows).toBe(false)
  await shot(page, "inline-permission-long-command-dark")
})

story("a settled decision drops the buttons and names its outcome", async ({ mount }) => {
  const denied = await mount("session-inline-permission--denied", { globals: { theme: "dark" } })

  await expect(denied.getByRole("heading")).toContainText("Denied")
  await expect(denied.getByRole("button")).toHaveCount(0)
})
