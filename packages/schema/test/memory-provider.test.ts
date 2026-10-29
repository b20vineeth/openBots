import { expect, test } from "bun:test"
import { Schema } from "effect"
import { Memory } from "../src/memory.js"
import { MemoryProvider } from "../src/memory-provider.js"

// WP-04 P1.02: synthetic process trees only. No OS read, no clock, no spawned process: every provider input
// is injected, so the suite is deterministic and safe to run anywhere.

const at = 1_700_000_000_000
const MiB = (value: number) => value * 1024 * 1024
const KiB = (value: number) => value * 1024
const childStartedAt = at - 30_000
const rootStart = at - 60_000
// Electron reports these counters in Kilobytes (`node_modules/electron/electron.d.ts`, ProcessMemoryInfo).
const childId = `server-tree:101:${childStartedAt}`

const entry = (
  pid: number,
  input: Partial<MemoryProvider.ProcessEntry> = {},
): MemoryProvider.ProcessEntry => ({
  pid,
  parentPid: 100,
  name: "bun.exe",
  startTime: childStartedAt,
  workingSetBytes: MiB(10),
  privateBytes: MiB(6),
  detail: null,
  ...input,
})

const table = (
  entries: ReadonlyArray<MemoryProvider.ProcessEntry>,
  input: { supported?: boolean; reason?: string } = {},
): MemoryProvider.ProcessTable => ({
  source: "server-tree",
  supported: input.supported ?? true,
  unsupportedReason: input.reason,
  read: () => entries,
})

const root = { pid: 100, startTime: rootStart }

test("collection succeeds and reports every provider's rows", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      { name: "server.self", read: () => MemoryProvider.selfRow({ at, pid: 100, startTime: rootStart, usage: { rss: MiB(50) } }) },
      { name: "server.processTree", read: () => MemoryProvider.tree({ at, root, table: table([entry(101), entry(102)]) }) },
    ],
  })

  expect(snapshot.at).toBe(at)
  expect(snapshot.rows.map((row) => row.id)).toEqual(["server-self:100", childId, `server-tree:102:${childStartedAt}`])
  expect(snapshot.rows.every((row) => row.basis === "measured" && row.status === "measured")).toBe(true)
  expect(snapshot.unmeasured).toEqual([])

  const result = Memory.reconcile(snapshot)
  expect(result.totalAccountedBytes).toBe(MiB(70))
  expect(result.completeness).toBe("complete")
})

test("parent/child relationships select only descendants, breadth first", () => {
  const entries = [
    entry(101, { parentPid: 100 }),
    entry(102, { parentPid: 101 }),
    entry(103, { parentPid: 102 }),
    entry(200, { parentPid: 999 }),
  ]

  expect(MemoryProvider.selectTree(entries, 100).map((x) => x.pid)).toEqual([101, 102, 103])
  // The root is never selected: its own provider already owns that row.
  expect(MemoryProvider.selectTree(entries, 100).some((x) => x.pid === 100)).toBe(false)
  // A parent cycle terminates instead of looping forever: 101 and 102 are each other's parent.
  expect(
    MemoryProvider
      .selectTree([entry(101, { parentPid: 102 }), entry(102, { parentPid: 101 })], 101)
      .map((x) => x.pid)
      .sort(),
  ).toEqual([102])
})

test("duplicate process detection keeps one row per pid", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      {
        name: "server.processTree",
        read: () =>
          MemoryProvider.tree({
            at,
            root,
            table: table([entry(101, { workingSetBytes: MiB(10) }), entry(101, { workingSetBytes: MiB(10) })]),
          }),
      },
    ],
  })

  // The same process read twice is one row: the table cannot inflate the total.
  expect(snapshot.rows).toHaveLength(1)
  expect(Memory.reconcile(snapshot).totalAccountedBytes).toBe(MiB(10))
})

test("the newest process keeps a reused pid", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      {
        name: "server.processTree",
        read: () =>
          MemoryProvider.tree({
            at,
            root,
            table: table([
              entry(101, { startTime: rootStart, workingSetBytes: MiB(12) }),
              entry(101, { startTime: childStartedAt, workingSetBytes: MiB(10) }),
            ]),
          }),
      },
    ],
  })

  // Two different processes share pid 101; only the newer one still exists, and it is counted once.
  // Table order is irrelevant: the newer creation time wins either way.
  expect(snapshot.rows).toHaveLength(1)
  expect(snapshot.rows[0]!.identity).toEqual({ pid: 101, startTime: childStartedAt })
  expect(snapshot.rows[0]!.footprintBytes).toBe(MiB(10))
})

test("a duplicate PID that is a different process does not collapse", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      { name: "server.self", read: () => MemoryProvider.selfRow({ at, pid: 100, startTime: rootStart, usage: { rss: MiB(50) } }) },
      { name: "server.processTree", read: () => MemoryProvider.tree({ at, root, table: table([entry(100, { startTime: rootStart })]) }) },
    ],
  })

  // Both providers describe pid 100, and the tree one is a child row of the same pid, so it cannot appear.
  expect(snapshot.rows.filter((row) => row.identity?.pid === 100)).toHaveLength(1)
  expect(Memory.reconcile(snapshot).totalAccountedBytes).toBe(MiB(50))
})

test("PID reuse drops a recycled child instead of inventing a process", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      {
        name: "server.processTree",
        read: () =>
          MemoryProvider.tree({
            at,
            root,
            // 101 started before the root: its pid was recycled from a dead process, not inherited.
            table: table([entry(101, { startTime: rootStart - 1 }), entry(102, { startTime: childStartedAt })]),
          }),
      },
    ],
  })

  expect(snapshot.rows.map((row) => row.id)).toEqual([`server-tree:102:${childStartedAt}`])
  expect(Memory.reconcile(snapshot).totalAccountedBytes).toBe(MiB(10))
})

test("missing permissions produce an unavailable row that is never counted", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      {
        name: "server.processTree",
        read: () =>
          MemoryProvider.tree({
            at,
            root,
            table: table([
              entry(101, { startTime: null, workingSetBytes: null, privateBytes: null, detail: "access denied" }),
              entry(102),
            ]),
          }),
      },
    ],
  })

  const denied = snapshot.rows.find((row) => row.identity === null)
  expect(denied?.status).toBe("unavailable")
  expect(denied?.detail).toBe("access denied")
  expect(denied?.footprintBytes).toBeNull()

  const result = Memory.reconcile(snapshot)
  expect(result.totalAccountedBytes).toBe(MiB(10))
  expect(result.unavailable.map((row) => row.reason)).toEqual(["access denied"])
  expect(result.completeness).toBe("partial")
})

test("a process exiting during collection is a stale row, not silent usage", async () => {
  // The row was measured 2s before the snapshot instant: the process is gone, so its number is stale.
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      {
        name: "server.processTree",
        read: () =>
          MemoryProvider.tree({
            at,
            root,
            table: table([entry(101, { workingSetBytes: MiB(10) })]),
          }),
      },
    ],
  })

  const result = Memory.reconcile(
    { ...snapshot, rows: snapshot.rows.map((row) => ({ ...row, measuredAt: at - 2_000 })) },
    { staleAfterMs: 500 },
  )

  expect(result.totalAccountedBytes).toBe(0)
  expect(result.stale.map((row) => row.ageMs)).toEqual([2_000])
  // Nothing countable was left, so the total is unknown rather than the zero of a healthy empty system.
  expect(result.completeness).toBe("unknown")
})

test("a process that left mid-walk shows up as tree/row overlap", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      { name: "server.processTree", read: () => MemoryProvider.tree({ at, root, table: table([entry(101)]) }) },
    ],
  })
  const result = Memory.reconcile({ ...snapshot, tree: { source: "server-tree", measuredAt: at, footprintBytes: MiB(25) } })

  // The tree saw 25 MiB while the rows account for 10 MiB: 15 MiB belongs to processes not in the rows.
  // The tree is a cross-check, so the total stays the sum of rows.
  expect(result.totalAccountedBytes).toBe(MiB(10))
  expect(result.treeFootprintBytes).toBe(MiB(25))
  expect(result.overlapBytes).toBe(MiB(-15))
  expect(result.treeConsistent).toBe(false)
})

test("unsupported platform metrics report a reason instead of zero", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      {
        name: "server.processTree",
        read: () =>
          MemoryProvider.tree({ at, root, table: table([], { supported: false, reason: "process table is not implemented on linux" }) }),
      },
      {
        name: "electron.processTree",
        read: () =>
          MemoryProvider.tree({
            at,
            root,
            table: { ...table([]), source: "electron-tree", supported: false, unsupportedReason: "psapi unavailable" },
          }),
      },
    ],
  })

  expect(snapshot.rows).toEqual([])
  expect(snapshot.unmeasured).toEqual([
    { subsystem: "server.processTree", reason: "process table is not implemented on linux" },
    { subsystem: "electron.processTree", reason: "psapi unavailable" },
  ])
  const result = Memory.reconcile(snapshot)
  expect(result.totalAccountedBytes).toBe(0)
  expect(result.completeness).toBe("unknown")
})

test("Electron Kilobytes convert to bytes and the private metric stays separate", () => {
  const output = MemoryProvider.electronRows({
    at,
    metrics: [
      { pid: 10, type: "Browser", creationTime: rootStart, memory: { private: 200, residentSet: 300, shared: 50 } },
      { pid: 11, type: "Tab", creationTime: childStartedAt, memory: { private: 100, residentSet: 150 } },
    ],
  })

  expect(output.rows[0]!.category).toBe("electron.main")
  expect(output.rows[0]!.footprintBytes).toBe(KiB(300))
  expect(output.rows[0]!.privateBytes).toBe(KiB(200))
  expect(output.rows[1]!.category).toBe("electron.renderer")
  expect(output.rows[1]!.footprintBytes).toBe(KiB(150))
  expect(output.rows.every((row) => row.source === "electron-metrics" && row.owner === "electron")).toBe(true)
})

test("app.getAppMetrics() rows use workingSetSize and privateBytes", () => {
  // `ProcessMetric.memory` is `MemoryInfo` (electron.d.ts:9886), not the `ProcessMemoryInfo` of a window's own
  // getProcessMemoryInfo. Both are Kilobytes; a provider that only knew the latter reported every Electron process
  // as unavailable.
  const output = MemoryProvider.electronRows({
    at,
    metrics: [
      { pid: 10, type: "Browser", creationTime: rootStart, memory: { workingSetSize: 512_000, peakWorkingSetSize: 600_000, privateBytes: 400_000 } },
      { pid: 11, type: "Tab", creationTime: childStartedAt, memory: { workingSetSize: 256_000, peakWorkingSetSize: 300_000 } },
    ],
  })

  expect(output.rows.every((row) => row.status === "measured")).toBe(true)
  expect(output.rows[0]!.footprintBytes).toBe(512_000 * 1024)
  expect(output.rows[0]!.privateBytes).toBe(400_000 * 1024)
  expect(output.rows[0]!.category).toBe("electron.main")
  expect(output.rows[1]!.footprintBytes).toBe(256_000 * 1024)
  // Windows-only `privateBytes` is absent on other platforms, but the footprint still counts.
  expect(output.rows[1]!.privateBytes).toBeNull()
  expect(Memory.reconcile({ at, rows: output.rows, tree: null, unmeasured: [] }).totalAccountedBytes).toBe(768_000 * 1024)
})

test("Electron metrics without a resident set are unavailable, never estimated", () => {
  const output = MemoryProvider.electronRows({
    at,
    metrics: [
      { pid: 10, type: "Browser", creationTime: rootStart, memory: { private: 200 } },
      { pid: 11, type: "GPU", creationTime: null, memory: { residentSet: 90 } },
    ],
  })

  expect(output.rows[0]!.status).toBe("unavailable")
  expect(output.rows[0]!.footprintBytes).toBeNull()
  expect(output.rows[0]!.privateBytes).toBe(KiB(200))
  expect(output.rows[0]!.detail).toBe("Electron reported neither a resident set nor a working set for this process")
  expect(output.rows[1]!.identity).toBeNull()
  expect(output.rows[1]!.detail).toBe("Electron reported no creation time; the process identity cannot be verified")
  expect(Memory.reconcile({ at, rows: output.rows, tree: null, unmeasured: [] }).totalAccountedBytes).toBe(0)
})

test("a fractional Electron creation time is truncated to the contract's integer millisecond", () => {
  // Electron reports `creationTime` as a float (`1793173555535.249`) while `Memory.Timestamp` is an integer, so the
  // first live snapshot was rejected at the IPC boundary — every row, because the main process comes first.
  const output = MemoryProvider.electronRows({
    at,
    metrics: [
      { pid: 10, type: "Browser", creationTime: rootStart + 0.249, memory: { workingSetSize: 300_000, privateBytes: 200_000 } },
      { pid: 11, type: "Tab", creationTime: childStartedAt, memory: { workingSetSize: 150_000 } },
    ],
  })

  expect(output.rows.map((row) => row.identity?.startTime)).toEqual([rootStart, childStartedAt])
  expect(output.rows.every((row) => Number.isInteger(row.identity?.startTime))).toBe(true)
  expect(output.rows[0]!.id).toBe(`electron-metrics:10:${rootStart}`)
  // An integer creation time is already exact and must not move.
  expect(output.rows[1]!.identity).toEqual({ pid: 11, startTime: childStartedAt })

  // The decode the panel performs, and the first assertion that failed before the truncation.
  const payload = { at, rows: output.rows, tree: null, unmeasured: [] }

  expect(Schema.decodeUnknownSync(Memory.Snapshot)(payload).rows).toHaveLength(2)
  expect(Memory.reconcile(payload).totalAccountedBytes).toBe(KiB(450_000))
})

test("a fractional creation time still distinguishes two processes sharing a pid", () => {
  const output = MemoryProvider.electronRows({
    at,
    metrics: [
      { pid: 42, type: "Renderer", creationTime: at - 500_000 + 0.6, memory: { workingSetSize: 20_000 } },
      { pid: 42, type: "Renderer", creationTime: at - 1_000 + 0.2, memory: { workingSetSize: 200_000 } },
    ],
  })

  const result = Memory.reconcile({ at, rows: output.rows, tree: null, unmeasured: [] })

  expect(result.duplicates).toEqual([])
  expect(result.measuredRowCount).toBe(2)
  expect(result.totalAccountedBytes).toBe(KiB(220_000))
})

test("an Electron row and a table row for one process are one duplicate, not two processes", () => {
  const electron = MemoryProvider.electronRows({
    at,
    metrics: [{ pid: 10, type: "Browser", creationTime: rootStart + 0.249, memory: { workingSetSize: 300_000 } }],
  })
  // What the Windows walk reports for the same process: FILETIME truncated to whole milliseconds.
  const fromTable: Memory.Row = { ...electron.rows[0]!, id: `electron-tree:10:${rootStart}`, source: "electron-tree" }

  const result = Memory.reconcile({ at, rows: [electron.rows[0]!, fromTable], tree: null, unmeasured: [] })

  expect(result.duplicates).toHaveLength(1)
  expect(result.duplicates[0]!.identity).toEqual({ pid: 10, startTime: rootStart })
  expect(result.totalAccountedBytes).toBe(KiB(300_000))
})

test("one walk yields the rows and the tree total for the same subtree", async () => {
  const source = table([
    entry(100, { parentPid: 0, startTime: rootStart, workingSetBytes: MiB(50), privateBytes: MiB(30) }),
    entry(101),
    entry(102),
  ])
  const walked = await MemoryProvider.walk({ at, rootPid: 100, startTime: rootStart, table: source })
  const root = await MemoryProvider.rootRow({ at, pid: 100, table: source })

  expect(walked.rows.map((row) => row.id)).toEqual([childId, `server-tree:102:${childStartedAt}`])
  expect(walked.tree).toEqual({ source: "server-tree", measuredAt: at, footprintBytes: MiB(70) })

  const result = Memory.reconcile({ at, rows: [...root.rows, ...walked.rows], tree: walked.tree ?? null, unmeasured: walked.unmeasured })

  // The root row plus the descendants equal the one walk's total, so the cross-check has nothing to explain away.
  expect(result.totalAccountedBytes).toBe(MiB(70))
  expect(result.treeFootprintBytes).toBe(MiB(70))
  expect(result.overlapBytes).toBe(0)
  expect(result.treeConsistent).toBe(true)
})

test("a row another provider owns stays in the tree total but is not emitted twice", async () => {
  const walked = await MemoryProvider.walk({
    at,
    rootPid: 100,
    startTime: rootStart,
    table: table([
      entry(100, { parentPid: 0, startTime: rootStart, workingSetBytes: MiB(50) }),
      entry(101),
      entry(102),
    ]),
    omit: (candidate) => candidate.pid === 101,
  })

  expect(walked.rows.map((row) => row.id)).toEqual([`server-tree:102:${childStartedAt}`])
  // The omitted process is still part of the subtree, so the total still counts it; only the row is suppressed.
  expect(walked.tree?.footprintBytes).toBe(MiB(70))
})

test("a member without a footprint leaves the tree total unestablished, never summed short", async () => {
  const walked = await MemoryProvider.walk({
    at,
    rootPid: 100,
    startTime: rootStart,
    table: table([
      entry(100, { parentPid: 0, startTime: rootStart, workingSetBytes: MiB(50) }),
      entry(101),
      entry(102, { workingSetBytes: null }),
    ]),
  })

  expect(walked.tree).toBeNull()
  // The unmeasured process is still listed, so a reader can see why the total is missing.
  expect(walked.rows.map((row) => row.id)).toContain(`server-tree:102:${childStartedAt}`)
  expect(walked.unmeasured).toEqual([
    { subsystem: "server.processTree", reason: "pid 102 reported no footprint, so the tree total is not established" },
  ])
  expect(Memory.reconcile({ at, rows: walked.rows, tree: null, unmeasured: [] }).overlapBytes).toBeNull()
})

test("a walk whose root creation time disagrees is a reused pid, not this app's tree", async () => {
  const walked = await MemoryProvider.walk({
    at,
    rootPid: 100,
    startTime: rootStart + 60_000,
    table: table([entry(100, { parentPid: 0, startTime: rootStart, workingSetBytes: MiB(50) }), entry(101)]),
  })

  expect(walked.rows).toEqual([])
  expect(walked.tree).toBeNull()
  expect(walked.unmeasured).toHaveLength(1)
  expect(walked.unmeasured[0]!.reason).toContain("the pid was reused")
})

test("a root missing from the table leaves the walk unmeasured", async () => {
  const walked = await MemoryProvider.walk({ at, rootPid: 999, table: table([entry(101)]) })

  expect(walked.rows).toEqual([])
  expect(walked.tree).toBeNull()
  expect(walked.unmeasured).toEqual([{ subsystem: "server.processTree", reason: "pid 999 is not in the process table" }])
})

test("a snapshot carries the tree one of its providers measured, and only the first", async () => {
  const source = table([
    entry(100, { parentPid: 0, startTime: rootStart, workingSetBytes: MiB(50) }),
    entry(101),
  ])
  const walked = await MemoryProvider.walk({ at, rootPid: 100, startTime: rootStart, table: source })

  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      { name: "process.root", read: () => MemoryProvider.rootRow({ at, pid: 100, table: source }) },
      { name: "process.tree", read: () => walked },
      { name: "second.tree", read: () => ({ rows: [], unmeasured: [], tree: { source: "server-tree", measuredAt: at - 5, footprintBytes: 1 } }) },
    ],
  })

  expect(snapshot.tree).toEqual(walked.tree)
  expect(Memory.reconcile(snapshot).overlapBytes).toBe(0)
})

test("Bun self row reports rss and leaves the unexposed private metric null", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [{ name: "server.self", read: () => MemoryProvider.selfRow({ at, pid: 100, startTime: rootStart, usage: { rss: MiB(50), heapUsed: MiB(20) } }) }],
  })

  expect(snapshot.rows[0]!.footprintBytes).toBe(MiB(50))
  expect(snapshot.rows[0]!.privateBytes).toBeNull()
  expect(snapshot.rows[0]!.identity).toEqual({ pid: 100, startTime: rootStart })
})

test("an unusable rss is an error row, not a zero-footprint process", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [{ name: "server.self", read: () => MemoryProvider.selfRow({ at, pid: 100, startTime: rootStart, usage: { rss: Number.NaN } }) }],
  })

  expect(snapshot.rows[0]!.status).toBe("error")
  const result = Memory.reconcile(snapshot)
  expect(result.totalAccountedBytes).toBe(0)
  expect(result.errors[0]!.message).toBe("process.memoryUsage() returned no usable rss")
})

test("one failing provider preserves the other providers' rows", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      { name: "server.self", read: () => MemoryProvider.selfRow({ at, pid: 100, startTime: rootStart, usage: { rss: MiB(50) } }) },
      {
        name: "electron.processTree",
        read: () => {
          throw new Error("psapi.dll failed to load")
        },
      },
      { name: "server.processTree", read: () => MemoryProvider.tree({ at, root, table: table([entry(101)]) }) },
    ],
  })

  expect(snapshot.rows.map((row) => row.id)).toEqual(["server-self:100", childId])
  expect(snapshot.unmeasured).toEqual([{ subsystem: "electron.processTree", reason: "psapi.dll failed to load" }])

  const result = Memory.reconcile(snapshot)
  expect(result.totalAccountedBytes).toBe(MiB(60))
  expect(result.completeness).toBe("partial")
})

test("an asynchronous provider rejection degrades the same way", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      { name: "server.processTree", read: async () => Promise.reject(new Error("handle closed")) },
      { name: "server.self", read: () => MemoryProvider.selfRow({ at, pid: 100, startTime: rootStart, usage: { rss: MiB(50) } }) },
    ],
  })

  expect(snapshot.unmeasured).toEqual([{ subsystem: "server.processTree", reason: "handle closed" }])
  expect(snapshot.rows).toHaveLength(1)
})

test("collected rows satisfy the P1.01 reconciliation identity", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      { name: "server.self", read: () => MemoryProvider.selfRow({ at, pid: 100, startTime: rootStart, usage: { rss: MiB(50) } }) },
      {
        name: "electron.metrics",
        read: () =>
          MemoryProvider.electronRows({
            at,
            metrics: [
              { pid: 10, type: "Browser", creationTime: rootStart, memory: { residentSet: 300, private: 200 } },
              { pid: 11, type: "Utility", creationTime: childStartedAt, memory: { residentSet: 100, private: 60 } },
            ],
          }),
      },
      { name: "server.processTree", read: () => MemoryProvider.tree({ at, root, table: table([entry(101), entry(102)]) }) },
    ],
  })

  const result = Memory.reconcile(snapshot, { staleAfterMs: 500 })
  // 50 MiB self + 300 KiB main + 100 KiB utility + two 10 MiB children.
  expect(result.totalAccountedBytes).toBe(MiB(50) + KiB(400) + MiB(20))
  expect(result.measuredRowCount).toBe(5)
  expect(result.duplicates).toEqual([])
  expect(result.estimatedReservedBytes).toBe(0)
  expect(result.rows.reduce((sum, row) => sum + row.footprintBytes, 0)).toBe(result.totalAccountedBytes)
})

test("an estimate added to the snapshot never enters the measured total", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [{ name: "server.self", read: () => MemoryProvider.selfRow({ at, pid: 100, startTime: rootStart, usage: { rss: MiB(50) } }) }],
  })
  const result = Memory.reconcile({
    ...snapshot,
    rows: [
      ...snapshot.rows,
      {
        id: "reservation:index",
        owner: "server",
        category: "server.index",
        basis: "estimated",
        source: "reservation",
        identity: null,
        measuredAt: at,
        footprintBytes: MiB(400),
        privateBytes: null,
        status: "measured",
        detail: null,
      },
    ],
  })

  expect(result.totalAccountedBytes).toBe(MiB(50))
  expect(result.estimatedReservedBytes).toBe(MiB(400))
})

test("the capture target's own row can be measured explicitly", async () => {
  const output = await MemoryProvider.rootRow({ at, pid: 100, table: table([entry(100, { name: "electron.exe", startTime: rootStart }), entry(101)]) })

  expect(output.rows).toHaveLength(1)
  expect(output.rows[0]!.identity).toEqual({ pid: 100, startTime: rootStart })
  expect(output.rows[0]!.footprintBytes).toBe(MiB(10))
  expect(output.unmeasured).toEqual([])
})

test("a target that left the table is unmeasured, not zero bytes", async () => {
  const output = await MemoryProvider.rootRow({ at, pid: 999, table: table([entry(101)]) })

  expect(output.rows).toEqual([])
  expect(output.unmeasured).toEqual([{ subsystem: "server.processTree", reason: "pid 999 is not in the process table" }])
})

test("a target on a platform without a table is unmeasured with the reason", async () => {
  const output = await MemoryProvider.rootRow({ at, pid: 100, table: table([], { supported: false, reason: "no table on darwin" }) })

  expect(output.rows).toEqual([])
  expect(output.unmeasured).toEqual([{ subsystem: "server.processTree", reason: "no table on darwin" }])
})

test("child rows are categorised by executable name", async () => {
  const snapshot = await MemoryProvider.collect({
    at,
    providers: [
      {
        name: "server.processTree",
        read: () =>
          MemoryProvider.tree({
            at,
            root,
            table: table([
              entry(101, { name: "rg.exe" }),
              entry(102, { name: "pwsh.exe" }),
              entry(103, { name: "python.exe" }),
            ]),
          }),
      },
    ],
  })

  expect(snapshot.rows.map((row) => row.category)).toEqual(["server.ripgrep", "server.shell", "other"])
})
