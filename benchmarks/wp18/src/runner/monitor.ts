import { $ } from "bun"
import { RunnerError } from "./types.ts"

/**
 * Process-tree resource sampling.
 *
 * Windows exposes no cheap per-process counters from Node, so sampling runs
 * inside PowerShell. Spawning a fresh `powershell.exe` per sample cost ~866 ms
 * wall and ~727 ms CPU each on the reference machine: at a 1000 ms interval the
 * sampler was busy for essentially the whole run, in a process that competes
 * with the agent it is measuring. One long-lived helper answering the same CIM
 * query costs ~57 ms CPU per sample after a ~0.7 s start-up, so the interval is
 * a real sampling cadence rather than a floor on how fast one query can finish.
 *
 * Measurement units differ by platform: Windows sums `WorkingSetSize`, which
 * counts shared pages once per process, while POSIX sums `ps` RSS (KiB), which
 * counts them once per page. Neither is private memory, and the Windows figure
 * of a process tree reads higher for the same workload.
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

/** `KernelModeTime`/`UserModeTime` are 100 ns units, `WorkingSetSize` is bytes. */
const WINDOWS_QUERY =
  "Get-CimInstance Win32_Process | Select-Object ProcessId,ParentProcessId,WorkingSetSize,KernelModeTime,UserModeTime"

/**
 * Answers one request line per sample and exits on EOF, so a closed stdin is
 * the whole shutdown protocol. `Console.Out` flushes per line; each reply is a
 * single compressed JSON line, which keeps framing out of the protocol.
 */
const WINDOWS_SAMPLER = [
  "$ErrorActionPreference = 'Continue'",
  "while ($true) {",
  "  $request = [Console]::In.ReadLine()",
  "  if ($null -eq $request) { break }",
  `  $rows = @(${WINDOWS_QUERY})`,
  "  [Console]::Out.WriteLine((ConvertTo-Json -InputObject $rows -Compress))",
  "}",
].join("\n")

export async function readProcessTable(): Promise<ProcessRow[]> {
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
  const byPid = new Map<number, ProcessRow>()
  const byParent = new Map<number, number[]>()
  for (const row of table) {
    byPid.set(row.pid, row)
    const siblings = byParent.get(row.ppid) ?? []
    siblings.push(row.pid)
    byParent.set(row.ppid, siblings)
  }
  // A pid is counted once even when it is reachable twice: recycled parent
  // links can produce cycles, and summing only `children` would double count.
  const seen = new Set<number>()
  const queue = [rootPid]
  let rss = 0
  let cpu = 0
  let processes = 0
  while (queue.length > 0) {
    const pid = queue.shift()
    if (pid === undefined || seen.has(pid)) continue
    seen.add(pid)
    const row = byPid.get(pid)
    if (row) {
      rss += row.rss
      cpu += row.cpu_ms
      processes++
    }
    for (const child of byParent.get(pid) ?? []) queue.push(child)
  }
  return { rss_bytes: rss, cpu_ms: cpu, processes }
}

/**
 * One warm PowerShell process, sampled on demand. Requests are serialized
 * because a single stdout channel carries one reply per request; a reply that
 * never arrives fails the sampler rather than blocking the run that owns it.
 */
class WindowsSampler {
  private readonly child: Bun.Subprocess<"pipe", "pipe", "pipe">
  private queue: Promise<unknown> = Promise.resolve()
  private buffer = ""
  private reply: { resolve: (rows: ProcessRow[]) => void; reject: (error: Error) => void } | null = null
  private failure: string | null = null

  constructor() {
    this.child = Bun.spawn(["powershell", "-NoProfile", "-NonInteractive", "-Command", WINDOWS_SAMPLER], {
      stdin: "pipe",
      stdout: "pipe",
      stderr: "pipe",
      windowsHide: true,
    })
    void this.pump()
    void this.drainErrors()
  }

  get alive() {
    return this.failure === null && this.child.exitCode === null
  }

  request(timeoutMs: number): Promise<ProcessRow[]> {
    const next = this.queue.then(() => this.send(timeoutMs))
    this.queue = next.catch(() => {})
    return next
  }

  private async send(timeoutMs: number): Promise<ProcessRow[]> {
    if (!this.alive) throw new RunnerError("monitor_unavailable", this.failure ?? "sampler is not running")
    const reply = new Promise<ProcessRow[]>((resolve, reject) => {
      this.reply = { resolve, reject }
    })
    const timer = setTimeout(() => this.fail(`sampler did not answer within ${timeoutMs} ms`), timeoutMs)
    try {
      this.child.stdin.write("sample\n")
      await this.child.stdin.flush()
      return await reply
    } finally {
      clearTimeout(timer)
      this.reply = null
    }
  }

  async close() {
    this.failure ??= "closed"
    if (this.child.exitCode !== null) return
    try {
      await this.child.stdin.end()
    } catch {
      // The helper may already be gone; killing below is the real cleanup.
    }
    const stuck = await Promise.race([
      this.child.exited.then(() => false),
      Bun.sleep(1000).then(() => true),
    ])
    if (stuck) this.child.kill()
  }

  private async pump() {
    const reader = this.child.stdout.getReader()
    const decoder = new TextDecoder()
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      this.buffer += decoder.decode(value, { stream: true })
      let index = this.buffer.indexOf("\n")
      while (index >= 0) {
        const line = this.buffer.slice(0, index).trim()
        this.buffer = this.buffer.slice(index + 1)
        if (line) this.settle(line)
        index = this.buffer.indexOf("\n")
      }
    }
    this.fail(`sampler exited${this.child.exitCode === null ? "" : ` with code ${this.child.exitCode}`}`)
  }

  private async drainErrors() {
    const text = await new Response(this.child.stderr).text().catch(() => "")
    const message = text.trim().split("\n")[0]?.slice(0, 200)
    if (message) this.fail(`sampler error: ${message}`)
  }

  private settle(line: string) {
    if (this.reply === null) return
    const reply = this.reply
    this.reply = null
    try {
      reply.resolve(parseWindows(JSON.parse(line)))
    } catch (error) {
      reply.reject(new RunnerError("monitor_unavailable", `unreadable sampler output: ${String(error).slice(0, 120)}`))
    }
  }

  private fail(reason: string) {
    this.failure ??= reason
    const reply = this.reply
    this.reply = null
    reply?.reject(new RunnerError("monitor_unavailable", this.failure))
  }
}

export class ResourceMonitor {
  private readonly intervalMs: number
  private readonly sampleTimeoutMs: number
  private readonly rootPid: number | (() => number | null) | null
  private readonly inProcess: boolean
  private readonly samples: Sample[] = []
  private readonly notes: string[] = []
  private sampler: WindowsSampler | null = null
  private timer: ReturnType<typeof setInterval> | null = null
  private pending: Promise<void> | null = null
  private startedAt = 0
  private cpuAtStart: { user: number; system: number } | null = null
  private failure: string | null = null
  private stopped = false

  constructor(options: {
    rootPid: number | (() => number | null) | null
    intervalMs?: number
    inProcess?: boolean
    sampleTimeoutMs?: number
  }) {
    this.rootPid = options.rootPid
    this.inProcess = options.inProcess ?? options.rootPid === null
    this.intervalMs = options.intervalMs ?? DEFAULT_INTERVAL
    // A wedged helper must not hold a run open longer than a few intervals.
    this.sampleTimeoutMs = options.sampleTimeoutMs ?? Math.max(10_000, this.intervalMs * 5)
    if (this.inProcess) {
      this.notes.push("In-process agent: RSS is the runner process, not a child tree")
      this.notes.push("CPU is unavailable in-process because spawned children are not attributed")
    }
    if (process.platform === "win32" && !this.inProcess) {
      this.notes.push("Windows tree memory sums per-process working sets, which counts shared pages")
    }
  }

  start() {
    this.startedAt = performance.now()
    if (this.inProcess) this.cpuAtStart = process.cpuUsage()
    if (process.platform === "win32" && !this.inProcess) {
      try {
        this.sampler = new WindowsSampler()
      } catch (error) {
        this.failure = error instanceof Error ? error.message : String(error)
        this.notes.push(`sampling unavailable: ${this.failure}`)
      }
    }
    this.timer = setInterval(() => void this.tick(), this.intervalMs)
    void this.tick()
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
    // A sampler that could not be started is already noted by `start`. A helper
    // that dies later leaves this null and is reported by the request below.
    if (this.failure !== null) return
    const pid = typeof this.rootPid === "function" ? this.rootPid() : this.rootPid
    if (pid === null) return
    try {
      const table = this.sampler ? await this.sampler.request(this.sampleTimeoutMs) : await readProcessTable()
      const totals = treeTotals(table, pid)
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
    if (this.stopped) return this.summary()
    this.stopped = true
    this.clear()
    if (this.pending !== null) await this.pending
    // One last sample catches a short-lived spike at exit.
    if (!this.inProcess && this.failure === null) await this.sample()
    if (this.sampler) {
      await this.sampler.close()
      this.sampler = null
    }
    return this.summary()
  }

  private tick() {
    // Sampling is sequential: a slow reply delays the next sample instead of
    // starting a second process enumeration beside it.
    if (this.pending !== null) return
    this.pending = this.sample().finally(() => {
      this.pending = null
    })
  }

  private summary(): ResourceSummary {
    const usable = this.samples.filter((sample) => sample.rss_bytes > 0)
    const method: ResourceSummary["method"] = this.inProcess
      ? "in-process"
      : this.samples.length === 0
        ? "unavailable"
        : "process-tree"
    return {
      method,
      interval_ms: this.intervalMs,
      samples: [...this.samples],
      peak_tree_rss_bytes:
        usable.length === 0 ? null : usable.reduce((peak, sample) => Math.max(peak, sample.rss_bytes), 0),
      cpu_ms:
        this.inProcess || this.samples.length === 0
          ? null
          : this.samples.reduce((peak, sample) => Math.max(peak, sample.cpu_ms), 0),
      notes: [...this.notes],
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
