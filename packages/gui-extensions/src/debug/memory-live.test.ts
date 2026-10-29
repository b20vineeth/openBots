import { expect, test } from "bun:test"
import { Schema } from "effect"
import { Memory } from "@openbots/schema/memory"
import { MemoryProvider } from "@openbots/schema/memory-provider"
import { MemoryReport } from "@openbots/schema/memory-report"
import { MemorySnapshot } from "./contract"
import { liveMemory, type LiveProvider } from "./memory-live"

// WP-04 P2.01: the live snapshot is tested with injected providers and an injected clock. Nothing here reads a
// real process, opens a window or talks to Electron.

const at = 1_700_000_000_000

const start = at - 60_000

const MiB = 1024 * 1024

const clock = (initial = at) => {
  let current = initial

  return {
    now: () => current,
    advance: (ms: number) => {
      current += ms
    },
  }
}

const row = (input: { pid: number; bytes: number | null; category?: Memory.Row["category"]; status?: Memory.Row["status"] }): Memory.Row => ({
  id: `electron-metrics:${input.pid}:${start}`,
  owner: "electron",
  category: input.category ?? "electron.renderer",
  basis: "measured",
  source: "electron-metrics",
  identity: { pid: input.pid, startTime: start },
  measuredAt: at,
  footprintBytes: input.bytes,
  privateBytes: null,
  status: input.status ?? (input.bytes === null ? "unavailable" : "measured"),
  detail: input.bytes === null ? "Electron reported neither a resident set nor a working set for this process" : null,
})

const provider = (name: string, read: LiveProvider["read"]): LiveProvider => ({ name, read })

const providerOf = (rows: ReadonlyArray<Memory.Row>): LiveProvider["read"] => () => ({ rows: [...rows], unmeasured: [] })

/** Fixtures are stamped at a fixed instant, so the clock has to be fixed too or every row reads as stale. */
const live = (providers: ReadonlyArray<LiveProvider>, input: { now?: () => number; timeoutMs?: number } = {}) =>
  liveMemory({ providers, now: input.now ?? (() => at), timeoutMs: input.timeoutMs })

test("a snapshot returns rows, reconciled totals and how long it took", async () => {
  const memory = live([provider("electron.metrics", providerOf([row({ pid: 10, bytes: 300 * MiB }), row({ pid: 11, bytes: 100 * MiB })]))])

  const snapshot = await memory.read()

  expect(snapshot.at).toBe(at)
  expect(snapshot.rows).toHaveLength(2)
  expect(snapshot.totals.totalAccountedBytes).toBe(400 * MiB)
  expect(snapshot.totals.measuredRowCount).toBe(2)
  expect(snapshot.totals.completeness).toBe("complete")
  expect(snapshot.totals.overlapBytes).toBeNull()
  expect(snapshot.warnings).toEqual([])
  expect(snapshot.durationMs).toBe(0)
  expect(memory.pending()).toBe(false)
})

test("a tree one provider walked gives the live snapshot its overlap", async () => {
  const memory = live([
    provider("electron.metrics", providerOf([row({ pid: 10, bytes: 60 * MiB }), row({ pid: 11, bytes: 40 * MiB })])),
    provider("electron.processTree", () => ({
      rows: [row({ pid: 12, bytes: 20 * MiB })],
      unmeasured: [],
      // The same rows' processes, measured once as a subtree: the rows overstate it by the shared pages.
      tree: { source: "electron-tree" as const, measuredAt: at, footprintBytes: 110 * MiB },
    })),
  ])

  const snapshot = await memory.read()

  expect(snapshot.totals.totalAccountedBytes).toBe(120 * MiB)
  expect(snapshot.totals.treeFootprintBytes).toBe(110 * MiB)
  expect(snapshot.totals.overlapBytes).toBe(10 * MiB)
  expect(snapshot.totals.treeConsistent).toBe(true)
})

test("concurrent requests share one collection", async () => {
  let reads = 0
  let release: (() => void) | undefined

  const gate = new Promise<void>((resolve) => {
    release = resolve
  })

  const memory = live([
    provider("electron.metrics", async () => {
      reads += 1
      await gate

      return { rows: [row({ pid: 10, bytes: MiB })], unmeasured: [] }
    }),
  ])

  const first = memory.read()
  const second = memory.read()
  const third = memory.read()
  expect(memory.pending()).toBe(true)

  release?.()
  const [a, b, c] = await Promise.all([first, second, third])

  expect(reads).toBe(1)
  expect(b).toBe(a)
  expect(c).toBe(a)
  expect(a.totals.totalAccountedBytes).toBe(MiB)
  expect(memory.pending()).toBe(false)

  // After it settles, the next request measures again rather than replaying the first snapshot.
  await memory.read()
  expect(reads).toBe(2)
})

test("a failing provider is recorded and the other rows still count", async () => {
  const memory = live([
    provider("electron.metrics", providerOf([row({ pid: 10, bytes: 50 * MiB })])),
    provider("server.processTree", () => {
      throw new Error("the desktop server is not running")
    }),
  ])

  const snapshot = await memory.read()

  expect(snapshot.totals.totalAccountedBytes).toBe(50 * MiB)
  expect(snapshot.totals.unmeasured).toEqual([{ subsystem: "server.processTree", reason: "the desktop server is not running" }])
  expect(snapshot.totals.completeness).toBe("partial")
  expect(snapshot.warnings).toEqual([])
})

test("a process that exits between snapshots leaves the total", async () => {
  let alive = true

  const memory = live([
    provider("electron.metrics", () => ({
      rows: alive ? [row({ pid: 10, bytes: 40 * MiB }), row({ pid: 11, bytes: 10 * MiB })] : [row({ pid: 10, bytes: 40 * MiB })],
      unmeasured: [],
    })),
  ])

  const before = await memory.read()
  alive = false
  const after = await memory.read()

  expect(before.totals.totalAccountedBytes).toBe(50 * MiB)
  expect(after.totals.totalAccountedBytes).toBe(40 * MiB)
  expect(after.rows.map((entry) => entry.identity?.pid)).toEqual([10])
})

test("a provider that never answers is cut off by the snapshot deadline", async () => {
  // Real time here: the deadline is the behaviour under test, so rows are stamped with it too.
  const now = Date.now()

  const memory = liveMemory({
    timeoutMs: 20,
    providers: [
      provider("electron.metrics", providerOf([{ ...row({ pid: 10, bytes: 30 * MiB }), measuredAt: now }])),
      provider("server.processTree", () => new Promise<MemoryProvider.ProviderOutput>(() => {})),
      provider("server.self", providerOf([{ ...row({ pid: 12, bytes: MiB }), measuredAt: now }])),
    ],
  })

  const started = Date.now()
  const snapshot = await memory.read()
  const elapsed = Date.now() - started

  expect(elapsed).toBeLessThan(1_000)
  // The rows measured before the deadline survive; only the wedged provider and what came after it are missing.
  expect(snapshot.totals.totalAccountedBytes).toBe(30 * MiB)
  expect(snapshot.totals.unmeasured.map((entry) => entry.subsystem)).toEqual(["server.processTree", "server.self"])
  expect(snapshot.totals.unmeasured[0]!.reason).toContain("timed out after")
  expect(snapshot.totals.unmeasured[1]!.reason).toContain("20 ms snapshot deadline passed")
  expect(snapshot.warnings).toEqual([expect.stringContaining("server.processTree did not answer")])
  expect(memory.pending()).toBe(false)
})

test("missing metrics stay unavailable and never become zero", async () => {
  const memory = live([provider("electron.metrics", providerOf([row({ pid: 10, bytes: 60 * MiB }), row({ pid: 11, bytes: null })]))])

  const snapshot = await memory.read()

  expect(snapshot.totals.totalAccountedBytes).toBe(60 * MiB)
  expect(snapshot.totals.measuredRowCount).toBe(1)
  expect(snapshot.totals.unavailable).toEqual([
    { id: `electron-metrics:11:${start}`, category: "electron.renderer", reason: "Electron reported neither a resident set nor a working set for this process" },
  ])
  expect(snapshot.totals.completeness).toBe("partial")
})

test("the total is the row sum, and one process listed twice counts once", async () => {
  const duplicate = row({ pid: 10, bytes: 25 * MiB })
  // The same process, reported by two sources under different ids: the identity, not the id, decides.
  const fromTree: Memory.Row = { ...duplicate, id: `electron-processTree:10:${start}`, source: "electron-tree" }

  const memory = live([
    provider("electron.metrics", providerOf([duplicate, row({ pid: 11, bytes: 5 * MiB })])),
    provider("electron.processTree", providerOf([fromTree])),
  ])

  const snapshot = await memory.read()

  expect(snapshot.totals.totalAccountedBytes).toBe(30 * MiB)
  expect(snapshot.totals.measuredRowCount).toBe(2)
  expect(snapshot.totals.duplicates).toEqual([
    { identity: { pid: 10, startTime: start }, kept: `electron-metrics:10:${start}`, dropped: `electron-processTree:10:${start}` },
  ])
  expect(snapshot.rows.reduce((sum, entry) => sum + (entry.footprintBytes ?? 0), 0)).toBe(30 * MiB + 25 * MiB)
})

test("the IPC surface takes no input and carries no sensitive process fields", () => {
  const methods = MemorySnapshot.spec.methods

  // Only a read: no pid argument, no control call, nothing that names another process.
  expect(Object.keys(methods)).toEqual(["read"])
  expect("input" in methods.read).toBe(false)

  const output = methods.read.output

  const payload = {
    at,
    rows: [
      {
        ...row({ pid: 10, bytes: MiB }),
        // A provider that leaked more than the contract allows cannot get it through the boundary.
        name: "C:\\Users\\someone\\AppData\\Local\\Programs\\opencode.exe",
        commandLine: "--token=secret",
        path: "C:\\Users\\someone\\projects\\private",
      },
    ],
    totals: MemoryReport.totalsOf(Memory.reconcile({ at, rows: [row({ pid: 10, bytes: MiB })], tree: null, unmeasured: [] })),
    warnings: [],
    durationMs: 3,
  }

  const encoded = Schema.encodeUnknownSync(output)(payload)
  const keys = Object.keys(encoded.rows[0]!)

  expect(keys).not.toContain("name")
  expect(keys).not.toContain("commandLine")
  expect(keys).not.toContain("path")
  expect(keys.sort()).toEqual(
    ["id", "owner", "category", "basis", "source", "identity", "measuredAt", "footprintBytes", "privateBytes", "status", "detail"].sort(),
  )
  // The contract still describes a complete snapshot, so the panel can render totals and exclusions.
  const decoded = Schema.decodeUnknownSync(output)(payload)
  expect(decoded.totals.completeness).toBe("complete")
  expect(decoded.rows[0]!.identity).toEqual({ pid: 10, startTime: start })
})

test("the snapshot deadline bounds a wedged provider without rejecting the request", async () => {
  const time = clock()

  const memory = liveMemory({
    now: time.now,
    timeoutMs: 50,
    providers: [
      provider("electron.metrics", () => {
        // Time passes while the provider is outstanding, as a real OS walk would take time.
        time.advance(60)

        return { rows: [row({ pid: 10, bytes: MiB })], unmeasured: [] }
      }),
      provider("server.self", providerOf([row({ pid: 12, bytes: MiB })])),
    ],
  })

  const snapshot = await memory.read()

  expect(snapshot.totals.totalAccountedBytes).toBe(MiB)
  expect(snapshot.totals.unmeasured).toEqual([
    { subsystem: "server.self", reason: "not collected: the 50 ms snapshot deadline passed before it ran" },
  ])
  expect(snapshot.durationMs).toBe(60)
})
