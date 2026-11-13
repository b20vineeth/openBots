import { expect, test } from "@playwright/test"
import { existsSync } from "node:fs"
import { createServer } from "node:net"
import path from "node:path"
import { createQuoteHarness, type QuoteHarness } from "../quote/harness"
import { createProviderFixture, type QuoteProvider } from "../support/quote-provider"

/**
 * Teardown after a controlled crash.
 *
 * The fixture owns an application, its backend and a throwaway profile. Its job is to end all three
 * even when the application never runs its own quit path, because a crash is exactly when a surviving
 * window and a surviving backend outlive the run and make the next launch look like an unrelated
 * timeout. Every PID signalled here is one the fixture launched; nothing is selected by name.
 */
const artifacts = path.join(import.meta.dirname, "artifacts")

let provider: QuoteProvider
let harness: QuoteHarness
let pid = 0
let port = 0

const alive = (value: number) => {
  try {
    process.kill(value, 0)
    return true
  } catch {
    return false
  }
}

/** Whether the port can be bound again, which is what "released" has to mean for the next launch. */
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
  pid = harness.application!.process().pid ?? 0
  port = harness.backend.port
})

test.afterAll(async () => {
  // A second close is safe, and it is the guard that keeps a failed scenario from leaking its process.
  await harness?.close()
  provider?.stop()
})

test("a crashed application still ends its process, backend and profile", async () => {
  const root = harness.backend.root
  expect(pid).toBeGreaterThan(0)
  expect(existsSync(root)).toBe(true)

  // Crash the main process: it exits without running `before-quit`, so no shutdown path of the
  // application can release the backend or the profile on its behalf. The signal goes to the PID this
  // fixture launched, which is the same ownership rule teardown follows.
  process.kill(pid, "SIGKILL")
  await expect.poll(() => alive(pid), { timeout: 30_000 }).toBe(false)

  // Teardown reports a failure rather than passing when the application it owns is still running.
  await harness.close()

  expect(existsSync(root)).toBe(false)
  expect(await bindable(port)).toBe(true)
})
