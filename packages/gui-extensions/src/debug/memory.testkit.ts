import { Memory } from "@openbots/schema/memory"
import { MemoryReport } from "@openbots/schema/memory-report"
import type { MemoryCopy } from "./memory-page"
import type { MemoryReading } from "./memory-view"

// Fixtures for the memory page tests only. Nothing in the app imports this module.

export const MIB = 1_048_576

export const AT = 1_760_000_000_000

export const memoryCopy: MemoryCopy = {
  title: "Memory",
  description: "What this app's processes use, measured when you ask.",
  summaryTitle: "Memory usage",
  totalLabel: "Total measured",
  processesLabel: "Processes",
  processCount: (count) => (count === 1 ? "1 process" : `${count} processes`),
  unmeasuredLabel: "Not counted",
  statusLabel: "Status",
  measuredAtLabel: "Measured at",
  durationLabel: "measured in",
  estimatedLabel: "reserved",
  measuring: "Measuring…",
  refresh: "Refresh",
  complete: "Complete",
  partial: "Partial",
  unknown: "Unknown",
  processesTitle: "Processes",
  columnProcess: "Process",
  columnSource: "Source",
  columnMemory: "Memory",
  columnStatus: "Status",
  measured: "Measured",
  stale: "Stale",
  staleUnknown: "age unknown",
  unavailable: "Unavailable",
  unsupported: "Unsupported",
  failedRow: "Failed",
  notCounted: "Not counted",
  groupsTitle: "By source",
  family: { electron: "Electron", server: "Bun and child processes", other: "Other measured" },
  noticesTitle: "Warnings",
  unmeasured: "Unmeasured",
  warning: "Warning",
  emptyTitle: "No processes measured",
  emptyDetail: "The snapshot returned no process rows. Refresh to measure again.",
  errorTitle: "Could not measure memory",
  unavailableTitle: "Memory measurements are unavailable",
  unavailableDetail: "Measuring runs in the desktop app's main process, which this window cannot reach.",
  categories: {
    "electron.main": "Electron main",
    "electron.gpu": "Electron GPU",
    "electron.utility": "Electron utility",
    "electron.renderer": "Electron renderer",
    "browser.view": "Web view",
    "server.bun": "Bun server",
    "server.ripgrep": "ripgrep",
    "server.shell": "Shell",
    "server.pty": "Terminal",
    "server.mcp": "MCP server",
    "server.index": "Index",
    "agent.session": "Agent session",
    "lsp.server": "Language server",
    other: "Other",
  },
}

export function row(input: {
  id: string
  category: Memory.Row["category"]
  source?: Memory.Row["source"]
  pid?: number
  bytes?: number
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
    identity: input.identity === false ? null : { pid: input.pid ?? 100, startTime: 5_000 },
    measuredAt: AT,
    footprintBytes: input.bytes ?? 0,
    privateBytes: null,
    status: input.status ?? "measured",
    detail: input.detail ?? null,
  }
}

/** A reading reconciled by the production reporting contract, so a fixture cannot invent its own totals. */
export function reading(
  rows: Memory.Row[],
  input: { unmeasured?: Memory.Unmeasured[]; warnings?: string[] } = {},
): MemoryReading {
  const report = MemoryReport.build({
    captureId: "wp-04-p2-02",
    at: AT,
    environment: { os: "win32", arch: "x64", runtime: {}, totalPhysicalBytes: null },
    git: { commit: null, branch: null, dirty: null },
    snapshot: { at: AT, rows, tree: null, unmeasured: input.unmeasured ?? [] },
    warnings: input.warnings ?? [],
  })

  return { at: AT, rows: report.snapshot.rows, totals: report.totals, warnings: report.warnings, durationMs: 17 }
}

export function twoProcesses(input: { electron?: number } = {}): MemoryReading {
  return reading([
    row({ id: "electron-metrics:100:5000", category: "electron.main", bytes: input.electron ?? 120 * MIB }),
    row({ id: "server-tree:200:5000", category: "server.bun", pid: 200, source: "server-tree", bytes: 80 * MIB }),
  ])
}

/** Lets a resolved promise reach the DOM, since Solid applies a signal update in the same microtask. */
export function settle() {
  return new Promise((resolve) => setTimeout(resolve, 0))
}

export function deferred<Value>() {
  let settle: ((value: Value) => void) | undefined
  let fail: ((cause: unknown) => void) | undefined

  const promise = new Promise<Value>((resolve, reject) => {
    settle = resolve
    fail = reject
  })

  return {
    promise,
    resolve(value: Value) {
      settle?.(value)
    },
    reject(cause: unknown) {
      fail?.(cause)
    },
  }
}
