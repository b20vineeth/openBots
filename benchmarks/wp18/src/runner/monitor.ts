import { $ } from "bun"
import { RunnerError } from "./types.ts"

/**
 * Process-tree resource sampling.
 *
 * Windows exposes no cheap per-process counters from Node, so the sampler shells
 * out to CIM once per interval (~0.8 s on the validation host). That is why the
 * default interval differs by platform and why the interval is recorded in the
 * result: peak memory is only as good as the sampling density.
 */

export type ProcessRow = { pid: number; ppid: number; rss: number; cpu_ms: number }

export type Sample = { at_ms: number; rss_bytes: number; cpu_ms: number; processes: number }

export type ResourceSummary = {
  method: "process-tree" | "in-process" | "unavailable"
  interval_ms: number
  samples: Sample[]
  peak_tree_rss_bytes: number | null
  cpu_ms: number | null
  notes: string[]
}

const DEFAULT_INTERVAL = process.platform === "win32" ? 1000 : 250

export async function readProcessTable(): Promise<ProcessRow[]> {
  if (process.platform === "win32") {
    const script =
      "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime | ConvertTo-Json -Compress"
    const result = await $`powershell -NoProfile -NonInteractive -Command ${script}`.nothrow().quiet()
    if (result.exitCode !== 0) {
      throw new RunnerError("monitor_unavailable", `process enumeration failed: ${result.stderr.toString().slice(0, 200)}`)
    }
    return parseWindows(JSON.parse(result.stdout.toString().trim() || "[]"))
  }
  const result = await $`ps -eo pid=,ppid=,rss=,times=`.nothrow().quiet()
  if (result.exitCode !== 0) {
    throw new RunnerError("monitor_unavailable", "ps is not available")
  }
  return parsePosix(result.stdout.toString())
}

function parseWindows(raw: unknown): ProcessRow[] {
  const rows = Array.isArray(raw) ? raw : [raw]
  return rows.flatMap((entry) => {
    if (typeof entry !== "object" || entry === null) return []
    const record = entry as Record<string, unknown>
    const pid = Number(record.ProcessId)
    const ppid = Number(record.ParentProcessId)
    const rss = Number(record.WorkingSetSize)
    // 100 ns units, kernel + user.
    const cpu = (Number(record.KernelModeTime ?? 0) + Number(record.UserModeTime ?? 0)) / 10_000
    if (!Number.isFinite(pid)) return []
    return [{ pid, ppid: Number.isFinite(ppid) ? ppid : 0, rss: Number.isFinite(rss) ? rss : 0, cpu_ms: Math.round(cpu) }]
  })
}

function parsePosix(stdout: string): ProcessRow[] {
  return stdout
    .split("\n")
    .map((line) => line.trim().split(/\s+/))
    .flatMap((cells) => {
      const pid = Number(cells[0])
      const ppid = Number(cells[1])
      const rssKb = Number(cells[2])
      const cpu = Number(cells[3])
      if (!Number.isFinite(pid)) return []
      return [
        {
          pid,
          ppid: Number.isFinite(ppid) ? ppid : 0,
          // ps reports RSS in KiB.
          rss: Number.isFinite(rssKb) ? rssKb * 1024 : 0,
          cpu_ms: Number.isFinite(cpu) ? Math.round(cpu * 1000) : 0,
        },
      ]
    })
}

/** Sum a process tree, following parent links from `rootPid`. */
export function treeTotals(table: ProcessRow[], rootPid: number) {
  const byParent = new Map<number, ProcessRow[]>()
  for (const row of table) {
    const siblings = byParent.get(row.ppid) ?? []
    siblings.push(row)
    byParent.set(row.ppid, siblings)
  }
  const seen = new Set<number>()
  const queue = [rootPid]
  let rss = 0
  let cpu = 0
  let processes = 0
  while (queue.length > 0) {
    const pid = queue.shift()
    if (pid === undefined || seen.has(pid)) continue
    seen.add(pid)
    const row = table.find((entry) => entry.pid === pid)
    if (row) {
      rss += row.rss
      cpu += row.cpu_ms
      processes++
    }
    for (const child of byParent.get(pid) ?? []) queue.push(child.pid)
  }
  return { rss_bytes: rss, cpu_ms: cpu, processes }
}

export class ResourceMonitor {
  private readonly intervalMs: number
  private readonly rootPid: number | (() => number | null) | null
  private readonly inProcess: boolean
  private readonly samples: Sample[] = []
  private readonly notes: string[] = []
  private timer: ReturnType<typeof setInterval> | null = null
  private startedAt = 0
  private cpuAtStart: { user: number; system: number } | null = null
  private failure: string | null = null

  constructor(options: { rootPid: number | (() => number | null) | null; intervalMs?: number; inProcess?: boolean }) {
    this.rootPid = options.rootPid
    this.inProcess = options.inProcess ?? options.rootPid === null
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL
    if (process.platform === "win32" && !this.inProcess) {
      this.notes.push("Windows sampling shells out to CIM; each sample costs about 0.8 s")
    }
    if (this.inProcess) {
      this.notes.push("In-process agent: RSS is the runner process, not a child tree")
      this.notes.push("CPU is unavailable in-process because spawned children are not attributed")
    }
  }

  start() {
    this.startedAt = performance.now()
    if (this.inProcess) this.cpuAtStart = process.cpuUsage()
    this.timer = setInterval(() => void this.sample(), this.intervalMs)
    void this.sample()
  }

  async sample() {
    if (this.inProcess) {
      this.samples.push({
        at_ms: Math.round(performance.now() - this.startedAt),
        rss_bytes: process.memoryUsage().rss,
        cpu_ms: this.inProcessCpu(),
        processes: 1,
      })
      return
    }
    const pid = typeof this.rootPid === "function" ? this.rootPid() : this.rootPid
    if (pid === null) return
    try {
      const totals = treeTotals(await readProcessTable(), pid)
      this.samples.push({
        at_ms: Math.round(performance.now() - this.startedAt),
        rss_bytes: totals.rss_bytes,
        cpu_ms: totals.cpu_ms,
        processes: totals.processes,
      })
    } catch (failure) {
      this.failure = failure instanceof Error ? failure.message : String(failure)
      this.notes.push(`sampling stopped: ${this.failure}`)
      this.clear()
    }
  }

  async stop(): Promise<ResourceSummary> {
    this.clear()
    const pid = typeof this.rootPid === "function" ? this.rootPid() : this.rootPid
    if (!this.inProcess && pid !== null) {
      // One last sample catches a short-lived spike at exit.
      await this.sample()
    }
    const usable = this.samples.filter((sample) => sample.rss_bytes > 0)
    const method: ResourceSummary["method"] = this.inProcess
      ? "in-process"
      : this.samples.length === 0
        ? "unavailable"
        : "process-tree"
    return {
      method,
      interval_ms: this.intervalMs,
      samples: this.samples,
      peak_tree_rss_bytes: usable.length === 0 ? null : Math.max(...usable.map((sample) => sample.rss_bytes)),
      cpu_ms:
        this.inProcess || this.samples.length === 0 ? null : Math.max(...this.samples.map((sample) => sample.cpu_ms)),
      notes: this.notes,
    }
  }

  private inProcessCpu() {
    if (!this.cpuAtStart) return 0
    const usage = process.cpuUsage(this.cpuAtStart)
    return Math.round((usage.user + usage.system) / 1000)
  }

  private clear() {
    if (this.timer !== null) clearInterval(this.timer)
    this.timer = null
  }
}
