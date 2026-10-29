import { afterEach, expect, test } from "bun:test"
import { mkdtemp, rm } from "node:fs/promises"
import { tmpdir } from "node:os"
import path from "node:path"
import { Memory } from "@openbots/schema/memory"
import { MemoryManifest } from "@openbots/schema/memory-manifest"
import { MemoryProvider } from "@openbots/schema/memory-provider"
import { MemoryReport } from "@openbots/schema/memory-report"
import { capture, type CaptureOptions, type CaptureProvider } from "../src/memory/capture.js"
import { captureId, parseArgs, providersFor } from "../src/memory/capture-cli.js"

// WP-04 P1.04: mocked providers and a fake clock. No capture reads a real process, sleeps a real interval or
// touches a repository; only the output files are real, in a temporary directory.

const start = 1_700_000_000_000
const MiB = 1024 * 1024

const clock = () => {
  let current = start
  return {
    now: () => current,
    sleep: async (ms: number) => {
      current += ms
    },
    advance: (ms: number) => {
      current += ms
    },
  }
}

const directories: string[] = []
const scratch = async () => {
  const root = await mkdtemp(path.join(tmpdir(), "openbots-memory-"))
  directories.push(root)
  return root
}
afterEach(async () => {
  await Promise.all(directories.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

const row = (input: { at: number; pid: number; bytes: number; category?: Memory.Row["category"] }): Memory.Row => ({
  id: `server-tree:${input.pid}:${start - 60_000}`,
  owner: "server",
  category: input.category ?? "server.bun",
  basis: "measured",
  source: "server-tree",
  identity: { pid: input.pid, startTime: start - 60_000 },
  measuredAt: input.at,
  footprintBytes: input.bytes,
  privateBytes: null,
  status: "measured",
  detail: null,
})

const provider = (name: string, read: CaptureProvider["read"]): CaptureProvider => ({ name, read })

const fixed = (name: string, rows: () => Memory.Row[]) =>
  provider(name, () => {
    // `at` comes from the caller, so a fixture can stamp the sample instant without knowing the clock.
    return { rows: rows(), unmeasured: [] } satisfies MemoryProvider.ProviderOutput
  })

const environment = { os: "win32", arch: "x64", release: "10.0.26100", runtime: { bun: "1.4.4" }, totalPhysicalBytes: 16 * 1024 * MiB }
const git = { commit: "2e70336", branch: "main", dirty: true }

const run = async (input: Partial<CaptureOptions> & { providers: ReadonlyArray<CaptureProvider> }, clockAt = clock()) => {
  const root = await scratch()
  const directory = path.join(root, "capture-1")
  const { providers, ...rest } = input
  const result = await capture({
    captureId: "capture-1",
    directory,
    intervalMs: 25,
    durationMs: 100,
    environment,
    git,
    now: clockAt.now,
    sleep: clockAt.sleep,
    providers,
    ...rest,
  })
  return { result, directory, root, clock: clockAt }
}

test("a capture writes all four artifacts and a consistent manifest", async () => {
  let at = start
  const { result, directory } = await run({
    providers: [
      provider("server.self", () => {
        at += 1
        return { rows: [row({ at, pid: 100, bytes: 50 * MiB })], unmeasured: [] }
      }),
    ],
  })

  expect(result.status).toBe("complete")
  expect(result.stopped).toBe("duration")
  expect(result.completeness).toBe("complete")
  expect(result.totalAccountedBytes).toBe(50 * MiB)
  expect(result.artifacts.map((artifact) => artifact.name)).toEqual([
    "memory-timeline.jsonl",
    "summary.md",
    "memory.json",
    "manifest.json",
  ])

  const report = MemoryReport.parse(await Bun.file(path.join(directory, "memory.json")).text())
  const manifest = MemoryManifest.parse(await Bun.file(path.join(directory, "manifest.json")).text(), report)

  expect(manifest.status).toBe("complete")
  expect(manifest.stopped).toBe("duration")
  expect(manifest.providers).toEqual([{ name: "server.self", status: "collected", rowCount: 1, detail: null }])
  expect(report.totals.totalAccountedBytes).toBe(50 * MiB)
  expect(manifest.config.cadenceMs).toBe(25)
  expect(manifest.config.durationMs).toBe(100)
})

test("a provider's tree total reaches the report and the timeline as overlap", async () => {
  const { result, directory } = await run({
    providers: [
      fixed("server.self", () => [row({ at: start, pid: 100, bytes: 50 * MiB })]),
      provider("server.processTree", () => ({
        rows: [row({ at: start, pid: 101, bytes: 10 * MiB })],
        unmeasured: [],
        // The root row and this single walk describe the same subtree, so the cross-check is exactly satisfied.
        tree: { source: "server-tree" as const, measuredAt: start, footprintBytes: 60 * MiB },
      })),
    ],
  })

  expect(result.totalAccountedBytes).toBe(60 * MiB)
  expect(result.completeness).toBe("complete")

  const report = MemoryReport.parse(await Bun.file(path.join(directory, "memory.json")).text())

  expect(report.totals.treeFootprintBytes).toBe(60 * MiB)
  expect(report.totals.overlapBytes).toBe(0)
  expect(report.totals.treeConsistent).toBe(true)

  const lines = (await Bun.file(path.join(directory, "memory-timeline.jsonl")).text()).trim().split("\n")

  expect(lines.map((line) => JSON.parse(line).overlapBytes)).toEqual([0, 0, 0, 0])
  expect(await Bun.file(path.join(directory, "summary.md")).text()).toContain("overlap 0")
})

test("a 100 ms window at a 25 ms interval samples every interval", async () => {
  const { result, directory } = await run({ providers: [fixed("server.self", () => [row({ at: start, pid: 100, bytes: MiB })])] })

  const lines = (await Bun.file(path.join(directory, "memory-timeline.jsonl")).text()).trim().split("\n")
  // Samples land at 0, 25, 50 and 75 ms; the window closes at 100 ms rather than sampling its boundary.
  expect(lines).toHaveLength(4)
  expect(lines.map((line) => JSON.parse(line).i)).toEqual([0, 1, 2, 3])
  expect(lines.map((line) => JSON.parse(line).at)).toEqual([start, start + 25, start + 50, start + 75])
  expect(result.samples).toBe(4)

  // A zero-length window still takes exactly one sample.
  const single = await run({
    providers: [fixed("server.self", () => [row({ at: start, pid: 100, bytes: MiB })])],
    durationMs: 0,
  })
  expect(single.result.samples).toBe(1)
})

test("a timeout stops sampling, keeps what it measured and reports partial", async () => {
  const { result, directory } = await run({
    providers: [fixed("server.self", () => [row({ at: start, pid: 100, bytes: MiB })])],
    durationMs: 1_000,
    timeoutMs: 30,
  })

  expect(result.stopped).toBe("timeout")
  expect(result.status).toBe("partial")
  expect(result.samples).toBeLessThan(5)
  expect(result.totalAccountedBytes).toBe(MiB)
  expect(result.manifest.warnings.some((warning) => warning.startsWith("timed out"))).toBe(true)

  const report = MemoryReport.parse(await Bun.file(path.join(directory, "memory.json")).text())
  expect(report.totals.completeness).toBe("complete")
})

test("cancellation stops the window and marks the capture partial", async () => {
  const controller = new AbortController()
  let calls = 0
  const { result } = await run({
    signal: controller.signal,
    durationMs: 10_000,
    providers: [
      provider("server.self", () => {
        calls += 1
        if (calls === 3) controller.abort()
        return { rows: [row({ at: start, pid: 100, bytes: MiB })], unmeasured: [] }
      }),
    ],
  })

  expect(result.stopped).toBe("cancelled")
  expect(result.status).toBe("partial")
  expect(result.samples).toBe(3)
  expect(result.manifest.warnings.some((warning) => warning.startsWith("cancelled"))).toBe(true)
})

test("a failing provider keeps the other rows and is named in the manifest", async () => {
  const { result, directory } = await run({
    providers: [
      fixed("server.self", () => [row({ at: start, pid: 100, bytes: 40 * MiB })]),
      provider("electron.metrics", () => {
        throw new Error("getAppMetrics is unavailable in this process")
      }),
    ],
  })

  expect(result.report.totals.totalAccountedBytes).toBe(40 * MiB)
  expect(result.report.totals.unmeasured).toEqual([
    { subsystem: "electron.metrics", reason: "getAppMetrics is unavailable in this process" },
  ])
  expect(result.manifest.providers).toEqual([
    { name: "server.self", status: "collected", rowCount: 1, detail: null },
    { name: "electron.metrics", status: "failed", rowCount: 0, detail: "getAppMetrics is unavailable in this process" },
  ])
  expect(result.status).toBe("partial")

  const report = MemoryReport.parse(await Bun.file(path.join(directory, "memory.json")).text())
  expect(report.totals.unmeasured).toHaveLength(1)
})

test("an unsupported provider is recorded, never counted as zero", async () => {
  const { result, directory } = await run({
    providers: [
      fixed("server.self", () => [row({ at: start, pid: 100, bytes: MiB })]),
      { name: "process.tree", supported: false, reason: "process table is not implemented on darwin", read: () => ({ rows: [], unmeasured: [] }) },
    ],
  })

  expect(result.report.totals.totalAccountedBytes).toBe(MiB)
  expect(result.report.totals.unmeasured).toEqual([
    { subsystem: "process.tree", reason: "process table is not implemented on darwin" },
  ])
  expect(result.manifest.providers[1]).toEqual({
    name: "process.tree",
    status: "unsupported",
    rowCount: 0,
    detail: "process table is not implemented on darwin",
  })
  expect(result.status).toBe("partial")

  const summary = await Bun.file(path.join(directory, "summary.md")).text()
  expect(summary).toContain("Unmeasured subsystems:** process.tree: process table is not implemented on darwin")
  expect(summary).toContain("| process.tree | unsupported | 0 | process table is not implemented on darwin |")
})

test("a process that exits mid-capture disappears from the total instead of lingering", async () => {
  let samples = 0
  const { result, directory } = await run({
    providers: [
      provider("server.processTree", () => {
        samples += 1
        const rows = [row({ at: start, pid: 100, bytes: 40 * MiB })]
        // The child is present for the first two samples, then exits.
        if (samples <= 2) rows.push(row({ at: start, pid: 101, bytes: 10 * MiB }))
        return { rows, unmeasured: [] }
      }),
    ],
  })

  const lines = (await Bun.file(path.join(directory, "memory-timeline.jsonl")).text()).trim().split("\n").map((line) => JSON.parse(line))
  expect(lines[0].totalAccountedBytes).toBe(50 * MiB)
  expect(lines[1].totalAccountedBytes).toBe(50 * MiB)
  expect(lines[2].totalAccountedBytes).toBe(40 * MiB)
  expect(result.report.totals.totalAccountedBytes).toBe(40 * MiB)
  expect(result.report.totals.stale).toEqual([])
})

test("file sizes and hashes in the manifest describe the files on disk", async () => {
  const { result, directory } = await run({ providers: [fixed("server.self", () => [row({ at: start, pid: 100, bytes: MiB })])] })

  expect(result.manifest.artifacts.map((artifact) => artifact.name)).toEqual([
    "memory.json",
    "memory-timeline.jsonl",
    "summary.md",
  ])
  for (const artifact of result.manifest.artifacts) {
    const bytes = await Bun.file(path.join(directory, artifact.name)).bytes()
    expect(artifact.path).toBe(artifact.name)
    expect(artifact.bytes).toBe(bytes.byteLength)
    expect(artifact.sha256).toBe(new Bun.CryptoHasher("sha256").update(bytes).digest("hex"))
  }
  // The manifest is written last, so it cannot describe itself.
  expect(result.artifacts).toHaveLength(4)
  expect(result.manifest.artifacts.map((artifact) => artifact.name)).not.toContain("manifest.json")
})

test("the sample buffer is capped and the cap is recorded", async () => {
  const { result, directory } = await run({
    providers: [fixed("server.self", () => [row({ at: start, pid: 100, bytes: MiB })])],
    durationMs: 10_000,
    maxSamples: 3,
  })

  const lines = (await Bun.file(path.join(directory, "memory-timeline.jsonl")).text()).trim().split("\n")
  expect(lines).toHaveLength(3)
  expect(result.samples).toBe(3)
  expect(result.stopped).toBe("sample-cap")
  expect(result.status).toBe("partial")
  expect(result.manifest.warnings).toContain(`stopped after 3 samples at the 3-sample buffer cap`)
})

test("an existing capture directory is never overwritten", async () => {
  const root = await scratch()
  const directory = path.join(root, "taken")
  const options = {
    captureId: "taken",
    directory,
    intervalMs: 25,
    durationMs: 0,
    providers: [fixed("server.self", () => [row({ at: start, pid: 100, bytes: MiB })])],
    environment,
    git,
    now: clock().now,
    sleep: async () => {},
  }

  const first = await capture(options)
  const before = await Bun.file(path.join(directory, "memory.json")).text()

  await expect(capture({ ...options, providers: [fixed("server.self", () => [row({ at: start, pid: 100, bytes: 2 * MiB })])] })).rejects.toThrow()
  expect(await Bun.file(path.join(directory, "memory.json")).text()).toBe(before)
  expect(first.report.totals.totalAccountedBytes).toBe(MiB)
})

test("the CLI parses its options and rejects misuse", () => {
  const defaults = parseArgs([])
  expect(defaults.intervalMs).toBe(25)
  expect(defaults.durationMs).toBe(2_000)
  expect(defaults.maxSamples).toBe(512)
  expect(defaults.out).toBe(path.join("memory-captures"))

  expect(parseArgs(["--interval", "1000", "--duration=60000", "--out", "captures", "--pid", "42"])).toEqual({
    out: "captures",
    intervalMs: 1_000,
    durationMs: 60_000,
    timeoutMs: undefined,
    maxSamples: 512,
    staleAfterMs: undefined,
    pid: 42,
    electronMetrics: undefined,
  })

  expect(() => parseArgs(["--interval", "0"])).toThrow("--interval must be an integer >= 1")
  expect(() => parseArgs(["--duration", "-5"])).toThrow("--duration must be an integer >= 0")
  expect(() => parseArgs(["--nope", "1"])).toThrow("Unknown option --nope")
  expect(() => parseArgs(["--interval"])).toThrow("Option --interval needs a value")
  expect(() => parseArgs(["--help"])).toThrow("Usage:")
})

test("capture ids are unique and the Electron metrics file feeds the electron provider", async () => {
  expect(captureId()).not.toBe(captureId())
  expect(captureId()).toMatch(/^\d{8}-\d{6}-[0-9a-f]{6}$/)

  const root = await scratch()
  const file = path.join(root, "metrics.json")
  await Bun.write(
    file,
    JSON.stringify({ at: start, metrics: [{ pid: 10, type: "Browser", creationTime: start - 1_000, memory: { residentSet: 300_000, private: 200_000 } }] }),
  )

  const providers = await providersFor({ electronMetrics: file })
  expect(providers.map((entry) => entry.name)).toEqual(["electron.metrics", "server.self", "server.processTree"])

  const output = await providers[0]!.read()
  expect(output.rows[0]!.category).toBe("electron.main")
  expect(output.rows[0]!.footprintBytes).toBe(300_000 * 1024)
  expect(output.rows[0]!.measuredAt).toBe(start)

  // A malformed file is a provider failure, not a silent zero.
  await Bun.write(file, JSON.stringify({ metrics: [] }))
  await expect(Promise.resolve(providers[0]!.read())).rejects.toThrow(/must contain/)
})

test("an Electron metrics file owns the pids it reports, so the table does not add them again", async () => {
  const scratchRoot = await scratch()
  const file = path.join(scratchRoot, "metrics.json")
  const metric = { pid: process.pid, type: "Browser", creationTime: start - 1_000, memory: { residentSet: 1_000 } }

  await Bun.write(file, JSON.stringify({ at: start, metrics: [metric] }))

  const providers = await providersFor({ pid: process.pid, electronMetrics: file })

  expect(providers.map((entry) => entry.name)).toEqual(["electron.metrics", "process.root", "process.tree"])

  // The file already measured this process, so the table's own root row would be a second identity for it.
  expect((await providers[1]!.read()).rows).toEqual([])
  expect((await providers[0]!.read()).rows.map((row) => row.identity?.pid)).toEqual([process.pid])
})
