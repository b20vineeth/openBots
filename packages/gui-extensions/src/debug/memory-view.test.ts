import { describe, expect, test } from "bun:test"
import { Memory } from "@openbots/schema/memory"
import { MemoryReport } from "@openbots/schema/memory-report"
import { formatAge, formatClock, formatDuration, formatMiB, summarize, type MemoryReading } from "./memory-view"

const AT = 1_760_000_000_000

const MIB = 1_048_576

describe("memory display formatting", () => {
  test("rounds bytes to MiB once, for display only", () => {
    expect([formatMiB(0), formatMiB(MIB), formatMiB(1.5 * MIB), formatMiB(210_239_488)]).toEqual([
      "0.0 MiB",
      "1.0 MiB",
      "1.5 MiB",
      "200.5 MiB",
    ])
  })

  test("prints local wall-clock time with minutes and seconds padded", () => {
    expect([
      formatClock(new Date(2026, 0, 2, 3, 4, 5).getTime()),
      formatClock(new Date(2026, 0, 2, 13, 30, 0).getTime()),
    ]).toEqual(["03:04:05", "13:30:00"])
  })

  test("scales a duration and a staleness age to readable units", () => {
    expect([formatDuration(16.6), formatAge(900), formatAge(1_500), formatAge(60_000), formatAge(120_000)]).toEqual([
      "17 ms",
      "900 ms",
      "1.5 s",
      "1 min",
      "2 min",
    ])
  })
})

describe("memory snapshot summary", () => {
  test("reports a single measured process exactly", () => {
    const reading = snapshot([
      process({ id: "electron-metrics:100:5000", category: "electron.main", bytes: 120 * MIB }),
    ])

    const summary = summarize(reading)

    expect(summary.totalBytes).toBe(120 * MIB)
    expect(summary.processCount).toBe(1)
    expect(summary.unmeasuredCount).toBe(0)
    expect(summary.completeness).toBe("complete")
    expect(summary.rows).toEqual([
      {
        id: "electron-metrics:100:5000",
        pid: 100,
        category: "electron.main",
        source: "electron-metrics",
        bytes: 120 * MIB,
        state: "measured",
        reason: null,
        ageMs: null,
      },
    ])
    expect(summary.families).toEqual([
      {
        key: "electron",
        bytes: 120 * MIB,
        count: 1,
        categories: [{ category: "electron.main", bytes: 120 * MIB, count: 1 }],
      },
    ])
  })

  test("adds independent Electron and Bun processes and keeps the groups equal to the total", () => {
    const reading = snapshot([
      process({ id: "electron.main", category: "electron.main", bytes: 120 * MIB }),
      process({ id: "electron.renderer", category: "electron.renderer", pid: 101, bytes: 80 * MIB }),
      process({ id: "server.bun", category: "server.bun", pid: 200, source: "server-tree", bytes: 40 * MIB }),
    ])

    const summary = summarize(reading)

    expect(summary.totalBytes).toBe(240 * MIB)
    expect(summary.processCount).toBe(3)
    expect(summary.families.map((family) => [family.key, family.bytes, family.count])).toEqual([
      ["electron", 200 * MIB, 2],
      ["server", 40 * MIB, 1],
    ])
    expect(sum(summary.families)).toBe(summary.totalBytes)
    expect(summary.rows.map((row) => row.bytes)).toEqual([120 * MIB, 80 * MIB, 40 * MIB])
  })

  test("counts a parent and its children once each and never adds the tree total", () => {
    const rows = [
      process({ id: "server.bun", category: "server.bun", pid: 200, source: "server-tree", bytes: 10 * MIB }),
      process({
        id: "server.pty",
        category: "server.pty",
        pid: 201,
        startTime: AT - 4_000,
        source: "server-tree",
        bytes: 6 * MIB,
      }),
    ]

    const reading = snapshot(rows, { tree: { source: "server-tree", measuredAt: AT, footprintBytes: 12 * MIB } })
    const summary = summarize(reading)

    // The tree is a cross-check, not a summand: the rows still add up to their own total.
    expect(summary.totalBytes).toBe(16 * MIB)
    expect(sum(summary.families)).toBe(16 * MIB)
  })

  test("counts one process listed twice once, and reports the duplicate", () => {
    const reading = snapshot([
      process({
        id: "server-tree:200:5000:a",
        category: "server.bun",
        pid: 200,
        source: "server-tree",
        bytes: 10 * MIB,
      }),
      process({
        id: "server-tree:200:5000:b",
        category: "server.bun",
        pid: 200,
        source: "server-tree",
        bytes: 10 * MIB,
      }),
    ])

    const summary = summarize(reading)

    expect(summary.totalBytes).toBe(10 * MIB)
    expect(summary.rows).toHaveLength(1)
    expect(reading.totals.duplicates).toHaveLength(1)
  })

  test("keeps a recycled pid as two processes", () => {
    const reading = snapshot([
      process({
        id: "server-tree:300:5000",
        category: "server.bun",
        pid: 300,
        startTime: 5_000,
        source: "server-tree",
        bytes: 10 * MIB,
      }),
      process({
        id: "server-tree:300:9000",
        category: "server.bun",
        pid: 300,
        startTime: 9_000,
        source: "server-tree",
        bytes: 4 * MIB,
      }),
    ])

    const summary = summarize(reading)

    expect(summary.processCount).toBe(2)
    expect(summary.totalBytes).toBe(14 * MIB)
    expect(summary.families[0]?.count).toBe(2)
  })

  test("lists a stale measurement with its age and keeps it out of the total", () => {
    const reading = snapshot([
      process({ id: "stale", category: "server.bun", measuredAt: AT - 2_000, bytes: 10 * MIB }),
    ])

    const summary = summarize(reading)

    expect(summary.totalBytes).toBe(0)
    expect(summary.completeness).toBe("unknown")
    expect(summary.unmeasuredCount).toBe(1)
    expect(summary.rows[0]).toMatchObject({ state: "stale", bytes: null, ageMs: 2_000 })
  })

  test("never turns a missing, unsupported or failed measurement into zero bytes", () => {
    const reading = snapshot([
      process({ id: "counted", category: "server.bun", bytes: 8 * MIB }),
      process({
        id: "denied",
        category: "electron.renderer",
        pid: 110,
        identity: false,
        status: "unavailable",
        detail: "access denied",
      }),
      process({
        id: "platform",
        category: "server.index",
        pid: 111,
        source: "unsupported",
        status: "unsupported",
        detail: "no process table",
      }),
      process({ id: "failed", category: "server.mcp", pid: 112, status: "error", detail: "walk failed" }),
    ])

    const summary = summarize(reading)

    expect(summary.totalBytes).toBe(8 * MIB)
    expect(summary.processCount).toBe(1)
    expect(summary.unmeasuredCount).toBe(3)
    expect(summary.completeness).toBe("partial")
    expect(summary.rows.map((row) => [row.id, row.state, row.bytes, row.reason])).toEqual([
      ["counted", "measured", 8 * MIB, null],
      ["denied", "unavailable", null, "access denied"],
      ["failed", "error", null, "walk failed"],
      ["platform", "unsupported", null, "no process table"],
    ])
  })

  test("summarizes an empty snapshot as unknown rather than as an empty machine", () => {
    const summary = summarize(snapshot([]))

    expect(summary.totalBytes).toBe(0)
    expect(summary.processCount).toBe(0)
    expect(summary.completeness).toBe("unknown")
    expect(summary.rows).toEqual([])
    expect(summary.families).toEqual([])
    expect(summary.notices).toEqual([])
  })

  test("reports unmeasured subsystems and snapshot warnings without inventing a number", () => {
    const reading = snapshot([process({ id: "counted", category: "server.bun", bytes: 8 * MIB })], {
      unmeasured: [{ subsystem: "server.processTree", reason: "the sidecar is not running" }],
      warnings: ["electron.metrics did not answer within 250 ms"],
    })

    const summary = summarize(reading)

    expect(summary.completeness).toBe("partial")
    expect(summary.totalBytes).toBe(8 * MIB)
    expect(summary.notices).toEqual([
      { kind: "unmeasured", subject: "server.processTree", detail: "the sidecar is not running" },
      { kind: "warning", subject: "", detail: "electron.metrics did not answer within 250 ms" },
    ])
  })

  test("agrees with the totals the Ipc delivered, so the page cannot use a different rule", () => {
    const reading = snapshot([
      process({ id: "electron.main", category: "electron.main", bytes: 120 * MIB }),
      process({ id: "electron.gpu", category: "electron.gpu", pid: 102, bytes: 30 * MIB }),
      process({ id: "server.bun", category: "server.bun", pid: 200, source: "server-tree", bytes: 40 * MIB }),
      process({
        id: "stale",
        category: "server.pty",
        pid: 201,
        source: "server-tree",
        measuredAt: AT - 5_000,
        bytes: 9 * MIB,
      }),
      process({
        id: "denied",
        category: "electron.renderer",
        pid: 103,
        identity: false,
        status: "unavailable",
        detail: "access denied",
      }),
    ])

    const summary = summarize(reading)

    expect(summary.totalBytes).toBe(reading.totals.totalAccountedBytes)
    expect(summary.processCount).toBe(reading.totals.measuredRowCount)
    expect(summary.completeness).toBe(reading.totals.completeness)
    expect(sum(summary.families)).toBe(reading.totals.totalAccountedBytes)

    const reconciled = Memory.reconcile({
      at: reading.at,
      rows: reading.rows,
      tree: null,
      unmeasured: reading.totals.unmeasured,
    })

    expect(
      summary.rows
        .filter((row) => row.state === "measured")
        .map((row) => row.id)
        .toSorted(),
    ).toEqual(reconciled.rows.map((row) => row.id).toSorted())
  })
})

function process(input: {
  id: string
  category: Memory.Row["category"]
  source?: Memory.Row["source"]
  pid?: number
  startTime?: number
  bytes?: number
  measuredAt?: number
  identity?: false
  status?: Memory.Row["status"]
  detail?: string
}): Memory.Row {
  const source = input.source ?? (input.category.startsWith("electron.") ? "electron-metrics" : "server-self")

  return {
    id: input.id,
    owner: source.startsWith("electron") ? "electron" : "server",
    category: input.category,
    basis: "measured",
    source,
    identity: input.identity === false ? null : { pid: input.pid ?? 100, startTime: input.startTime ?? 5_000 },
    measuredAt: input.measuredAt === undefined ? AT : input.measuredAt,
    footprintBytes: input.bytes ?? 0,
    privateBytes: null,
    status: input.status ?? "measured",
    detail: input.detail ?? null,
  }
}

/** A reading built by the real reporting contract, so totals are reconciled by production code and not by the test. */
function snapshot(
  rows: Memory.Row[],
  input: { tree?: Memory.Tree; unmeasured?: Memory.Unmeasured[]; warnings?: string[] } = {},
): MemoryReading {
  const report = MemoryReport.build({
    captureId: "wp-04-p2-02-fixture",
    at: AT,
    environment: { os: "win32", arch: "x64", runtime: {}, totalPhysicalBytes: null },
    git: { commit: null, branch: null, dirty: null },
    snapshot: { at: AT, rows, tree: input.tree ?? null, unmeasured: input.unmeasured ?? [] },
    warnings: input.warnings ?? [],
  })

  return {
    at: AT,
    rows: report.snapshot.rows,
    totals: report.totals,
    warnings: report.warnings,
    durationMs: 17,
  }
}

function sum(families: ReadonlyArray<{ readonly bytes: number }>) {
  return families.reduce((total, family) => total + family.bytes, 0)
}
