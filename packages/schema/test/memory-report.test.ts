import { expect, test } from "bun:test"
import { Memory } from "../src/memory.js"
import { MemoryManifest } from "../src/memory-manifest.js"
import { MemoryReport } from "../src/memory-report.js"

// WP-04 P1.03: synthetic artifacts only. No capture is written, no process is read, no clock is consulted.

const at = 1_700_000_000_000
const MiB = (value: number) => value * 1024 * 1024

const environment: MemoryReport.Environment = {
  os: "win32",
  arch: "x64",
  release: "10.0.26100",
  runtime: { bun: "1.4.4", electron: "44.9.1" },
  /** 16 GiB, as the host reports it. */
  totalPhysicalBytes: 16 * 1024 * MiB(1),
}

const git: MemoryReport.Git = { commit: "2e70336", branch: "main", dirty: true }

const row = (input: Partial<Memory.Row> & { id: string; pid: number }): Memory.Row => {
  const { pid, ...rest } = input
  return {
    owner: "server",
    category: "server.bun",
    basis: "measured",
    source: "server-self",
    identity: { pid, startTime: at - 60_000 },
    measuredAt: at,
    footprintBytes: MiB(50),
    privateBytes: null,
    status: "measured",
    detail: null,
    ...rest,
  }
}

const snapshot = (
  rows: ReadonlyArray<Memory.Row>,
  extra: Partial<Memory.Snapshot> = {},
): Memory.Snapshot => ({ at, rows: [...rows], tree: null, unmeasured: [], ...extra })

const build = (rows: ReadonlyArray<Memory.Row>, input: Partial<MemoryReport.BuildInput> = {}) =>
  MemoryReport.build({
    captureId: "cap-0001",
    at,
    environment,
    git,
    snapshot: snapshot(rows),
    ...input,
  })

test("a well-formed report serializes and parses back to itself", () => {
  const report = build([row({ id: "server-self:100", pid: 100 }), row({ id: "server-tree:101", pid: 101 })])

  expect(report.version).toBe(2)
  expect(report.accountingVersion).toBe(2)
  expect(report.totals.totalAccountedBytes).toBe(MiB(100))
  expect(report.totals.completeness).toBe("complete")

  const text = MemoryReport.serialize(report)
  const parsed = MemoryReport.parse(text)

  expect(parsed).toEqual(report)
  expect(MemoryReport.serialize(parsed)).toBe(text)
  expect(JSON.parse(text).version).toBe(2)
})

test("only version 2 reports decode", () => {
  const report = build([row({ id: "server-self:100", pid: 100 })])

  for (const version of [1, 3]) {
    expect(() => MemoryReport.parse({ ...report, version })).toThrow()
    expect(() => MemoryReport.parse({ ...report, accountingVersion: version })).toThrow()
  }
  expect(MemoryReport.parse({ ...report, version: 2 }).version).toBe(2)
})

test("missing optional metrics stay absent instead of becoming zero", () => {
  const report = MemoryReport.build({
    captureId: "cap-0002",
    at,
    environment: {
      os: "linux",
      arch: "x64",
      runtime: {},
      totalPhysicalBytes: null,
    },
    git: { commit: null, branch: null, dirty: null },
    snapshot: snapshot([row({ id: "server-self:100", pid: 100, privateBytes: null })]),
  })

  expect(report.environment.release).toBeUndefined()
  expect(report.environment.totalPhysicalBytes).toBeNull()
  expect(report.totals.treeFootprintBytes).toBeNull()
  expect(report.totals.overlapBytes).toBeNull()
  expect(report.snapshot.rows[0]!.privateBytes).toBeNull()

  const encoded = JSON.parse(MemoryReport.serialize(report))
  expect("release" in encoded.environment).toBe(false)
  expect("bun" in encoded.environment.runtime).toBe(false)
  expect(encoded.environment.totalPhysicalBytes).toBeNull()
  expect(MemoryReport.parse(encoded)).toEqual(report)
})

test("a partial capture is distinguishable from a complete one", () => {
  const report = build(
    [
      row({ id: "server-self:100", pid: 100 }),
      row({ id: "server-tree:101", pid: 101, footprintBytes: null, status: "unavailable", detail: "access denied", privateBytes: null }),
    ],
    { captureId: "cap-0003" },
  )

  expect(report.totals.completeness).toBe("partial")
  expect(report.totals.unavailable).toEqual([{ id: "server-tree:101", category: "server.bun", reason: "access denied" }])

  const manifest = MemoryManifest.from({
    captureId: "cap-0003",
    startedAt: at - 1_000,
    endedAt: at,
    stopped: "duration",
    config: { staleAfterMs: 500, cadenceMs: null, durationMs: null, providers: ["server-self", "server-tree"] },
    providers: [
      { name: "server-self", status: "collected", rowCount: 1, detail: null },
      { name: "server-tree", status: "collected", rowCount: 1, detail: null },
    ],
    artifacts: [{ name: "memory.json", path: "memory.json", bytes: 2_048 }],
    report,
  })

  expect(manifest.status).toBe("partial")
  expect(MemoryManifest.parse(MemoryManifest.serialize(manifest), report)).toEqual(manifest)
})

test("unsupported providers make a capture partial and never a zero total", () => {
  const report = build([row({ id: "server-self:100", pid: 100 })], {
    captureId: "cap-0004",
    snapshot: snapshot([row({ id: "server-self:100", pid: 100 })], {
      unmeasured: [{ subsystem: "electron.processTree", reason: "process table is not implemented on linux" }],
    }),
  })

  const manifest = MemoryManifest.from({
    captureId: "cap-0004",
    startedAt: at,
    endedAt: at,
    stopped: "duration",
    config: { staleAfterMs: 500, cadenceMs: 1000, durationMs: 5_000, providers: ["server-self", "electron.processTree"] },
    providers: [
      { name: "server-self", status: "collected", rowCount: 1, detail: null },
      { name: "electron.processTree", status: "unsupported", rowCount: 0, detail: "process table is not implemented on linux" },
    ],
    artifacts: [{ name: "memory.json", path: "memory.json" }],
    report,
  })

  expect(report.totals.completeness).toBe("partial")
  expect(report.totals.totalAccountedBytes).toBe(MiB(50))
  expect(manifest.status).toBe("partial")
  expect(manifest.report!.unmeasured).toEqual([
    { subsystem: "electron.processTree", reason: "process table is not implemented on linux" },
  ])
  expect(manifest.providers[1]!.rowCount).toBe(0)
  expect(manifest.providers[1]!.detail).toBe("process table is not implemented on linux")
})

test("stale measurements leave the total and are recorded with their age", () => {
  const report = build(
    [
      row({ id: "server-self:100", pid: 100 }),
      row({ id: "server-tree:101", pid: 101, measuredAt: at - 2_000 }),
    ],
    { staleAfterMs: 500 },
  )

  expect(report.policy.staleAfterMs).toBe(500)
  expect(report.totals.totalAccountedBytes).toBe(MiB(50))
  expect(report.totals.stale).toEqual([
    { id: "server-tree:101", category: "server.bun", ageMs: 2_000, footprintBytes: MiB(50) },
  ])
  expect(report.totals.completeness).toBe("partial")
  // The window is recorded, so the same artifact re-derives the same stale set.
  expect(MemoryReport.parse(MemoryReport.serialize(report)).totals.stale).toEqual(report.totals.stale)
})

test("overlapping process rows are reported, never added to the total", () => {
  const report = build([row({ id: "server-self:100", pid: 100 }), row({ id: "server-tree:101", pid: 101 })], {
    snapshot: snapshot([row({ id: "server-self:100", pid: 100 }), row({ id: "server-tree:101", pid: 101 })], {
      tree: { source: "server-tree", measuredAt: at, footprintBytes: MiB(160) },
    }),
  })

  expect(report.totals.totalAccountedBytes).toBe(MiB(100))
  expect(report.totals.treeFootprintBytes).toBe(MiB(160))
  expect(report.totals.overlapBytes).toBe(MiB(-60))
  expect(report.totals.treeConsistent).toBe(false)

  const parsed = MemoryReport.parse(MemoryReport.serialize(report))
  expect(parsed.totals.overlapBytes).toBe(MiB(-60))
  expect(parsed.totals.treeConsistent).toBe(false)
})

test("stored totals must agree with the rows that produced them", () => {
  const report = build([row({ id: "server-self:100", pid: 100 })])

  expect(MemoryReport.verify(report)).toEqual([])

  const inflated = { ...report, totals: { ...report.totals, totalAccountedBytes: MiB(51) } }
  expect(MemoryReport.verify(inflated)).toEqual([
    "totals.totalAccountedBytes disagrees with its rows: stored 53477376, recomputed 52428800",
  ])
  expect(() => MemoryReport.parse(inflated)).toThrow("inconsistent memory report")
  expect(() => MemoryReport.serialize(inflated)).not.toThrow()

  const droppedStale = {
    ...build([row({ id: "server-tree:101", pid: 101, measuredAt: at - 2_000 })]),
    totals: { ...report.totals },
  }
  expect(MemoryReport.verify(droppedStale).length).toBeGreaterThan(0)
})

test("negative and non-integer byte values are rejected", () => {
  const report = build([row({ id: "server-self:100", pid: 100 })])

  const negative = { ...report, snapshot: { ...report.snapshot, rows: [{ ...report.snapshot.rows[0], footprintBytes: -1 }] } }
  expect(() => MemoryReport.parse(negative)).toThrow()

  const fractional = { ...report, totals: { ...report.totals, totalAccountedBytes: 1.5 } }
  expect(() => MemoryReport.parse(fractional)).toThrow()

  const negativeAt = { ...report, at: -1 }
  expect(() => MemoryReport.parse(negativeAt)).toThrow()
})

test("serialization is deterministic regardless of row order", () => {
  const rows = [row({ id: "server-self:100", pid: 100 }), row({ id: "server-tree:101", pid: 101 }), row({ id: "server-tree:102", pid: 102 })]

  const forward = MemoryReport.serialize(build(rows))
  const reversed = MemoryReport.serialize(build([...rows].reverse()))

  expect(reversed).toBe(forward)
  expect(MemoryReport.serialize(build(rows))).toBe(forward)
  expect(JSON.parse(forward).snapshot.rows.map((entry: Memory.Row) => entry.id)).toEqual([
    "server-self:100",
    "server-tree:101",
    "server-tree:102",
  ])
})

test("malformed artifacts are rejected rather than repaired", () => {
  const report = build([row({ id: "server-self:100", pid: 100 })])

  expect(() => MemoryReport.parse("{")).toThrow()
  expect(() => MemoryReport.parse({})).toThrow()
  expect(() => MemoryReport.parse(null)).toThrow()
  expect(() => MemoryReport.parse("[]")).toThrow()
  expect(() => MemoryReport.parse({ ...report, captureId: "" })).toThrow()
  expect(() => MemoryReport.parse({ ...report, totals: { ...report.totals, completeness: "mostly" } })).toThrow()
  expect(() => MemoryReport.parse({ ...report, totals: { ...report.totals, stale: [{ id: "x" }] } })).toThrow()
})

test("manifest and report agree, and a mismatched pair is refused", () => {
  const report = build([row({ id: "server-self:100", pid: 100 })], { captureId: "cap-0005" })
  const manifest = MemoryManifest.from({
    captureId: "cap-0005",
    startedAt: at - 500,
    endedAt: at,
    stopped: "duration",
    config: { staleAfterMs: 500, cadenceMs: null, durationMs: null, providers: ["server-self"] },
    providers: [{ name: "server-self", status: "collected", rowCount: 1, detail: null }],
    artifacts: [{ name: "memory.json", path: "memory.json", bytes: 1_024, sha256: "a".repeat(64) }],
    report,
  })

  expect(manifest.status).toBe("complete")
  expect(MemoryManifest.verify(manifest, report)).toEqual([])
  expect(MemoryManifest.serialize(manifest)).toContain('"accountingVersion": 2')

  expect(MemoryManifest.verify(manifest, { ...report, captureId: "cap-9999" })).toContain(
    "captureId cap-0005 does not match report cap-9999",
  )
  expect(
    MemoryManifest.verify(manifest, { ...report, totals: { ...report.totals, totalAccountedBytes: MiB(51) } }).some((problem) =>
      problem.startsWith("report summary disagrees with the report"),
    ),
  ).toBe(true)
  expect(() => MemoryManifest.parse({ ...manifest, captureId: "cap-9999" })).not.toThrow()
  expect(() => MemoryManifest.parse(manifest, { ...report, captureId: "cap-9999" })).toThrow()
})

test("a manifest cannot call a broken capture complete", () => {
  const report = build([row({ id: "server-self:100", pid: 100 })], { captureId: "cap-0006" })

  const failedProvider = {
    captureId: "cap-0006",
    startedAt: at - 500,
    endedAt: at,
    stopped: "duration" as const,
    config: { staleAfterMs: 500, cadenceMs: null, durationMs: null, providers: ["server-self", "electron-metrics"] },
    providers: [
      { name: "server-self", status: "collected" as const, rowCount: 1, detail: null },
      { name: "electron-metrics", status: "failed" as const, rowCount: 0, detail: "getAppMetrics threw" },
    ],
    artifacts: [{ name: "memory.json", path: "memory.json" }],
    report,
  }

  const manifest = MemoryManifest.from(failedProvider)
  expect(manifest.status).toBe("partial")
  expect(() => MemoryManifest.parse({ ...manifest, status: "complete" })).toThrow(/status complete does not follow/)

  // No report at all is a failed capture, not a zero-byte one.
  const noReport = MemoryManifest.from({ ...failedProvider, report: null, artifacts: [] })
  expect(noReport.status).toBe("failed")
  expect(noReport.report).toBeNull()
  expect(() => MemoryManifest.parse({ ...noReport, report: manifest.report })).toThrow()

  // A capture that never finished cannot be complete even if its rows were fine.
  const unfinished = MemoryManifest.from({ ...failedProvider, endedAt: null })
  expect(unfinished.status).toBe("failed")
})

test("a window that was cut short is partial even when every row was clean", () => {
  const report = build([row({ id: "server-self:100", pid: 100 })], { captureId: "cap-0008" })
  const clean = {
    captureId: "cap-0008",
    startedAt: at - 500,
    endedAt: at,
    config: { staleAfterMs: 500, cadenceMs: 25, durationMs: 2_000, providers: ["server-self"] },
    providers: [{ name: "server-self", status: "collected" as const, rowCount: 1, detail: null }],
    artifacts: [{ name: "memory.json", path: "memory.json" }],
    report,
  }

  expect(MemoryManifest.from({ ...clean, stopped: "duration" }).status).toBe("complete")
  for (const stopped of ["timeout", "cancelled", "sample-cap"] as const) {
    const cut = MemoryManifest.from({ ...clean, stopped })
    expect(cut.status).toBe("partial")
    expect(() => MemoryManifest.parse({ ...cut, status: "complete" })).toThrow(/status complete does not follow/)
  }
})

test("a dropped row is a contradiction, not a smaller total", () => {
  const report = build([row({ id: "server-self:100", pid: 100 }), row({ id: "server-tree:101", pid: 101 })])

  const withFewerRows = { ...report, snapshot: { ...report.snapshot, rows: [report.snapshot.rows[0]!] } }

  const problems = MemoryReport.verify(withFewerRows)
  expect(problems.some((problem) => problem.includes("totals.totalAccountedBytes"))).toBe(true)
  expect(problems.some((problem) => problem.includes("totals.measuredRowCount"))).toBe(true)
  expect(() => MemoryReport.parse(withFewerRows)).toThrow()
})

test("an empty capture is unknown, and its manifest is partial", () => {
  const report = build([], { captureId: "cap-0007" })

  expect(report.totals.completeness).toBe("unknown")
  expect(report.totals.totalAccountedBytes).toBe(0)
  expect(report.totals.measuredRowCount).toBe(0)
  expect(MemoryReport.verify(report)).toEqual([])

  const manifest = MemoryManifest.from({
    captureId: "cap-0007",
    startedAt: at,
    endedAt: at,
    stopped: "duration",
    config: { staleAfterMs: 500, cadenceMs: null, durationMs: null, providers: ["server-self"] },
    providers: [{ name: "server-self", status: "collected", rowCount: 0, detail: "no rows returned" }],
    artifacts: [{ name: "memory.json", path: "memory.json" }],
    report,
  })

  // Collected, but not complete: an empty capture must not read as a complete one.
  expect(manifest.status).toBe("partial")
  expect(manifest.report!.completeness).toBe("unknown")
})
