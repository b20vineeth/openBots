import { expect, test } from "bun:test"
import fc from "fast-check"
import { Memory } from "@openbots/schema/memory"
import { MemoryProvider } from "@openbots/schema/memory-provider"

// WP-04 P1.05 acceptance tests: the accounting identity, verified against totals computed independently
// inside each test. Runs are seeded, so a failure is reproducible rather than a one-off.

const at = 1_700_000_000_000
const rootPid = 100
const rootStart = at - 120_000
const MiB = 1024 * 1024

const table = (entries: ReadonlyArray<MemoryProvider.ProcessEntry>): MemoryProvider.ProcessTable => ({
  source: "server-tree",
  supported: true,
  read: () => entries,
})

// A child spec keeps its parent's index so the generator can build a forest without cycles.
type Spec = { parent: number | null; bytes: number | null; noStartTime: boolean }

const spec = fc.array(
  fc.record({
    parent: fc.option(fc.nat({ max: 11 }), { nil: null }),
    bytes: fc.option(fc.nat({ max: 64 * MiB }), { nil: null }),
    noStartTime: fc.boolean(),
  }),
  { maxLength: 12 },
)

/** Materializes a spec into a table. Parents always point at an earlier entry, so the tree is acyclic. */
const materialize = (specs: ReadonlyArray<Spec>): MemoryProvider.ProcessEntry[] =>
  specs.map((entry, index) => ({
    pid: 200 + index,
    parentPid: entry.parent === null || entry.parent >= index ? rootPid : 200 + entry.parent,
    name: "child.exe",
    startTime: entry.noStartTime ? null : childStart,
    workingSetBytes: entry.bytes,
    privateBytes: entry.bytes === null ? null : Math.floor(entry.bytes / 2),
    detail: entry.bytes === null ? "no footprint reported" : null,
  }))

// Every generated child starts after the root, so none is a recycled pid.
const childStart = rootStart + 1_000

/** The total every child row should contribute, computed from the spec rather than from the providers. */
const expectedTotal = (specs: ReadonlyArray<Spec>) =>
  specs.reduce((sum, entry) => (entry.noStartTime || entry.bytes === null ? sum : sum + entry.bytes), 0)

const runTree = async (entries: ReadonlyArray<MemoryProvider.ProcessEntry>, treeBytes?: number) => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [{ name: "server.processTree", read: () => MemoryProvider.tree({ at, root: { pid: rootPid, startTime: rootStart }, table: table(entries) }) }],
  })
  return Memory.reconcile({
    ...snapshot,
    tree: treeBytes === undefined ? null : { source: "server-tree", measuredAt: at, footprintBytes: treeBytes },
  })
}

test("total always equals the sum of the counted rows (property)", async () => {
  await fc.assert(
    fc.asyncProperty(spec, async (specs) => {
      const result = await runTree(materialize(specs))

      expect(result.totalAccountedBytes).toBe(expectedTotal(specs))
      expect(result.rows.reduce((sum, row) => sum + row.footprintBytes, 0)).toBe(result.totalAccountedBytes)
      expect(result.measuredRowCount).toBe(result.rows.length)
      // No pid is counted twice, whatever the generator produced.
      expect(new Set(result.rows.map((row) => row.id)).size).toBe(result.rows.length)
      // A missing creation time or footprint is reported, never summed.
      expect(result.unavailable.length).toBe(specs.filter((entry) => entry.noStartTime || entry.bytes === null).length)
    }),
    { seed: 20261028, numRuns: 60 },
  )
})

test("a tree measurement never changes the accounted total (property)", async () => {
  await fc.assert(
    fc.asyncProperty(spec, fc.nat({ max: 512 * MiB }), async (specs, treeBytes) => {
      const result = await runTree(materialize(specs), treeBytes)

      expect(result.totalAccountedBytes).toBe(expectedTotal(specs))
      expect(result.treeFootprintBytes).toBe(treeBytes)
      expect(result.overlapBytes).toBe(result.totalAccountedBytes - treeBytes)
      expect(result.treeConsistent).toBe(result.overlapBytes !== null && result.overlapBytes >= 0)
    }),
    { seed: 20261029, numRuns: 40 },
  )
})

test("stale rows leave the total and are listed with their age (property)", async () => {
  await fc.assert(
    fc.asyncProperty(fc.array(fc.nat({ max: 4 * MiB }), { minLength: 1, maxLength: 6 }), fc.nat({ max: 5_000 }), async (sizes, age) => {
      const entries = sizes.map((bytes, index) => ({
        pid: 300 + index,
        parentPid: rootPid,
        name: "child.exe",
        startTime: childStart,
        workingSetBytes: bytes,
        privateBytes: null,
        detail: null,
      }))
      const snapshot = await MemoryProvider.collect({
        at,
        providers: [{ name: "server.processTree", read: () => MemoryProvider.tree({ at, root: { pid: rootPid, startTime: rootStart }, table: table(entries) }) }],
      })
      const stale = { ...snapshot, rows: snapshot.rows.map((row) => ({ ...row, measuredAt: at - age })) }
      const result = Memory.reconcile(stale, { staleAfterMs: 500 })
      const total = sizes.reduce((sum, bytes) => sum + bytes, 0)

      if (age <= 500) {
        expect(result.totalAccountedBytes).toBe(total)
        expect(result.stale).toEqual([])
        return
      }
      expect(result.totalAccountedBytes).toBe(0)
      expect(result.stale).toHaveLength(sizes.length)
      expect(result.stale.every((row) => row.ageMs === age)).toBe(true)
      // Nothing counted means unknown, not a zero-byte machine.
      expect(result.completeness).toBe("unknown")
    }),
    { seed: 20261030, numRuns: 40 },
  )
})

test("a recycled pid is dropped, a duplicated process is counted once", async () => {
  const entries: MemoryProvider.ProcessEntry[] = [
    // Started before the root: Windows recycled this pid from a dead process.
    { pid: 201, parentPid: rootPid, name: "phantom.exe", startTime: rootStart - 1, workingSetBytes: 110 * MiB, privateBytes: null, detail: null },
    // The same live child listed twice by the table.
    { pid: 202, parentPid: rootPid, name: "child.exe", startTime: childStart, workingSetBytes: 7 * MiB, privateBytes: null, detail: null },
    { pid: 202, parentPid: rootPid, name: "child.exe", startTime: childStart, workingSetBytes: 7 * MiB, privateBytes: null, detail: null },
    // A reused pid whose newer process is the one that exists.
    { pid: 203, parentPid: rootPid, name: "old.exe", startTime: childStart, workingSetBytes: 9 * MiB, privateBytes: null, detail: null },
    { pid: 203, parentPid: rootPid, name: "new.exe", startTime: childStart + 500, workingSetBytes: 3 * MiB, privateBytes: null, detail: null },
  ]

  const result = await runTree(entries)

  expect(result.rows.map((row) => row.id)).toEqual([
    `server-tree:202:${childStart}`,
    `server-tree:203:${childStart + 500}`,
  ])
  expect(result.totalAccountedBytes).toBe(10 * MiB)
  expect(result.completeness).toBe("complete")
})

test("missing metrics and access denials are reported, never counted", async () => {
  const entries: MemoryProvider.ProcessEntry[] = [
    { pid: 201, parentPid: rootPid, name: "denied.exe", startTime: null, workingSetBytes: null, privateBytes: null, detail: "access denied" },
    { pid: 202, parentPid: rootPid, name: "no-footprint.exe", startTime: childStart, workingSetBytes: null, privateBytes: null, detail: "GetProcessMemoryInfo failed" },
    { pid: 203, parentPid: rootPid, name: "child.exe", startTime: childStart, workingSetBytes: 5 * MiB, privateBytes: 2 * MiB, detail: null },
  ]

  const result = await runTree(entries)

  expect(result.totalAccountedBytes).toBe(5 * MiB)
  expect(result.unavailable).toEqual([
    { id: `server-tree:201:0`, category: "other", reason: "access denied" },
    { id: `server-tree:202:${childStart}`, category: "other", reason: "GetProcessMemoryInfo failed" },
  ])
  expect(result.completeness).toBe("partial")
})

test("every provider failing yields unknown with zero counted rows, not zero usage", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      {
        name: "electron.metrics",
        read: () => {
          throw new Error("getAppMetrics is unavailable in this process")
        },
      },
      {
        name: "server.processTree",
        read: () => {
          throw new Error("CreateToolhelp32Snapshot failed")
        },
      },
    ],
  })

  expect(snapshot.rows).toEqual([])
  expect(snapshot.unmeasured).toEqual([
    { subsystem: "electron.metrics", reason: "getAppMetrics is unavailable in this process" },
    { subsystem: "server.processTree", reason: "CreateToolhelp32Snapshot failed" },
  ])

  const result = Memory.reconcile(snapshot)
  expect(result.totalAccountedBytes).toBe(0)
  expect(result.measuredRowCount).toBe(0)
  expect(result.completeness).toBe("unknown")
  expect(result.unmeasured).toHaveLength(2)
})

test("an unsupported platform reports a reason instead of an empty total", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      {
        name: "server.processTree",
        read: () =>
          MemoryProvider.tree({
            at,
            root: { pid: rootPid, startTime: rootStart },
            table: { source: "server-tree", supported: false, unsupportedReason: "process table is not implemented on darwin", read: () => [] },
          }),
      },
    ],
  })

  const result = Memory.reconcile(snapshot)
  expect(result.totalAccountedBytes).toBe(0)
  expect(result.completeness).toBe("unknown")
  expect(result.unmeasured).toEqual([
    { subsystem: "server.processTree", reason: "process table is not implemented on darwin" },
  ])
})
