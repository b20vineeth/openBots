export * as MemoryProvider from "./memory-provider.js"

import { Schema } from "effect"
import { Memory } from "./memory.js"

// WP-04 P1.02: read-only measurement adapters over data that is injected by the runtime that owns it.
// Nothing here reads a clock, a process or the OS: the adapters are pure so they can be tested on
// synthetic process tables and reused by Electron main, the Bun server and the capture script.
// Platform access lives with the runtime (`@openbots/util/process-table` on Windows).

export type ProviderOutput = {
  readonly rows: ReadonlyArray<Memory.Row>
  readonly unmeasured: ReadonlyArray<Schema.Schema.Type<typeof Memory.Unmeasured>>
  /**
   * A tree aggregate this provider measured in the same walk that produced its rows. `collect` carries the first
   * one into the snapshot, which is how `overlapBytes` becomes a number without a second OS walk.
   */
  readonly tree?: Memory.Tree | null
}

// One OS process as a provider sees it. `startTime` is null when the OS refused the handle, which makes
// the process unidentifiable rather than fresh.
export type ProcessEntry = {
  readonly pid: number
  readonly parentPid: number
  readonly name: string
  readonly startTime: number | null
  readonly workingSetBytes: number | null
  readonly privateBytes: number | null
  readonly detail: string | null
}

// A table is the only platform-specific input. `supported` is explicit so a platform without a provider
// reports "unmeasured" instead of an empty, apparently-zero result.
export type ProcessTable = {
  readonly source: "electron-tree" | "server-tree"
  readonly supported: boolean
  readonly unsupportedReason?: string
  readonly read: () => Promise<ReadonlyArray<ProcessEntry>> | ReadonlyArray<ProcessEntry>
}

// Electron's `ProcessMetric` subset this layer consumes. Memory values are Kilobytes in Electron's API, so the
// conversion is exact.
//
// Electron has two memory shapes for the same OS counters, and both reach this provider:
// - `app.getAppMetrics()` returns `MemoryInfo { workingSetSize, peakWorkingSetSize, privateBytes? }`
//   (node_modules/electron/electron.d.ts:9886); the capture manifest's `metricsMemoryUnit: "KiB"` records that.
// - `webContents.getProcessMemoryInfo()` returns `ProcessMemoryInfo { private, residentSet, shared }`
//   (electron.d.ts:11763), also in Kilobytes.
// A row is only unavailable when neither footprint field is present.
export type ElectronMetric = {
  readonly pid: number
  readonly type: string
  readonly creationTime?: number | null
  readonly name?: string | null
  readonly memory?: {
    /** `ProcessMemoryInfo.private`. */
    readonly private?: number | null
    /** `ProcessMemoryInfo.residentSet`. */
    readonly residentSet?: number | null
    /** `ProcessMemoryInfo.shared`: deliberately not emitted per row; it is the tree's overlap. */
    readonly shared?: number | null
    /** `MemoryInfo.workingSetSize`, the same resident set under `getAppMetrics`' name. */
    readonly workingSetSize?: number | null
    readonly peakWorkingSetSize?: number | null
    /** `MemoryInfo.privateBytes`, the same private commit under `getAppMetrics`' name. */
    readonly privateBytes?: number | null
  } | null
}

export type BunUsage = {
  readonly rss: number
  readonly heapTotal?: number
  readonly heapUsed?: number
  readonly external?: number
  readonly arrayBuffers?: number
}

const KiB = 1024

/**
 * Maps `app.getAppMetrics()` to rows. `residentSet` is the footprint; `private` is the secondary private
 * metric; `shared` is deliberately not reported per row because it is already the tree's `overlap`.
 *
 * A process without a creation time cannot be identified (see the contract's PID-reuse rule), and a
 * process without `residentSet` — Electron omits it outside Windows and Linux — is reported unavailable
 * with its private bytes intact, never counted.
 */
export function electronRows(input: { at: number; metrics: ReadonlyArray<ElectronMetric> }): ProviderOutput {
  return {
    rows: input.metrics.toSorted((left, right) => left.pid - right.pid).map((metric) => {
      // Electron reports `creationTime` as a float (`1793173555535.249`), while the contract's `Timestamp` is an
      // integer millisecond. Truncate, as the Windows table does to FILETIME, so both sources name the same
      // process identically and the identity still satisfies the schema that travels over IPC.
      const startTime =
        metric.creationTime !== undefined && metric.creationTime !== null && metric.creationTime > 0
          ? Math.floor(metric.creationTime)
          : null
      const identity = startTime === null ? null : { pid: metric.pid, startTime }
      const privateKilobytes = metric.memory?.private ?? metric.memory?.privateBytes ?? null
      const footprintKilobytes = metric.memory?.residentSet ?? metric.memory?.workingSetSize ?? null
      const privateBytes = privateKilobytes === null ? null : privateKilobytes * KiB
      const footprintBytes = footprintKilobytes === null ? null : footprintKilobytes * KiB
      const detail =
        identity === null          ? "Electron reported no creation time; the process identity cannot be verified"
        : footprintBytes === null
          ? "Electron reported neither a resident set nor a working set for this process"
          : null

      return {
        id: `electron-metrics:${metric.pid}:${identity?.startTime ?? 0}`,
        owner: "electron" as const,
        category: electronCategory(metric.type),
        basis: "measured" as const,
        source: "electron-metrics" as const,
        identity,
        measuredAt: input.at,
        footprintBytes,
        privateBytes,
        status: detail === null ? ("measured" as const) : ("unavailable" as const),
        detail,
      }
    }),
    unmeasured: [],
  }
}

/**
 * The Bun process's own row. `process.memoryUsage().rss` is the footprint; Bun exposes no committed-private
 * metric, so `privateBytes` stays null rather than borrowing another number.
 */
export function selfRow(input: { at: number; pid: number; startTime: number; usage: BunUsage }): ProviderOutput {
  const measured = Number.isFinite(input.usage.rss) && input.usage.rss >= 0
  return {
    rows: [
      {
        id: `server-self:${input.pid}`,
        owner: "server",
        category: "server.bun",
        basis: "measured",
        source: "server-self",
        identity: { pid: input.pid, startTime: input.startTime },
        measuredAt: input.at,
        footprintBytes: measured ? input.usage.rss : null,
        privateBytes: null,
        status: measured ? "measured" : "error",
        detail: measured ? null : "process.memoryUsage() returned no usable rss",
      },
    ],
    unmeasured: [],
  }
}

/**
 * Rows for the descendants of one process tree.
 *
 * The root is excluded on purpose: its own provider (`electron-metrics` or `server-self`) already owns
 * that row, and counting the root again from the tree is the double count the contract forbids.
 *
 * A descendant whose creation time predates the root is dropped: Windows keeps dead parents' PIDs, so
 * such an entry is a recycled PID rather than a child (the R16 phantom-row lesson).
 */
/**
 * One walk that yields both the application's rows and the tree aggregate for the same scope.
 *
 * `tree()` reports only descendants because the root's own provider owns that row. A tree total, however, is the
 * whole subtree — root included — measured once: `overlapBytes` compares the sum of the rows against it, so the two
 * numbers have to describe the same processes at the same instant or the delta is meaningless.
 *
 * The total is published only when it is established: the root must be in the table, its creation time must agree
 * with `startTime` when the caller knows it (a mismatch means the pid was reused), and every member must report a
 * footprint. A missing member makes the total `null` with a reason rather than a number that silently undercounts.
 */
/** What `walk` answers: rows plus the tree aggregate, which is `null` when it could not be established. */
export type TreeWalk = ProviderOutput & { readonly tree: Memory.Tree | null }

export async function walk(input: {
  at: number
  rootPid: number
  /** The caller's own measurement of the root's creation time, when it has one from another source. */
  startTime?: number | null
  table: ProcessTable
  owner?: Schema.Schema.Type<typeof Memory.Owner>
  /** One owner for the whole walk; `ownerOf` wins when a walk mixes the two sides of the app. */
  ownerOf?: (entry: ProcessEntry) => Schema.Schema.Type<typeof Memory.Owner>
  categorize?: (entry: ProcessEntry) => Schema.Schema.Type<typeof Memory.Category>
  /** Rows another provider already measures; they stay in the tree total and are not emitted twice. */
  omit?: (entry: ProcessEntry) => boolean
}): Promise<TreeWalk> {
  const subsystem = input.table.source === "electron-tree" ? "electron.processTree" : "server.processTree"
  if (!input.table.supported)
    return { rows: [], unmeasured: [{ subsystem, reason: input.table.unsupportedReason ?? "process table unavailable" }], tree: null }

  const entries = dedupe(await input.table.read())
  const root = entries.find((entry) => entry.pid === input.rootPid)
  const mismatch =
    root === undefined ||
    root.startTime === null ||
    (input.startTime !== undefined && input.startTime !== null && input.startTime > 0 && !sameCreationTime(root.startTime, input.startTime))

  if (mismatch) {
    const reason =
      root === undefined
        ? `pid ${input.rootPid} is not in the process table`
        : root.startTime === null
          ? `pid ${input.rootPid} has no creation time, so its identity cannot be verified`
          : `pid ${input.rootPid} has creation time ${root.startTime}, not ${input.startTime}; the pid was reused`

    return { rows: [], unmeasured: [{ subsystem, reason }], tree: null }
  }

  // Windows keeps dead parents' pids, so a descendant born before the root is a recycled pid, not a child.
  const descendants = selectTree(entries, root.pid).filter(
    (entry) => !(entry.startTime !== null && entry.startTime < (root.startTime ?? 0)),
  )
  const owner = input.owner ?? (input.table.source === "electron-tree" ? "electron" : "server")
  const categorize = input.categorize ?? defaultCategory
  const members = [root, ...descendants]
  const blind = members.find((entry) => entry.workingSetBytes === null)
  const footprintBytes = blind === undefined
    ? members.reduce((sum, entry) => sum + (entry.workingSetBytes ?? 0), 0)
    : null

  return {
    rows: descendants
      .filter((entry) => !(input.omit?.(entry) ?? false))
      .map((entry) =>
        entryRow(entry, { at: input.at, source: input.table.source, owner: input.ownerOf?.(entry) ?? owner, categorize }),
      ),
    unmeasured:
      footprintBytes === null
        ? [{ subsystem, reason: `pid ${blind?.pid} reported no footprint, so the tree total is not established` }]
        : [],
    tree:
      footprintBytes === null
        ? null
        : { source: input.table.source, measuredAt: input.at, footprintBytes },
  }
}

/**
 * Electron's `creationTime` is a float of the same OS value the table truncates to whole milliseconds, so the two
 * can differ by rounding. A reused pid moves by seconds or more, which this window still catches.
 */
function sameCreationTime(left: number, right: number) {
  return Math.abs(left - right) <= 2
}

export async function tree(input: {
  at: number
  root: Schema.Schema.Type<typeof Memory.ProcessIdentity>
  table: ProcessTable
  owner?: Schema.Schema.Type<typeof Memory.Owner>
  categorize?: (entry: ProcessEntry) => Schema.Schema.Type<typeof Memory.Category>
}): Promise<ProviderOutput> {
  const subsystem = input.table.source === "electron-tree" ? "electron.processTree" : "server.processTree"
  if (!input.table.supported) {
    return { rows: [], unmeasured: [{ subsystem, reason: input.table.unsupportedReason ?? "process table unavailable" }] }
  }

  // Deduplicate before selecting, so the tree walk's own pid guard cannot decide which of two entries for
  // one pid survives (it keeps whichever came first in the table, which is not a fact about the process).
  const entries = selectTree(dedupe(await input.table.read()), input.root.pid)
  const kept = entries.filter(
    (entry) => !(entry.startTime !== null && input.root.startTime > 0 && entry.startTime < input.root.startTime),
  )
  const owner = input.owner ?? (input.table.source === "electron-tree" ? "electron" : "server")
  const categorize = input.categorize ?? defaultCategory

  return {
    rows: kept.map((entry) => entryRow(entry, { at: input.at, source: input.table.source, owner, categorize })),
    unmeasured: [],
  }
}

/**
 * The row for one process the caller names explicitly — the target of a capture, which `tree` excludes because
 * its own provider normally owns it.
 *
 * A pid missing from the table is `unmeasured`, not a zero-byte process: the target may have exited, or the
 * table may not have been allowed to open it.
 */
export async function rootRow(input: {
  at: number
  pid: number
  table: ProcessTable
  owner?: Schema.Schema.Type<typeof Memory.Owner>
  categorize?: (entry: ProcessEntry) => Schema.Schema.Type<typeof Memory.Category>
}): Promise<ProviderOutput> {
  const subsystem = input.table.source === "electron-tree" ? "electron.processTree" : "server.processTree"
  if (!input.table.supported) {
    return { rows: [], unmeasured: [{ subsystem, reason: input.table.unsupportedReason ?? "process table unavailable" }] }
  }

  const entry = dedupe(await input.table.read()).find((candidate) => candidate.pid === input.pid)
  if (entry === undefined) return { rows: [], unmeasured: [{ subsystem, reason: `pid ${input.pid} is not in the process table` }] }

  const owner = input.owner ?? (input.table.source === "electron-tree" ? "electron" : "server")
  const categorize = input.categorize ?? defaultCategory
  return { rows: [entryRow(entry, { at: input.at, source: input.table.source, owner, categorize })], unmeasured: [] }
}

/**
 * One table entry as a contract row. A process without a creation time cannot be identified and a process
 * without a working set cannot be measured; both are reported unavailable with the table's reason attached.
 */
function entryRow(
  entry: ProcessEntry,
  input: {
    at: number
    source: ProcessTable["source"]
    owner: Schema.Schema.Type<typeof Memory.Owner>
    categorize: (entry: ProcessEntry) => Schema.Schema.Type<typeof Memory.Category>
  },
): Memory.Row {
  const detail =
    entry.startTime === null
      ? (entry.detail ?? "creation time unavailable; the process identity cannot be verified")
      : entry.workingSetBytes === null
        ? (entry.detail ?? "no footprint reported")
        : null

  return {
    id: `${input.source}:${entry.pid}:${entry.startTime ?? 0}`,
    owner: input.owner,
    category: input.categorize(entry),
    basis: "measured",
    source: input.source,
    identity: entry.startTime === null ? null : { pid: entry.pid, startTime: entry.startTime },
    measuredAt: input.at,
    footprintBytes: entry.workingSetBytes,
    privateBytes: entry.privateBytes,
    status: detail === null ? "measured" : "unavailable",
    detail,
  }
}

/**
 * Runs providers one at a time and turns a provider failure into an `unmeasured` entry, so one broken
 * source degrades its own segment instead of emptying the snapshot. Sequential on purpose: no polling and
 * no concurrent OS walks.
 */
export async function collect(input: { at: number; providers: ReadonlyArray<{ name: string; read: () => ProviderOutput | Promise<ProviderOutput> }> }): Promise<Schema.Schema.Type<typeof Memory.Snapshot>> {
  const rows: Memory.Row[] = []
  const unmeasured: Array<Schema.Schema.Type<typeof Memory.Unmeasured>> = []
  // One tree measurement per snapshot. Two providers that both walked a tree would describe the same scope from
  // different instants, and `Memory.Snapshot` carries one cross-check; the first established walk wins.
  let tree: Memory.Tree | null = null

  for (const provider of input.providers) {
    const output = await Promise.resolve()
      .then(() => provider.read())
      .catch((cause: unknown) => ({
        rows: [],
        unmeasured: [{ subsystem: provider.name, reason: cause instanceof Error ? cause.message : String(cause) }],
        tree: null,
      }))
    rows.push(...output.rows)
    unmeasured.push(...output.unmeasured)
    if (tree === null && output.tree !== undefined && output.tree !== null) tree = output.tree
  }

  return { at: input.at, rows, tree, unmeasured }
}

/**
 * Descendants of `rootPid` in an unordered process table, breadth-first over parent links. The root is
 * excluded and a parent cycle cannot loop forever.
 */
export function selectTree(entries: ReadonlyArray<ProcessEntry>, rootPid: number): ProcessEntry[] {
  const children = new Map<number, ProcessEntry[]>()
  for (const entry of entries) {
    const siblings = children.get(entry.parentPid)
    if (siblings === undefined) children.set(entry.parentPid, [entry])
    else siblings.push(entry)
  }

  const selected: ProcessEntry[] = []
  const seen = new Set<number>([rootPid])
  const queue = [rootPid]
  while (queue.length > 0) {
    for (const child of children.get(queue.shift() ?? rootPid) ?? []) {
      if (seen.has(child.pid)) continue
      seen.add(child.pid)
      selected.push(child)
      queue.push(child.pid)
    }
  }
  return selected.toSorted((left, right) => left.pid - right.pid)
}

// One entry per pid, keeping the newest creation time. A table that lists a process twice cannot make it
// count twice, and a reused pid resolves to the process that still exists rather than to table order. The
// contract still deduplicates by full identity for rows arriving from different providers.
function dedupe(entries: ReadonlyArray<ProcessEntry>) {
  const byPid = new Map<number, ProcessEntry>()
  for (const entry of entries) {
    const existing = byPid.get(entry.pid)
    if (existing === undefined || (entry.startTime ?? -1) > (existing.startTime ?? -1)) byPid.set(entry.pid, entry)
  }
  return [...byPid.values()].toSorted((left, right) => left.pid - right.pid)
}

function electronCategory(type: string): Schema.Schema.Type<typeof Memory.Category> {
  if (type === "Browser") return "electron.main"
  if (type === "GPU") return "electron.gpu"
  if (type === "Utility") return "electron.utility"
  if (type === "Tab" || type === "Renderer") return "electron.renderer"
  return "other"
}

const shellNames = /^(conhost|cmd|powershell|pwsh|bash|sh|zsh|fish|dash|wsl)(\.exe)?$/i
const ripgrepNames = /^rg(\.exe)?$/i
// The sidecar's own executable, in dev (`bun`) and in a packaged build (`opencode-cli`).
const bunNames = /^(bun|opencode-cli|opencode)(\.exe)?$/i

export function defaultCategory(entry: ProcessEntry): Schema.Schema.Type<typeof Memory.Category> {
  const name = entry.name.trim()
  if (bunNames.test(name)) return "server.bun"
  if (ripgrepNames.test(name)) return "server.ripgrep"
  if (shellNames.test(name)) return "server.shell"
  return "other"
}
