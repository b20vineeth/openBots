import { expect, test } from "bun:test"
import { Schema } from "effect"
import { Memory } from "../src/memory.js"

// WP-04 P1.01: synthetic fixtures only. Nothing here samples a real process; the contract is verified on
// the values a later provider will produce.

const at = 1_700_000_000_000
const MiB = (value: number) => value * 1024 * 1024

type ProcessInput = {
  id: string
  pid: number
  startTime?: number
  category?: Memory.Row["category"]
  owner?: Memory.Row["owner"]
  source?: Memory.Row["source"]
  footprintBytes?: number | null
  privateBytes?: number | null
  measuredAt?: number | null
  status?: Memory.Row["status"]
  detail?: string | null
}

const processRow = (input: ProcessInput): Memory.Row => ({
  id: input.id,
  owner: input.owner ?? "server",
  category: input.category ?? "server.bun",
  basis: "measured",
  source: input.source ?? "server-self",
  identity: { pid: input.pid, startTime: input.startTime ?? at - 60_000 },
  measuredAt: input.measuredAt === undefined ? at : input.measuredAt,
  footprintBytes: input.footprintBytes === undefined ? MiB(100) : input.footprintBytes,
  privateBytes: input.privateBytes ?? null,
  status: input.status ?? "measured",
  detail: input.detail ?? null,
})

const reservation = (id: string, bytes: number): Memory.Row => ({
  id,
  owner: "server",
  category: "server.index",
  basis: "estimated",
  source: "reservation",
  identity: null,
  measuredAt: at,
  footprintBytes: bytes,
  privateBytes: null,
  status: "measured",
  detail: null,
})

const snapshot = (
  rows: Memory.Row[],
  tree: Memory.Snapshot["tree"] = null,
  unmeasured: Memory.Snapshot["unmeasured"] = [],
): Memory.Snapshot => ({ at, rows, tree, unmeasured })

test("empty measurements are unknown, not zero usage", () => {
  const result = Memory.reconcile(snapshot([]))

  expect(result.totalAccountedBytes).toBe(0)
  expect(result.measuredRowCount).toBe(0)
  expect(result.rows).toEqual([])
  expect(result.completeness).toBe("unknown")
  expect(result.treeFootprintBytes).toBeNull()
  expect(result.overlapBytes).toBeNull()
  expect(result.treeConsistent).toBeNull()
})

test("empty measurements still surface what reported nothing", () => {
  const result = Memory.reconcile(snapshot([], null, [{ subsystem: "lsp.server", reason: "not implemented" }]))

  expect(result.totalAccountedBytes).toBe(0)
  expect(result.completeness).toBe("unknown")
  expect(result.unmeasured).toEqual([{ subsystem: "lsp.server", reason: "not implemented" }])
})

test("a single process is its own total", () => {
  const result = Memory.reconcile(snapshot([processRow({ id: "server", pid: 100, footprintBytes: MiB(160) })]))

  expect(result.totalAccountedBytes).toBe(MiB(160))
  expect(result.measuredRowCount).toBe(1)
  expect(result.completeness).toBe("complete")
  expect(result.rows).toEqual([{ id: "server", category: "server.bun", footprintBytes: MiB(160) }])
})

test("independent processes sum exactly with no rounding", () => {
  const result = Memory.reconcile(
    snapshot([
      processRow({ id: "main", pid: 1, category: "electron.main", footprintBytes: MiB(100) + 1 }),
      processRow({ id: "server", pid: 2, footprintBytes: MiB(160) + 2 }),
      processRow({ id: "rg", pid: 3, category: "server.ripgrep", footprintBytes: MiB(8) + 4 }),
    ]),
  )

  expect(result.totalAccountedBytes).toBe(MiB(268) + 7)
  expect(result.measuredRowCount).toBe(3)
  expect(result.completeness).toBe("complete")
})

test("a parent tree total is compared with child rows, never added to them", () => {
  const result = Memory.reconcile(
    snapshot(
      [
        processRow({ id: "server", pid: 10, footprintBytes: MiB(300) }),
        processRow({ id: "rg", pid: 11, category: "server.ripgrep", footprintBytes: MiB(50) }),
      ],
      { source: "server-tree", measuredAt: at, footprintBytes: MiB(320) },
    ),
  )

  // 350 MiB of rows share 30 MiB with the tree's 320 MiB. Adding the tree would report 670 MiB for 320 MiB
  // of real memory.
  expect(result.totalAccountedBytes).toBe(MiB(350))
  expect(result.treeFootprintBytes).toBe(MiB(320))
  expect(result.overlapBytes).toBe(MiB(30))
  expect(result.treeConsistent).toBe(true)
  expect(result.totalAccountedBytes).not.toBe(MiB(350) + MiB(320))
})

test("a tree larger than the rows marks the snapshot inconsistent", () => {
  const result = Memory.reconcile(
    snapshot([processRow({ id: "server", pid: 10, footprintBytes: MiB(100) })], {
      source: "server-tree",
      measuredAt: at,
      footprintBytes: MiB(120),
    }),
  )

  expect(result.overlapBytes).toBe(-MiB(20))
  expect(result.treeConsistent).toBe(false)
  expect(result.completeness).toBe("complete")
})

test("a duplicate measurement of the same process is counted once", () => {
  const result = Memory.reconcile(
    snapshot([
      processRow({ id: "self-old", pid: 7, footprintBytes: MiB(100), measuredAt: at - 100 }),
      processRow({ id: "self-new", pid: 7, footprintBytes: MiB(140), measuredAt: at }),
    ]),
  )

  expect(result.totalAccountedBytes).toBe(MiB(140))
  expect(result.measuredRowCount).toBe(1)
  expect(result.rows.map((row) => row.id)).toEqual(["self-new"])
  expect(result.duplicates).toEqual([{ identity: { pid: 7, startTime: at - 60_000 }, kept: "self-new", dropped: "self-old" }])
})

test("duplicate resolution is independent of input order", () => {
  const old = processRow({ id: "a", pid: 7, footprintBytes: MiB(100), measuredAt: at - 100 })
  const fresh = processRow({ id: "b", pid: 7, footprintBytes: MiB(140), measuredAt: at })

  const forwards = Memory.reconcile(snapshot([old, fresh]))
  const backwards = Memory.reconcile(snapshot([fresh, old]))

  expect(forwards.duplicates).toEqual(backwards.duplicates)
  expect(forwards.totalAccountedBytes).toBe(backwards.totalAccountedBytes)
})

test("a reused pid is a different process, not a duplicate", () => {
  const result = Memory.reconcile(
    snapshot([
      processRow({ id: "before", pid: 42, startTime: at - 500_000, footprintBytes: MiB(20) }),
      processRow({ id: "after", pid: 42, startTime: at - 1_000, footprintBytes: MiB(200) }),
    ]),
  )

  expect(result.totalAccountedBytes).toBe(MiB(220))
  expect(result.measuredRowCount).toBe(2)
  expect(result.duplicates).toEqual([])
})

test("stale rows are excluded and listed with their age", () => {
  const result = Memory.reconcile(
    snapshot([
      processRow({ id: "fresh", pid: 1, footprintBytes: MiB(100) }),
      processRow({ id: "stale", pid: 2, footprintBytes: MiB(50), measuredAt: at - 1_000 }),
    ]),
  )

  expect(result.totalAccountedBytes).toBe(MiB(100))
  expect(result.completeness).toBe("partial")
  expect(result.stale).toEqual([{ id: "stale", category: "server.bun", ageMs: 1_000, footprintBytes: MiB(50) }])
})

test("a row with no measurement time is stale rather than fresh", () => {
  const result = Memory.reconcile(snapshot([processRow({ id: "undated", pid: 3, measuredAt: null })]))

  expect(result.totalAccountedBytes).toBe(0)
  expect(result.completeness).toBe("unknown")
  expect(result.stale).toEqual([{ id: "undated", category: "server.bun", ageMs: null, footprintBytes: MiB(100) }])
})

test("the staleness window is configurable", () => {
  const rows = [processRow({ id: "recent", pid: 4, footprintBytes: MiB(10), measuredAt: at - 200 })]

  expect(Memory.reconcile(snapshot(rows)).completeness).toBe("complete")
  expect(Memory.reconcile(snapshot(rows), { staleAfterMs: 100 }).stale).toHaveLength(1)
})

test("unsupported measurements are reported, never counted", () => {
  const result = Memory.reconcile(
    snapshot([
      processRow({ id: "server", pid: 1, footprintBytes: MiB(100) }),
      processRow({
        id: "lsp",
        pid: 2,
        category: "lsp.server",
        source: "unsupported",
        footprintBytes: null,
        status: "unsupported",
        detail: "no provider on this platform",
      }),
    ]),
  )

  expect(result.totalAccountedBytes).toBe(MiB(100))
  expect(result.completeness).toBe("partial")
  expect(result.unsupported).toEqual([
    { id: "lsp", category: "lsp.server", reason: "no provider on this platform" },
  ])
})

test("missing memory data is unmeasured, not zero", () => {
  const result = Memory.reconcile(
    snapshot(
      [
        processRow({ id: "server", pid: 1, footprintBytes: MiB(100) }),
        processRow({ id: "renderer", pid: 2, category: "electron.renderer", footprintBytes: null }),
      ],
      null,
      [{ subsystem: "browser.view", reason: "one pooled view is not reportable yet" }],
    ),
  )

  expect(result.totalAccountedBytes).toBe(MiB(100))
  expect(result.measuredRowCount).toBe(1)
  expect(result.completeness).toBe("partial")
  expect(result.unavailable).toEqual([
    { id: "renderer", category: "electron.renderer", reason: "measurement has no footprint" },
  ])
  expect(result.unmeasured).toEqual([{ subsystem: "browser.view", reason: "one pooled view is not reportable yet" }])
})

test("a collection error is surfaced with its message and excluded", () => {
  const result = Memory.reconcile(
    snapshot([
      processRow({ id: "server", pid: 1, footprintBytes: MiB(100) }),
      processRow({
        id: "rg",
        pid: 2,
        category: "server.ripgrep",
        status: "error",
        footprintBytes: null,
        detail: "GetProcessMemoryInfo failed: access denied",
      }),
    ]),
  )

  expect(result.totalAccountedBytes).toBe(MiB(100))
  expect(result.completeness).toBe("partial")
  expect(result.errors).toEqual([
    { id: "rg", category: "server.ripgrep", message: "GetProcessMemoryInfo failed: access denied" },
  ])
})

test("reservations are reported separately and never inflate the measured total", () => {
  const result = Memory.reconcile(
    snapshot([
      processRow({ id: "server", pid: 1, footprintBytes: MiB(160) }),
      processRow({ id: "main", pid: 2, category: "electron.main", footprintBytes: MiB(220) }),
      reservation("index", MiB(280)),
    ]),
  )

  expect(result.totalAccountedBytes).toBe(MiB(380))
  expect(result.measuredRowCount).toBe(2)
  expect(result.estimatedReservedBytes).toBe(MiB(280))
  expect(result.estimatedRowCount).toBe(1)
  expect(result.rows.map((row) => row.id)).toEqual(["main", "server"])
  expect(result.completeness).toBe("complete")
})

test("totals reconcile exactly with the rows they describe", () => {
  const result = Memory.reconcile(
    snapshot(
      [
        processRow({ id: "a", pid: 1, footprintBytes: 1_048_577 }),
        processRow({ id: "b", pid: 2, footprintBytes: 2_097_153 }),
        processRow({ id: "c", pid: 3, footprintBytes: 4_194_305 }),
        reservation("build", 293_601_280),
      ],
      { source: "server-tree", measuredAt: at, footprintBytes: 7_000_000 },
    ),
  )

  const summed = result.rows.reduce((total, row) => total + row.footprintBytes, 0)
  expect(summed).toBe(result.totalAccountedBytes)
  expect(result.totalAccountedBytes).toBe(1_048_577 + 2_097_153 + 4_194_305)
  expect(result.measuredRowCount).toBe(result.rows.length)
  expect(result.overlapBytes).toBe(result.totalAccountedBytes - 7_000_000)
  expect(result.completeness).toBe("complete")
})

test("the snapshot schema accepts a well-formed fixture and rejects invalid bytes", () => {
  const fixture = {
    at,
    rows: [processRow({ id: "server", pid: 1, footprintBytes: MiB(100) })],
    tree: { source: "server-tree" as const, measuredAt: at, footprintBytes: MiB(100) },
    unmeasured: [],
  }

  expect(Schema.decodeUnknownSync(Memory.Snapshot)(fixture).rows).toHaveLength(1)
  expect(() =>
    Schema.decodeUnknownSync(Memory.Snapshot)({
      ...fixture,
      rows: [{ ...fixture.rows[0], footprintBytes: -1 }],
    }),
  ).toThrow()
  expect(() =>
    Schema.decodeUnknownSync(Memory.Snapshot)({
      ...fixture,
      rows: [{ ...fixture.rows[0], identity: { pid: 0, startTime: at } }],
    }),
  ).toThrow()
})

test("a measured row without identity is unavailable rather than silently summed", () => {
  const result = Memory.reconcile(
    snapshot([
      {
        ...processRow({ id: "anonymous", pid: 1, footprintBytes: MiB(50) }),
        identity: null,
      },
    ]),
  )

  expect(result.totalAccountedBytes).toBe(0)
  expect(result.completeness).toBe("unknown")
  expect(result.unavailable).toEqual([
    { id: "anonymous", category: "server.bun", reason: "measured row has no process identity" },
  ])
})
