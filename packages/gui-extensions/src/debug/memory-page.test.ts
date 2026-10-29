import { describe, expect, test } from "bun:test"
import { createComponent } from "solid-js"
import { render } from "solid-js/web"
import { MemoryUsageView, type MemoryViewState } from "./memory-page"
import { MIB, memoryCopy, reading, row, settle, twoProcesses } from "./memory.testkit"

// Rendering only: the behaviour behind these states is the reader's, tested in `memory-reader.test.ts`. The page is
// rendered from a fixed state so no request, timer or reader participates in these assertions.

describe("memory page rendering", () => {
  test("shows the measured total, the process count and one row per process", async () => {
    const page = mount({ status: "ready", reading: twoProcesses() })

    await settle()

    expect(page.text()).toContain("200.0 MiB")
    expect(page.text()).toContain("Complete")
    expect(page.text()).toContain("Electron main")
    expect(page.text()).toContain("Bun server")
    expect(page.text()).toContain("pid 100")
    expect(page.text()).toContain("electron-metrics")
    expect(page.text()).toContain("Electron")
    expect(page.text()).toContain("Bun and child processes")

    page.dispose()
  })

  test("shows the loading state and disables Refresh while a measurement runs", async () => {
    const page = mount({ status: "loading" })

    await settle()

    expect(page.text()).toContain("Measuring…")
    expect(page.refresh()?.disabled).toBe(true)
    expect(page.text()).not.toContain("No processes measured")

    page.dispose()
  })

  test("marks a partial snapshot and lists every reason", async () => {
    const page = mount({
      status: "ready",
      reading: reading(
        [
          row({ id: "server.bun", category: "server.bun", pid: 200, bytes: 8 * MIB }),
          row({
            id: "denied",
            category: "electron.renderer",
            pid: 201,
            identity: false,
            status: "unavailable",
            detail: "access denied",
          }),
        ],
        { unmeasured: [{ subsystem: "server.processTree", reason: "the sidecar is not running" }] },
      ),
    })

    await settle()

    expect(page.text()).toContain("Partial")
    expect(page.text()).toContain("1") // the not-counted total
    expect(page.text()).toContain("Unavailable")
    expect(page.text()).toContain("access denied")
    expect(page.text()).toContain("Unmeasured server.processTree")
    expect(page.text()).toContain("8.0 MiB")

    page.dispose()
  })

  test("shows an empty snapshot as nothing measured, never as an empty machine", async () => {
    const page = mount({ status: "ready", reading: reading([]) })

    await settle()

    expect(page.text()).toContain("No processes measured")
    expect(page.text()).toContain("Unknown")
    expect(page.text()).not.toContain("Complete")

    page.dispose()
  })

  test("reports a failed measurement beside the last good reading", async () => {
    const page = mount({ status: "failed", reading: twoProcesses(), error: "the sidecar is gone" })

    await settle()

    expect(page.text()).toContain("Could not measure memory: the sidecar is gone")
    expect(page.text()).toContain("200.0 MiB")

    page.dispose()
  })

  test("reports an unavailable provider and offers nothing to press", async () => {
    const page = mount({ status: "unavailable" })

    await settle()

    expect(page.text()).toContain("Memory measurements are unavailable")
    expect(page.refresh()).toBeNull()

    page.dispose()
  })

  test("colors through theme classes only, so light and dark both apply", async () => {
    const page = mount({ status: "ready", reading: twoProcesses() })

    await settle()

    expect(page.container.innerHTML).not.toMatch(/#[0-9a-f]{3,8}/i)
    // The one inline style allowed is the Spinner's own squares; the page and its table set none.
    expect(page.container.querySelectorAll('[data-component="settings-list"] [style]')).toHaveLength(0)

    page.dispose()
  })
})

function mount(state: MemoryViewState) {
  const container = document.createElement("div")

  // The View is the production component; only its inputs are fixed here.
  const dispose = render(
    () => createComponent(MemoryUsageView, { state, copy: memoryCopy, onRefresh: () => {} }),
    container,
  )

  return {
    container,
    text: () => container.textContent ?? "",
    refresh: () => container.querySelector("button"),
    dispose,
  }
}
