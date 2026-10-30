import { describe, expect, test } from "bun:test"
import { $ } from "bun"
import { ResourceMonitor, treeTotals, type ProcessRow } from "../src/runner/monitor.ts"

const row = (pid: number, ppid: number, rss: number, cpu = 0): ProcessRow => ({ pid, ppid, rss, cpu_ms: cpu })

describe("treeTotals", () => {
  test("sums the root, children and grandchildren and ignores the rest", () => {
    const table = [
      row(10, 1, 100, 5),
      row(11, 10, 200, 7),
      row(12, 11, 300, 11),
      row(13, 10, 400, 13),
      row(99, 1, 1_000_000, 1_000),
    ]
    expect(treeTotals(table, 10)).toEqual({ rss_bytes: 1000, cpu_ms: 36, processes: 4 })
  })

  test("counts a process once when recycled parent links form a cycle", () => {
    const table = [row(20, 21, 100, 1), row(21, 20, 100, 1), row(22, 20, 50, 1)]
    expect(treeTotals(table, 20)).toEqual({ rss_bytes: 250, cpu_ms: 3, processes: 3 })
  })

  test("reports zeros for a root that is no longer running", () => {
    expect(treeTotals([row(1, 0, 100)], 4242)).toEqual({ rss_bytes: 0, cpu_ms: 0, processes: 0 })
    expect(treeTotals([], 1)).toEqual({ rss_bytes: 0, cpu_ms: 0, processes: 0 })
  })
})

describe("ResourceMonitor", () => {
  test("measures the runner in-process and says so", async () => {
    const monitor = new ResourceMonitor({ rootPid: null, intervalMs: 50 })
    monitor.start()
    await Bun.sleep(200)
    const summary = await monitor.stop()
    expect(summary.method).toBe("in-process")
    expect(summary.samples.length).toBeGreaterThan(1)
    expect(summary.peak_tree_rss_bytes ?? 0).toBeGreaterThan(0)
    expect(summary.cpu_ms).toBeNull()
    expect(summary.notes.join(" ")).toContain("In-process agent")
  })
})

/** Powershell children of this test process, excluding the query itself. */
async function powershellChildren() {
  const script = `Get-CimInstance Win32_Process -Filter "ParentProcessId=${process.pid}" | Where-Object { $_.Name -eq 'powershell.exe' -and $_.ProcessId -ne $PID } | Select-Object -ExpandProperty ProcessId`
  const result = await $`powershell -NoProfile -NonInteractive -Command ${script}`.nothrow().quiet()
  return result.stdout
    .toString()
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => /^\d+$/.test(line))
    .map(Number)
}

describe.skipIf(process.platform !== "win32")("Windows process tree", () => {
  test("samples a live tree at the requested cadence and includes its children", async () => {
    // A real two-level tree: bun waiting on a powershell child.
    const child = Bun.spawn(
      [
        process.execPath,
        "-e",
        "Bun.spawn(['powershell', '-NoProfile', '-NonInteractive', '-Command', 'Start-Sleep -Seconds 15'], { stdio: ['ignore', 'ignore', 'ignore'] }); await Bun.sleep(12_000)",
      ],
      { stdout: "ignore", stderr: "ignore" },
    )
    const monitor = new ResourceMonitor({ rootPid: () => child.pid, intervalMs: 250 })
    monitor.start()
    await Bun.sleep(2500)
    const summary = await monitor.stop()
    child.kill()

    expect(summary.method).toBe("process-tree")
    expect(summary.interval_ms).toBe(250)
    expect(summary.samples.length).toBeGreaterThan(2)
    // The bun child plus the powershell it is waiting on.
    expect(summary.samples.at(-1)?.processes).toBeGreaterThanOrEqual(2)
    expect(summary.peak_tree_rss_bytes ?? 0).toBeGreaterThan(0)
    expect(summary.cpu_ms ?? 0).toBeGreaterThan(0)
    expect(summary.notes.join(" ")).not.toContain("sampling stopped")

    // One sample per interval, never two enumerations at once.
    const gaps = summary.samples.slice(1).map((sample, index) => sample.at_ms - summary.samples[index]!.at_ms)
    expect(gaps.every((gap) => gap > 150)).toBe(true)
  }, 40_000)

  test("leaves no helper process behind", async () => {
    const monitor = new ResourceMonitor({ rootPid: () => process.pid, intervalMs: 200 })
    monitor.start()
    await Bun.sleep(500)
    await monitor.stop()
    expect(await powershellChildren()).toEqual([])
  }, 40_000)

  test("reports a tree that has already exited as no memory, not as zero memory", async () => {
    const monitor = new ResourceMonitor({ rootPid: () => 4_000_000, intervalMs: 100 })
    monitor.start()
    await Bun.sleep(500)
    const summary = await monitor.stop()
    expect(summary.method).toBe("process-tree")
    expect(summary.peak_tree_rss_bytes).toBeNull()
    expect(summary.samples.every((sample) => sample.processes === 0)).toBe(true)
  }, 40_000)

  test("a helper that dies is reported once and keeps the run alive", async () => {
    const monitor = new ResourceMonitor({ rootPid: () => process.pid, intervalMs: 200 })
    monitor.start()
    await Bun.sleep(1200)
    for (const pid of await powershellChildren()) {
      await $`taskkill /PID ${pid} /F`.nothrow().quiet()
    }
    await Bun.sleep(600)
    const summary = await monitor.stop()
    expect(summary.method).toBe("process-tree")
    expect(summary.peak_tree_rss_bytes ?? 0).toBeGreaterThan(0)
    expect(summary.notes.filter((note) => note.includes("sampling stopped"))).toHaveLength(1)
  }, 40_000)
})
