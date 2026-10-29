import os from "node:os"
import path from "node:path"
import { MemoryProvider } from "@openbots/schema/memory-provider"
import { processTable } from "@openbots/util/process-table"
import { capture, DEFAULT_DURATION_MS, DEFAULT_INTERVAL_MS, DEFAULT_MAX_SAMPLES, type CaptureProvider } from "./capture.js"

// WP-04 P1.04: the command-line front end. Everything here is wiring — argv, the real providers, the host
// facts and the output directory. The sampling itself lives in `capture.ts` and is tested without any of this.

export type ParsedArgs = {
  readonly out: string
  readonly intervalMs: number
  readonly durationMs: number
  readonly timeoutMs?: number
  readonly maxSamples: number
  readonly staleAfterMs?: number
  /** Capture another process tree instead of this process; used for the Electron app. */
  readonly pid?: number
  /** A `{ at, metrics }` file written from Electron's `app.getAppMetrics()`. */
  readonly electronMetrics?: string
}

const usage = `Usage: bun run packages/core/script/capture-memory.ts [options]

On-demand memory capture. Measured, not enforced: nothing is limited, killed or monitored afterwards.

  --out <dir>              Parent directory for the capture (default: memory-captures)
  --interval <ms>          Sampling interval (default: ${DEFAULT_INTERVAL_MS})
  --duration <ms>          Sampling window (default: ${DEFAULT_DURATION_MS})
  --timeout <ms>           Hard limit for the whole capture (default: window + one interval)
  --max-samples <count>    Buffer cap; sampling stops there (default: ${DEFAULT_MAX_SAMPLES})
  --stale-after <ms>       Age at which a row is stale (default: 500)
  --pid <pid>              Measure this process and its descendants instead of this process
  --electron-metrics <f>   JSON file: { "at": <epoch ms>, "metrics": [ ...app.getAppMetrics() ] }
  -h, --help               Show this text`;

/** Parses the CLI arguments. Throws a plain Error with the usage text when something is unknown or invalid. */
export function parseArgs(argv: ReadonlyArray<string>): ParsedArgs {
  const values = new Map<string, string>()
  for (let index = 0; index < argv.length; index++) {
    const argument = argv[index]
    if (argument === undefined) continue
    if (argument === "-h" || argument === "--help") {
      values.set("help", "")
      continue
    }
    if (!argument.startsWith("--")) throw new Error(`Unexpected argument ${argument}\n\n${usage}`)
    const [flag, inline] = argument.slice(2).split("=", 2)
    if (flag === undefined) throw new Error(`Empty option\n\n${usage}`)
    const value = inline ?? argv[++index]
    if (value === undefined) throw new Error(`Option --${flag} needs a value\n\n${usage}`)
    values.set(flag, value)
  }
  if (values.has("help")) throw new HelpRequested()

  const known = ["out", "interval", "duration", "timeout", "max-samples", "stale-after", "pid", "electron-metrics"]
  for (const flag of values.keys()) {
    if (!known.includes(flag)) throw new Error(`Unknown option --${flag}\n\n${usage}`)
  }

  const number = (flag: string, fallback: number | undefined, minimum: number): number | undefined => {
    const raw = values.get(flag)
    if (raw === undefined) return fallback
    const parsed = Number(raw)
    if (!Number.isInteger(parsed) || parsed < minimum) throw new Error(`--${flag} must be an integer >= ${minimum}, got ${raw}`)
    return parsed
  }

  const intervalMs = number("interval", DEFAULT_INTERVAL_MS, 1)!
  const durationMs = number("duration", DEFAULT_DURATION_MS, 0)!
  return {
    out: values.get("out") ?? path.join("memory-captures"),
    intervalMs,
    durationMs,
    timeoutMs: number("timeout", undefined, 1),
    maxSamples: number("max-samples", DEFAULT_MAX_SAMPLES, 1)!,
    staleAfterMs: number("stale-after", undefined, 0),
    pid: number("pid", undefined, 1),
    electronMetrics: values.get("electron-metrics"),
  }
}

export class HelpRequested extends Error {
  constructor() {
    super(usage)
    this.name = "HelpRequested"
  }
}

/**
 * The provider set for one capture.
 *
 * Without `--pid` this measures the running process (`server.self`) and its descendants. With `--pid` it
 * measures that process (`process.root`) and its descendants — which is how an Electron app is captured from
 * outside. `--electron-metrics` adds Electron's own per-process rows, whose timestamp comes from the file so
 * stale numbers cannot masquerade as fresh ones.
 */
export async function providersFor(input: { pid?: number; electronMetrics?: string }): Promise<CaptureProvider[]> {
  const table = processTable({ source: "server-tree" })
  const tableUnsupported = table.supported
    ? undefined
    : { supported: false as const, reason: table.unsupportedReason ?? "process table unavailable" }

  // Parsed per sample, not cached: the probe that writes the file may still be refreshing it. A failure stays
  // inside the provider that needed it, so the capture degrades instead of aborting.
  const readElectronFile = async () => {
    const file = input.electronMetrics
    if (file === undefined) throw new Error("no Electron metrics file was provided")
    const payload = (await Bun.file(file).json()) as { at?: unknown; metrics?: unknown }
    if (typeof payload.at !== "number" || !Array.isArray(payload.metrics))
      throw new Error(`${file} must contain { "at": <epoch ms>, "metrics": [ ... ] }`)
    return { at: payload.at, metrics: payload.metrics as ReadonlyArray<MemoryProvider.ElectronMetric> }
  }

  /** Pids the metrics file already owns, or none when it cannot be read — its own provider reports that failure. */
  const ownedByMetrics = async () => {
    if (input.electronMetrics === undefined) return undefined
    return readElectronFile().then(
      (payload) => new Set(payload.metrics.map((metric) => metric.pid)),
      () => undefined,
    )
  }

  const providers: CaptureProvider[] = []

  if (input.electronMetrics !== undefined)
    providers.push({
      name: "electron.metrics",
      read: async () => {
        const payload = await readElectronFile()
        // The file's own timestamp, so rows older than the staleness window are excluded and listed.
        return MemoryProvider.electronRows({ at: payload.at, metrics: payload.metrics })
      },
    })

  if (input.pid === undefined) {
    providers.push(
      {
        name: "server.self",
        ...tableUnsupported,
        read: async () => {
          const self = (await table.read()).find((entry) => entry.pid === process.pid && entry.startTime !== null)
          if (self?.startTime === undefined || self.startTime === null)
            throw new Error("this process is not in the process table; its start time cannot be verified")
          return MemoryProvider.selfRow({ at: Date.now(), pid: process.pid, startTime: self.startTime, usage: process.memoryUsage() })
        },
      },
      {
        name: "server.processTree",
        ...tableUnsupported,
        read: async () => {
          const self = (await table.read()).find((entry) => entry.pid === process.pid)
          // `walk` returns the descendants as rows and the whole subtree as one aggregate, so the capture's
          // `overlapBytes` comes from the same read as the rows it is compared with.
          return MemoryProvider.walk({
            at: Date.now(),
            rootPid: process.pid,
            startTime: self?.startTime ?? 0,
            table,
          })
        },
      },
    )
    return providers
  }

  const target = input.pid
  providers.push(
    {
      name: "process.root",
      ...tableUnsupported,
      read: async () => {
        // One process, one owner: when the metrics file already measured the target, its row stands and the table
        // does not add a second identity for the same process.
        if ((await ownedByMetrics())?.has(target) === true) return { rows: [], unmeasured: [] }
        return MemoryProvider.rootRow({ at: Date.now(), pid: target, table })
      },
    },
    {
      name: "process.tree",
      ...tableUnsupported,
      read: async () => {
        const root = (await table.read()).find((entry) => entry.pid === target)
        const owned = await ownedByMetrics()
        return MemoryProvider.walk({
          at: Date.now(),
          rootPid: target,
          startTime: root?.startTime ?? 0,
          table,
          // The file's rows stay in the tree total; only their duplicate row is suppressed.
          omit: owned === undefined ? undefined : (entry) => owned.has(entry.pid),
        })
      },
    },
  )
  return providers
}

/** Host facts for the artifact. Values the platform does not report become null, never zero. */
export function environment(): {
  os: string
  arch: string
  release: string
  runtime: { bun?: string; node?: string; electron?: string }
  totalPhysicalBytes: number | null
} {
  const total = os.totalmem()
  return {
    os: process.platform,
    arch: process.arch,
    release: os.release(),
    runtime: {
      ...(process.versions.bun === undefined ? {} : { bun: process.versions.bun }),
      ...(process.versions.node === undefined ? {} : { node: process.versions.node }),
      ...(process.versions.electron === undefined ? {} : { electron: process.versions.electron }),
    },
    totalPhysicalBytes: Number.isFinite(total) && total > 0 ? Math.round(total) : null,
  }
}

/** Repository facts, or nulls outside a repository. Read-only; no git command mutates anything. */
export function git(): { commit: string | null; branch: string | null; dirty: boolean | null } {
  const run = (args: string[]) => {
    const result = Bun.spawnSync(["git", ...args], { stdout: "pipe", stderr: "ignore" })
    return result.exitCode === 0 ? result.stdout.toString().trim() : null
  }
  const commit = run(["rev-parse", "HEAD"])
  if (commit === null) return { commit: null, branch: null, dirty: null }
  const status = run(["status", "--porcelain"])
  return {
    commit,
    branch: run(["branch", "--show-current"]) || null,
    dirty: status === null ? null : status.length > 0,
  }
}

/** A directory name that sorts chronologically and cannot collide within a millisecond. */
export function captureId(at = new Date()): string {
  const pad = (value: number) => String(value).padStart(2, "0")
  const stamp = `${at.getFullYear()}${pad(at.getMonth() + 1)}${pad(at.getDate())}-${pad(at.getHours())}${pad(at.getMinutes())}${pad(at.getSeconds())}`
  return `${stamp}-${crypto.randomUUID().slice(0, 6)}`
}

/**
 * Runs the CLI. Returns the process exit code: 0 for a completed window, 1 for a partial or failed capture,
 * 2 for bad arguments. A capture never throws past this point, so a failed run still leaves what it measured.
 */
export async function main(argv: ReadonlyArray<string>, cwd = process.cwd()): Promise<number> {
  let options: ParsedArgs
  try {
    options = parseArgs(argv)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    console.error(message)
    return error instanceof HelpRequested ? 0 : 2
  }

  const controller = new AbortController()
  const interrupt = () => controller.abort()
  process.once("SIGINT", interrupt)

  const id = captureId()
  const directory = path.resolve(cwd, options.out, id)
  const startedAt = Date.now()
  try {
    const result = await capture({
      captureId: id,
      directory,
      intervalMs: options.intervalMs,
      durationMs: options.durationMs,
      timeoutMs: options.timeoutMs,
      maxSamples: options.maxSamples,
      staleAfterMs: options.staleAfterMs,
      providers: await providersFor({ pid: options.pid, electronMetrics: options.electronMetrics }),
      environment: environment(),
      git: git(),
      signal: controller.signal,
    })
    // Samples are taken per provider; the wall time above is the CLI's own, so the two cannot disagree.
    console.log(`capture ${id}: ${result.status} (${result.stopped}) in ${Date.now() - startedAt} ms`)
    console.log(`  ${result.samples} sample(s), ${result.completeness}, ${(result.totalAccountedBytes / 1048576).toFixed(1)} MiB accounted`)
    console.log(`  ${directory}`)
    for (const artifact of result.artifacts) console.log(`  ${artifact.name}  ${artifact.bytes} B  ${artifact.sha256.slice(0, 12)}…`)
    return result.status === "complete" ? 0 : 1
  } catch (error) {
    console.error(`capture ${id} failed: ${error instanceof Error ? error.message : String(error)}`)
    return 1
  } finally {
    process.off("SIGINT", interrupt)
  }
}
