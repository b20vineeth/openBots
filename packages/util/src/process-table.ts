// WP-04 P1.02: read-only process table. One OS walk returns every process with its parent, creation time
// and resident/private bytes; callers decide when to read it (there is no timer or background sampling in
// this module).
//
// Windows uses Toolhelp32 for the enumeration and psapi for the memory counters, the same kernel32 route
// `core/src/pty/pty.bun.ts` already uses. The libraries load on first read, so importing this module costs
// nothing and non-Windows runtimes never touch FFI.
export type ProcessTableEntry = {
  readonly pid: number
  readonly parentPid: number
  readonly name: string
  /** Process creation time in epoch milliseconds, or null when the handle could not be opened. */
  readonly startTime: number | null
  readonly workingSetBytes: number | null
  /** Committed private bytes (PagefileUsage); Windows' private-commit counter. */
  readonly privateBytes: number | null
  /** Why a value is missing, e.g. "access denied". Never a substitute number. */
  readonly detail: string | null
}

// Structurally the `MemoryProvider.ProcessTable` of `@openbots/schema`, restated here because `util` does not
// depend on `schema`. The `source` names which tree the caller is measuring.
export type ProcessTable = {
  readonly source: "electron-tree" | "server-tree"
  readonly supported: boolean
  readonly unsupportedReason?: string
  readonly read: () => Promise<ReadonlyArray<ProcessTableEntry>> | ReadonlyArray<ProcessTableEntry>
}

const ENTRY_SIZE = 568
const PID_OFFSET = 8
const PARENT_OFFSET = 32
const NAME_OFFSET = 44
const SNAPSHOT_PROCESS = 0x2
// PROCESS_QUERY_INFORMATION | PROCESS_VM_READ: the access GetProcessMemoryInfo requires.
const PROCESS_ACCESS = 0x0410
const MEMORY_COUNTERS_SIZE = 72
const WORKING_SET_OFFSET = 16
const PRIVATE_OFFSET = 56
// FILETIME counts 100 ns ticks from 1601-01-01; this shifts them onto the Unix epoch in milliseconds.
const FILETIME_EPOCH_OFFSET_MS = 11_644_473_600_000

type Libraries = Awaited<ReturnType<typeof open>>
type Symbols = Libraries["kernel32"]["symbols"]

let libraries: ReturnType<typeof open> | undefined

const open = async () => {
  // Built at runtime so workerd bundlers do not try to resolve a Bun-only builtin that this Windows
  // path never reaches in a Worker; the SDK pack verification rejects statically imported Bun builtins.
  const bunOnly = ["bun", "ffi"].join(":")
  const { dlopen } = await import(bunOnly)
  return {
    kernel32: dlopen("kernel32.dll", {
      CreateToolhelp32Snapshot: { args: ["u32", "u32"], returns: "ptr" },
      Process32FirstW: { args: ["ptr", "ptr"], returns: "i32" },
      Process32NextW: { args: ["ptr", "ptr"], returns: "i32" },
      OpenProcess: { args: ["u32", "i32", "u32"], returns: "ptr" },
      GetProcessTimes: { args: ["ptr", "ptr", "ptr", "ptr", "ptr"], returns: "i32" },
      CloseHandle: { args: ["ptr"], returns: "i32" },
    }),
    psapi: dlopen("psapi.dll", {
      GetProcessMemoryInfo: { args: ["ptr", "ptr", "u32"], returns: "i32" },
    }),
  }
}

export function processTable(input: { source: ProcessTable["source"] }): ProcessTable {
  if (process.platform !== "win32")
    return {
      source: input.source,
      supported: false,
      unsupportedReason: `process table is not implemented on ${process.platform}`,
      read: () => [],
    }
  return {
    source: input.source,
    supported: true,
    read: async () => {
      libraries ??= open()
      return readWindows(await libraries)
    },
  }
}

function readWindows({ kernel32, psapi }: Libraries): ProcessTableEntry[] {
  const symbols = kernel32.symbols
  const snapshot = symbols.CreateToolhelp32Snapshot(SNAPSHOT_PROCESS, 0)
  if (!snapshot) throw new Error("CreateToolhelp32Snapshot failed; the process table is unavailable")

  const entries: ProcessTableEntry[] = []
  const entry = Buffer.alloc(ENTRY_SIZE)
  const created = Buffer.alloc(8)
  const exited = Buffer.alloc(8)
  const kernel = Buffer.alloc(8)
  const user = Buffer.alloc(8)
  const counters = Buffer.alloc(MEMORY_COUNTERS_SIZE)

  // dwSize must be set before every call, not just the first.
  entry.writeUInt32LE(ENTRY_SIZE, 0)
  let present = symbols.Process32FirstW(snapshot, entry) !== 0
  while (present) {
    const pid = entry.readUInt32LE(PID_OFFSET)
    const parentPid = entry.readUInt32LE(PARENT_OFFSET)
    const name = decodeName(entry)
    const handle = symbols.OpenProcess(PROCESS_ACCESS, 0, pid)

    if (!handle) {
      entries.push({ pid, parentPid, name, startTime: null, workingSetBytes: null, privateBytes: null, detail: "access denied" })
    } else {
      try {
        entries.push({ pid, parentPid, name, ...measure(symbols, psapi.symbols.GetProcessMemoryInfo, handle, created, exited, kernel, user, counters) })
      } finally {
        symbols.CloseHandle(handle)
      }
    }

    entry.writeUInt32LE(ENTRY_SIZE, 0)
    present = symbols.Process32NextW(snapshot, entry) !== 0
  }
  symbols.CloseHandle(snapshot)
  return entries
}

function measure(
  symbols: Symbols,
  memoryCounters: Libraries["psapi"]["symbols"]["GetProcessMemoryInfo"],
  handle: Parameters<Symbols["CloseHandle"]>[0],
  created: Buffer,
  exited: Buffer,
  kernel: Buffer,
  user: Buffer,
  counters: Buffer,
): Pick<ProcessTableEntry, "startTime" | "workingSetBytes" | "privateBytes" | "detail"> {
  const startTime =
    symbols.GetProcessTimes(handle, created, exited, kernel, user) === 0
      ? null
      : Number(created.readBigUInt64LE(0) / 10_000n) - FILETIME_EPOCH_OFFSET_MS
  if (startTime === null)
    return { startTime: null, workingSetBytes: null, privateBytes: null, detail: "GetProcessTimes failed" }
  if (memoryCounters(handle, counters, MEMORY_COUNTERS_SIZE) === 0)
    return { startTime, workingSetBytes: null, privateBytes: null, detail: "GetProcessMemoryInfo failed" }
  return {
    startTime,
    workingSetBytes: Number(counters.readBigUInt64LE(WORKING_SET_OFFSET)),
    privateBytes: Number(counters.readBigUInt64LE(PRIVATE_OFFSET)),
    detail: null,
  }
}

function decodeName(entry: Buffer) {
  const decoded = new TextDecoder("utf-16le").decode(entry.subarray(NAME_OFFSET, ENTRY_SIZE))
  const end = decoded.indexOf("\0")
  return end === -1 ? decoded : decoded.slice(0, end)
}
