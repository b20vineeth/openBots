/**
 * Measures the code index against synthetic small, medium, and large projects
 * plus this repository's own source tree. Every number is produced by this run:
 * warm-up passes are discarded, measured passes are repeated, and the report
 * carries median, p95, minimum, and maximum latencies next to the environment.
 *
 * Run with `bun run benchmark:code-index` from `packages/core`. It writes
 * `benchmark-code-index.json` and `benchmark-code-index.md` in that directory.
 */
import fs from "node:fs/promises"
import os from "node:os"
import path from "node:path"
import { Effect, Layer, PubSub, Stream } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { CodeIndex } from "@openbots/core/code-index"
import { CodeParser } from "@openbots/core/parser/code"
import { Database } from "@openbots/core/database/database"
import { Watcher } from "@openbots/core/filesystem/watcher"
import { ProjectSchema } from "@openbots/core/project/schema"
import { ProjectTable } from "@openbots/core/project/sql"
import { WorktreeTable } from "@openbots/core/worktree/sql"
import { AbsolutePath } from "@openbots/core/schema"

const packageDirectory = path.resolve(import.meta.dirname, "..")
const repository = path.join(packageDirectory, "src")
const runs = 3

type Stat = { readonly median: number; readonly p95: number; readonly min: number; readonly max: number }
type Sample = {
  readonly files: number
  readonly filesIndexed: number
  readonly symbols: number
  readonly coldMilliseconds: number
  readonly warmMilliseconds: number
  readonly incrementalMilliseconds: number
  readonly searchMilliseconds: number
  readonly referenceMilliseconds: number
  readonly databaseBytes: number
  readonly rssBytes: number
}

const java = (index: number) => `package bench;

import java.util.List;

@RestController
public class Service${index} {
  @GetMapping("/items/${index}")
  public List<String> list() {
    return List.of();
  }
}
`

const typescript = (index: number) => `import { readFile } from "node:fs/promises"

export interface Model${index} {
  id: string
}

export class Store${index} {
  async load(id: string) {
    return readFile(id, "utf8")
  }
}
`

const python = (index: number) => `import json
from pathlib import Path


class Parser${index}:
    def load(self, path):
        return Path(path)
`

const content = [java, typescript, python]

async function generate(root: string, files: number) {
  for (let index = 0; index < files; index++) {
    const file = path.join(root, `module-${Math.floor(index / 20)}`, `file${index}.${["java", "ts", "py"][index % 3]}`)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, content[index % content.length]!(index))
  }
  // One importer makes cross-file reference lookup a real resolved query.
  await fs.writeFile(
    path.join(root, "consumer.ts"),
    `import { Store1 } from "./module-0/file1"

export async function useStore(store: Store1) {
  return store.load("id")
}
`,
  )
  return root
}

const watcher = () => {
  const pubsub = Effect.runSync(PubSub.unbounded<Watcher.Update>())
  return Watcher.Service.of({ subscribe: () => Effect.succeed(Stream.fromPubSub(pubsub)) })
}

async function measure(input: {
  readonly directory: string
  readonly database: string
  readonly label: string
  readonly query: string
  readonly reference: string
  readonly target: string
}): Promise<Sample> {
  await fs.rm(input.database, { force: true })
  const configured = Database.configured({ path: input.database })
  const layer = AppNodeBuilder.build(LayerNode.group([CodeIndex.node, configured]), [
    Database.node.replace(configured),
    Watcher.node.replace(Layer.succeed(Watcher.Service, watcher())),
  ])
  const sample = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const index = yield* CodeIndex.Service
        const db = (yield* Database.Service).db
        const projectID = ProjectSchema.ID.make(`bench-${input.label}`)
        const scope = { projectID, directory: AbsolutePath.make(input.directory) }
        yield* db
          .insert(ProjectTable)
          .values({ id: projectID, worktree: AbsolutePath.make(input.directory), sandboxes: [] })
          .run()
          .pipe(Effect.orDie)
        yield* db
          .insert(WorktreeTable)
          .values({ project_id: projectID, directory: AbsolutePath.make(input.directory) })
          .run()
          .pipe(Effect.orDie)

        const coldStarted = performance.now()
        const cold = yield* index.indexProject(scope)
        const coldMilliseconds = performance.now() - coldStarted

        const warmStarted = performance.now()
        yield* index.indexProject(scope)
        const warmMilliseconds = performance.now() - warmStarted

        const incrementalStarted = performance.now()
        yield* index.indexFile({ ...scope, filePath: input.target, force: true })
        const incrementalMilliseconds = performance.now() - incrementalStarted

        const searches = 50
        const searchStarted = performance.now()
        for (let attempt = 0; attempt < searches; attempt++)
          yield* index.findSymbols({ ...scope, query: input.query, limit: 50 })
        const searchMilliseconds = (performance.now() - searchStarted) / searches

        const lookups = 20
        const referenceStarted = performance.now()
        for (let attempt = 0; attempt < lookups; attempt++)
          yield* index.findReferences({ ...scope, name: input.reference, limit: 50 })
        const referenceMilliseconds = (performance.now() - referenceStarted) / lookups

        const status = yield* index.getIndexStatus(scope)
        return {
          files: status.files,
          filesIndexed: cold.filesIndexed,
          symbols: status.symbols,
          coldMilliseconds,
          warmMilliseconds,
          incrementalMilliseconds,
          searchMilliseconds,
          referenceMilliseconds,
          databaseBytes: 0,
          rssBytes: process.memoryUsage().rss,
        }
      }).pipe(Effect.provide(layer)),
    ),
  )
  return { ...sample, databaseBytes: (await fs.stat(input.database)).size }
}

function statistics(values: readonly number[]): Stat {
  const sorted = [...values].sort((left, right) => left - right)
  const at = (quantile: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.ceil(quantile * sorted.length) - 1))]!
  return {
    median: at(0.5),
    p95: at(0.95),
    min: sorted[0]!,
    max: sorted[sorted.length - 1]!,
  }
}

type Fixture = {
  readonly label: string
  readonly kind: "repository" | "synthetic"
  readonly directory: string
  readonly query: string
  readonly reference: string
  readonly target: string
}

async function measureFixture(fixture: Fixture) {
  const database = path.join(os.tmpdir(), `openbots-bench-${fixture.label}-${process.pid}.sqlite`)
  // A warm-up pass primes the filesystem cache and the grammar runtime, then is
  // discarded so measured passes reflect steady-state behavior.
  await measure({ ...fixture, database })
  const samples: Sample[] = []
  for (let run = 0; run < runs; run++) samples.push(await measure({ ...fixture, database }))
  const metric = (key: keyof Sample) => statistics(samples.map((sample) => sample[key]))
  return {
    label: fixture.label,
    kind: fixture.kind,
    files: samples[0]!.files,
    filesIndexed: samples[0]!.filesIndexed,
    symbols: samples[0]!.symbols,
    runs: samples.length,
    cold: metric("coldMilliseconds"),
    warm: metric("warmMilliseconds"),
    incremental: metric("incrementalMilliseconds"),
    search: metric("searchMilliseconds"),
    references: metric("referenceMilliseconds"),
    databaseBytes: metric("databaseBytes"),
    peakRssBytes: Math.max(...samples.map((sample) => sample.rssBytes)),
  }
}

const baseline: Record<string, Partial<Record<"cold" | "incremental" | "references" | "search" | "warm", number>>> = {
  // Single-run medians recorded on 2026-11-05, before repeated-run statistics.
  small: { cold: 158, warm: 18, incremental: 8.9, search: 2.9 },
  medium: { cold: 1820, warm: 374, incremental: 9.7, search: 5.4 },
  large: { cold: 8250, warm: 1450, incremental: 7.5, search: 9.3 },
  repository: { cold: 10100, warm: 389, incremental: 33, search: 13.3 },
}
const regressionThreshold = 1.25

function regressions(rows: Awaited<ReturnType<typeof measureFixture>>[]) {
  return rows.flatMap((row) => {
    const expected = baseline[row.label]
    if (expected === undefined) return []
    return (["cold", "warm", "incremental", "search", "references"] as const).flatMap((metric) => {
      const previous = expected[metric]
      if (previous === undefined) return []
      const ratio = row[metric].median / previous
      return ratio > regressionThreshold ? [{ label: row.label, metric, previous, current: row[metric].median, ratio }] : []
    })
  })
}

const round = (value: number) => Math.round(value * 10) / 10

function markdown(report: {
  environment: Record<string, unknown>
  grammarMilliseconds: number
  rows: Awaited<ReturnType<typeof measureFixture>>[]
  regressions: ReturnType<typeof regressions>
}) {
  const lines = [
    "# Code index benchmark",
    "",
    `Generated ${new Date().toISOString()} by \`bun run benchmark:code-index\` from \`packages/core\`.`,
    "Warm-up passes are discarded; each row aggregates three measured runs.",
    "",
    "## Environment",
    "",
    ...Object.entries(report.environment).map(([key, value]) => `- ${key}: ${String(value)}`),
    `- grammar initialization: ${round(report.grammarMilliseconds)} ms`,
    "",
    "## Latency (milliseconds)",
    "",
    "| Fixture | Kind | Files | Symbols | Cold median / p95 | Warm median / p95 | Incremental median / p95 | Search median / p95 | References median / p95 | Database KB |",
    "| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |",
    ...report.rows.map(
      (row) =>
        `| ${row.label} | ${row.kind} | ${row.files} | ${row.symbols} | ${round(row.cold.median)} / ${round(row.cold.p95)} | ${round(row.warm.median)} / ${round(row.warm.p95)} | ${round(row.incremental.median)} / ${round(row.incremental.p95)} | ${round(row.search.median)} / ${round(row.search.p95)} | ${round(row.references.median)} / ${round(row.references.p95)} | ${Math.round(row.databaseBytes.median / 1024)} |`,
    ),
    "",
    "## Range (milliseconds)",
    "",
    "| Fixture | Cold min-max | Warm min-max | Incremental min-max | Search min-max | References min-max |",
    "| --- | --- | --- | --- | --- | --- |",
    ...report.rows.map(
      (row) =>
        `| ${row.label} | ${round(row.cold.min)}-${round(row.cold.max)} | ${round(row.warm.min)}-${round(row.warm.max)} | ${round(row.incremental.min)}-${round(row.incremental.max)} | ${round(row.search.min)}-${round(row.search.max)} | ${round(row.references.min)}-${round(row.references.max)} |`,
    ),
    "",
    "## Regressions",
    "",
    report.regressions.length === 0
      ? `No metric exceeded the documented baseline by ${Math.round((regressionThreshold - 1) * 100)}%.`
      : report.regressions
          .map(
            (item) =>
              `- ${item.label} ${item.metric}: ${round(item.current)} ms vs baseline ${item.previous} ms (${round(item.ratio * 100)}%)`,
          )
          .join("\n"),
    "",
    "Baseline values are the single-run medians documented on 2026-11-05. Run on an idle machine: absolute values are not comparable across hardware, but a regression larger than the threshold warrants investigation.",
  ]
  return lines.join("\n")
}

async function main() {
  const parsersStarted = performance.now()
  await Effect.runPromise(CodeParser.initialize())
  for (const language of CodeParser.supportedLanguages) await Effect.runPromise(CodeParser.loadGrammar(language))
  const grammarMilliseconds = performance.now() - parsersStarted

  const root = await fs.mkdtemp(path.join(os.tmpdir(), "openbots-bench-src-"))
  const fixtures: Fixture[] = []
  for (const [label, files] of [
    ["small", 25],
    ["medium", 500],
    ["large", 2_000],
  ] as const) {
    fixtures.push({
      label,
      kind: "synthetic",
      directory: await generate(path.join(root, label), files),
      query: "Service",
      reference: "Store1.load",
      target: "module-0/file0.java",
    })
  }
  fixtures.push({
    label: "repository",
    kind: "repository",
    directory: repository,
    query: "Session",
    reference: "Session.prompt",
    target: "parser/code.ts",
  })

  const rows = []
  for (const fixture of fixtures) rows.push(await measureFixture(fixture))
  const report = {
    environment: {
      platform: process.platform,
      arch: process.arch,
      os: `${os.type()} ${os.release()}`,
      bun: Bun.version,
      node: process.versions.node,
      cpu: os.cpus()[0]?.model,
      cores: os.cpus().length,
      totalMemoryBytes: os.totalmem(),
      repository: "openbots packages/core/src",
      runs,
    },
    grammarMilliseconds,
    rows,
    regressions: regressions(rows),
  }

  await Bun.write(path.join(packageDirectory, "benchmark-code-index.json"), JSON.stringify(report, null, 2))
  await Bun.write(path.join(packageDirectory, "benchmark-code-index.md"), markdown(report))
  console.log(markdown(report))
  console.log(`\nJSON: ${path.join(packageDirectory, "benchmark-code-index.json")}`)
  await Effect.runPromise(CodeParser.dispose())
  await fs.rm(root, { recursive: true, force: true })
}

await main()
