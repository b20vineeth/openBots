import { expect, test } from "@playwright/test"
import { existsSync } from "node:fs"
import { createServer } from "node:net"
import path from "node:path"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"
import { createProviderFixture, type QuoteProvider } from "../support/quote-provider"

/**
 * A normal quit.
 *
 * The application's own quit path — `before-quit` → `prepareToRestart` → `Shutdown.run` → `will-quit` — is the
 * signal that has to be observed here, so the assertion is on the process this fixture launched: its exit event,
 * its exit code and the time it took. Playwright's `ElectronApplication.close()` is deliberately not the signal:
 * it waits for the application's stdio to reach end-of-file, and that end-of-file is decided by whatever the
 * application left running after it, not by the application's shutdown work.
 */
const artifacts = path.join(import.meta.dirname, "artifacts")

/** A quit that has not ended the process in this long is a hang, not slow shutdown. */
const QUIT_BOUND_MS = 20_000

let provider: QuoteProvider
let harness: QuoteHarness
let port = 0

const bindable = (value: number) =>
  new Promise<boolean>((resolve) => {
    const probe = createServer()
    probe.once("error", () => resolve(false))
    probe.listen(value, "127.0.0.1", () => probe.close(() => resolve(true)))
  })

test.describe.configure({ mode: "serial", timeout: 300_000 })

test.beforeAll(async () => {
  provider = createProviderFixture()
  await provider.start()
  harness = createQuoteHarness(provider, { artifacts })
  await harness.launch()
  port = harness.backend.port
})

test.afterAll(async () => {
  // A second close is safe, and it is the guard that keeps a failed scenario from leaking its process.
  await harness?.close()
  provider?.stop()
})

test("a normal quit ends the application process by itself", async () => {
  const root = harness.backend.root
  const child = harness.application!.process()
  const pid = child.pid ?? 0
  expect(pid).toBeGreaterThan(0)
  expect(existsSync(root)).toBe(true)

  const started = Date.now()
  const exited = new Promise<{ code: number | null; signal: NodeJS.Signals | null }>((resolve) =>
    child.once("exit", (code, signal) => resolve({ code, signal })),
  )
  await harness.application!.evaluate(({ app }) => app.quit())

  const result = await Promise.race([
    exited,
    new Promise<undefined>((resolve) => setTimeout(() => resolve(undefined), QUIT_BOUND_MS)),
  ])
  const elapsed = Date.now() - started

  // A quit that leaves the process running is the defect this test exists for.
  expect(result, `the application did not exit within ${QUIT_BOUND_MS}ms of app.quit()`).toBeDefined()
  // Exiting by itself means no forced termination was needed to reach this point.
  expect(result!.signal).toBeNull()
  expect(result!.code).toBe(0)
  expect(elapsed).toBeLessThan(QUIT_BOUND_MS)

  // Teardown still owes the run a stopped backend and a removed profile.
  await harness.close()

  expect(existsSync(root)).toBe(false)
  expect(await bindable(port)).toBe(true)
})
