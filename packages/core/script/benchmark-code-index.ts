/**
 * Measures the code index against synthetic small, medium, and large projects
 * plus this repository's own source tree. Every reported number is produced by
 * this run; nothing is hard-coded.
 *
 * Run with `bun run benchmark:code-index` from `packages/core`.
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

type Measurement = {
  readonly files: number
  readonly filesIndexed: number
  readonly symbols: number
  readonly coldMilliseconds: number
  readonly warmMilliseconds: number
  readonly incrementalMilliseconds: number
  readonly searchMilliseconds: number
  readonly databaseBytes: number
}

const repository = path.resolve(import.meta.dirname, "../src")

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
  readonly target: string
}): Promise<Measurement> {
  const configured = Database.configured({ path: input.database })
  const layer = AppNodeBuilder.build(LayerNode.group([CodeIndex.node, configured]), [
    Database.node.replace(configured),
    Watcher.node.replace(Layer.succeed(Watcher.Service, watcher())),
  ])
  return Effect.runPromise(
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

        const searches = 100
        const searchStarted = performance.now()
        for (let attempt = 0; attempt < searches; attempt++)
          yield* index.findSymbols({ ...scope, query: input.query, limit: 50 })
        const searchMilliseconds = (performance.now() - searchStarted) / searches

        const status = yield* index.getIndexStatus(scope)
        return {
          files: status.files,
          filesIndexed: cold.filesIndexed,
          symbols: status.symbols,
          coldMilliseconds,
          warmMilliseconds,
          incrementalMilliseconds,
          searchMilliseconds,
          databaseBytes: 0,
        }
      }).pipe(Effect.provide(layer)),
    ),
  ).then(async (result) => ({ ...result, databaseBytes: (await fs.stat(input.database)).size }))
}

async function main() {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "openbots-bench-"))
  const parsersStarted = performance.now()
  await Effect.runPromise(CodeParser.initialize())
  for (const language of CodeParser.supportedLanguages) await Effect.runPromise(CodeParser.loadGrammar(language))
  const grammarMilliseconds = performance.now() - parsersStarted

  const rows: (Measurement & { label: string })[] = []
  for (const [label, files] of [
    ["small", 25],
    ["medium", 500],
    ["large", 2_000],
  ] as const) {
    const directory = await generate(path.join(root, label), files)
    rows.push({
      label,
      ...(await measure({
        directory,
        database: path.join(root, `${label}.sqlite`),
        label,
        query: "Service",
        target: "module-0/file0.java",
      })),
    })
  }
  rows.push({
    label: "repository",
    ...(await measure({
      directory: repository,
      database: path.join(root, "repository.sqlite"),
      label: "repository",
      query: "Session",
      target: "parser/code.ts",
    })),
  })

  console.log(
    JSON.stringify(
      {
        environment: {
          platform: process.platform,
          arch: process.arch,
          bun: Bun.version,
          node: process.versions.node,
          cpu: os.cpus()[0]?.model,
          cores: os.cpus().length,
          totalMemoryBytes: os.totalmem(),
          grammarMilliseconds,
          peakRssBytes: process.memoryUsage().rss,
          peakHeapBytes: process.memoryUsage().heapUsed,
        },
        rows,
      },
      null,
      2,
    ),
  )
  await Effect.runPromise(CodeParser.dispose())
  await fs.rm(root, { recursive: true, force: true })
}

await main()
