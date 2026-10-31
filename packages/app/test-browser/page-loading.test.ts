import { expect, test } from "bun:test"
import { createRoot, createSignal } from "solid-js"
import { createDelayedLoading, PAGE_LOADER_DELAY_MS } from "../src/shell/loading/page-loading"

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms))

test("a fast load never shows the indicator", async () => {
  await new Promise<void>((resolve) => {
    createRoot((dispose) => {
      const [loading, setLoading] = createSignal(true)
      const visible = createDelayedLoading(loading, 80)

      setTimeout(() => {
        setLoading(false)
        expect(visible()).toBe(false)
        dispose()
        resolve()
      }, 20)
    })
  })
})

test("an operation that outlasts the threshold shows it", async () => {
  await new Promise<void>((resolve) => {
    createRoot((dispose) => {
      const visible = createDelayedLoading(() => true, 10)

      expect(visible()).toBe(false)
      setTimeout(() => {
        expect(visible()).toBe(true)
        dispose()
        resolve()
      }, 80)
    })
  })
})

test("clears as soon as loading ends", async () => {
  await new Promise<void>((resolve) => {
    createRoot((dispose) => {
      const [loading, setLoading] = createSignal(true)
      const visible = createDelayedLoading(loading, 10)

      setTimeout(() => {
        expect(visible()).toBe(true)
        setLoading(false)
        expect(visible()).toBe(false)
        dispose()
        resolve()
      }, 60)
    })
  })
})

test("a new load starts its own threshold instead of reusing the old one", async () => {
  await new Promise<void>((resolve) => {
    createRoot((dispose) => {
      const [loading, setLoading] = createSignal(false)
      const visible = createDelayedLoading(loading, 10)

      setLoading(true)
      setTimeout(() => {
        expect(visible()).toBe(true)
        setLoading(false)
        setLoading(true)
        expect(visible()).toBe(false)
        dispose()
        resolve()
      }, 60)
    })
  })
})

test("unmounting drops a pending threshold", async () => {
  const [loading, setLoading] = createSignal(true)
  const visible = createRoot((dispose) => {
    const value = createDelayedLoading(loading, 20)
    dispose()

    return value
  })

  setLoading(false)
  await wait(60)
  expect(visible()).toBe(false)
})

test("the default threshold is 150 ms", () => {
  expect(PAGE_LOADER_DELAY_MS).toBe(150)
})
