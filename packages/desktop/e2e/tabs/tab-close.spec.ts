import { expect, test } from "@playwright/test"
import path from "node:path"
import { createQuoteHarness } from "../quote/harness"
import { createProviderFixture } from "../support/quote-provider"

const provider = createProviderFixture()
let harness: ReturnType<typeof createQuoteHarness>
const project = "Tab Close Desktop"
const directory = path.join(import.meta.dirname, "artifacts", "project")

const shell = () => harness.page!
const slots = () => shell().locator("[data-titlebar-tab-slot]")
const activeSlot = () => shell().locator('[data-titlebar-tab-slot][data-active="true"]')
const keys = () => slots().evaluateAll((nodes) => nodes.map((node) => node.getAttribute("data-tab-key")))
const closeButton = (index: number) => slots().nth(index).locator('[data-slot="tab-close"] button')

test.describe.configure({ mode: "serial" })

test.beforeAll(async () => {
  await provider.start()
  harness = createQuoteHarness(provider, { artifacts: `${import.meta.dirname}/artifacts/close` })
  await harness.launch()
  await harness.createProjectAt(project, directory)
})

test.afterAll(async () => {
  await harness.close()
  provider.stop()
})

test("a closed tab is not restored when another session opens", async () => {
  const closed = await harness.openNewSession(project)
  await expect.poll(() => slots().count(), { timeout: 90_000 }).toBe(1)
  const closedKey = (await keys())[0]

  await slots().nth(0).hover()
  await closeButton(0).click()
  await expect.poll(() => slots().count(), { timeout: 30_000 }).toBe(0)
  // The conversation outlives its tab, so reopening it from history still works.
  expect(await harness.sessionIDs()).toContain(closed)
  // The close lands on a project screen; it must not reopen that conversation behind the user.
  await shell().waitForTimeout(5_000)
  await expect.poll(() => slots().count(), { timeout: 30_000 }).toBe(0)

  await harness.openNewSession(project)
  await harness.openNewSession(project)
  await harness.openNewSession(project)

  await expect.poll(() => slots().count(), { timeout: 60_000 }).toBe(3)
  expect(await keys()).not.toContain(closedKey)
  await harness.capture("three-open")
})

test("closing an inactive tab leaves the active tab alone, then closing the active tab selects the previous one", async () => {
  const activeKey = await activeSlot().getAttribute("data-tab-key")

  await slots().nth(0).hover()
  await closeButton(0).click()
  await expect.poll(() => slots().count(), { timeout: 30_000 }).toBe(2)
  expect(await activeSlot().getAttribute("data-tab-key")).toBe(activeKey)

  // The active tab is the last one, so closing it selects the tab before it.
  const neighborKey = (await keys())[0]
  await activeSlot().hover()
  await activeSlot().locator('[data-slot="tab-close"] button').click()

  await expect.poll(() => slots().count(), { timeout: 30_000 }).toBe(1)
  expect(await keys()).toEqual([neighborKey])
  expect(await activeSlot().getAttribute("data-tab-key")).toBe(neighborKey)
  await harness.capture("one-open")
})
