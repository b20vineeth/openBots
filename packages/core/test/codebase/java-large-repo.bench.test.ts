import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { CodeIndex } from "@openbots/core/code-index"
import { RepositoryOverview } from "@openbots/core/codebase/overview"
import { Database } from "@openbots/core/database/database"
import { Watcher } from "@openbots/core/filesystem/watcher"
import { ProjectSchema } from "@openbots/core/project/schema"
import { ProjectTable } from "@openbots/core/project/sql"
import { WorktreeTable } from "@openbots/core/worktree/sql"
import { AbsolutePath } from "@openbots/core/schema"
import { tmpdir } from "../fixture/tmpdir"

/**
 * Large-repository acceptance, opt-in because it writes and parses thousands of files.
 *
 * `OPENBOTS_BENCH=1 bun test --conditions=solid test/codebase/java-large-repo.bench.test.ts`
 *
 * It measures the production repository walk and the production SQLite symbol index; nothing here
 * is mocked. The numbers are printed as one JSON line so the audit report can quote them verbatim.
 */

const SIZE = Number(process.env.OPENBOTS_BENCH_FILES ?? 2_000)
const enabled = process.env.OPENBOTS_BENCH === "1"

const source = (index: number) =>
  [
    `package com.example.app${index % 50};`,
    `public class Service${index} {`,
    `  public String find(String id) { return "value:" + id; }`,
    `  public String save(String id) { return find(id); }`,
    `}`,
    "",
  ].join("\n")

async function withIndex<A>(body: (input: { root: string; index: CodeIndex.Interface; db: Database.Interface["db"] }) => Effect.Effect<A, unknown>) {
  await using temporary = await tmpdir("openbots-java-large-")
  // The index's own SQL access is what is measured; an in-memory database keeps the benchmark
  // independent of the host's remaining disk space and of sidecar cleanup.
  const configured = Database.configured({ path: ":memory:" })
  const layer = AppNodeBuilder.build(LayerNode.group([CodeIndex.node, configured]), [
    Database.node.replace(configured),
    Watcher.node.replace(Layer.succeed(Watcher.Service, Watcher.Service.of({ subscribe: () => Effect.die("no watcher") }))),
  ])
  return Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const index = yield* CodeIndex.Service
        const database = yield* Database.Service
        return yield* body({ root: temporary.path, index, db: database.db })
      }).pipe(Effect.provide(layer)),
    ),
  )
}

describe("large Java repository", () => {
  test.skipIf(!enabled)(`walks and indexes ${SIZE} Java files with incremental refresh`, async () => {
    await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "repository")
        const sources = path.join(directory, "src", "main", "java", "com", "example")
        yield* Effect.promise(() => fs.mkdir(sources, { recursive: true }))
        yield* Effect.promise(() =>
          Promise.all(
            Array.from({ length: SIZE }, (_, index) =>
              fs.writeFile(path.join(sources, `Service${index}.java`), source(index)),
            ),
          ),
        )

        const discoveryStart = Date.now()
        const overview = yield* Effect.sync(() => RepositoryOverview.analyze({ root: directory }))
        const discoveryMs = Date.now() - discoveryStart
        expect(overview.truncated).toBe(false)

        const absolute = AbsolutePath.make(directory)
        const projectID = ProjectSchema.ID.make("java-large")
        yield* db
          .insert(ProjectTable)
          .values({ id: projectID, worktree: absolute, sandboxes: [] })
          .run()
          .pipe(Effect.orDie)
        yield* db
          .insert(WorktreeTable)
          .values({ project_id: projectID, directory: absolute })
          .run()
          .pipe(Effect.orDie)

        const coldStart = Date.now()
        const cold = yield* index.indexProject({ projectID, directory: absolute })
        const coldMs = Date.now() - coldStart
        expect(cold.filesIndexed).toBe(SIZE)

        const lookupStart = Date.now()
        const symbols = yield* index.findSymbols({ projectID, directory: absolute, query: "Service1999" })
        const lookupMs = Date.now() - lookupStart
        expect(symbols.some((symbol) => symbol.name === "Service1999")).toBe(true)

        const writeStart = Date.now()
        yield* Effect.promise(() =>
          Promise.all(
            Array.from({ length: 20 }, (_, index) =>
              fs.appendFile(path.join(sources, `Service${index}.java`), "// changed\n"),
            ),
          ),
        )
        const incremental = yield* index.indexProject({ projectID, directory: absolute })
        const incrementalMs = Date.now() - writeStart

        const deleteStart = Date.now()
        yield* Effect.promise(() =>
          Promise.all(Array.from({ length: 10 }, (_, index) => fs.rm(path.join(sources, `Service${index}.java`)))),
        )
        const deleted = yield* index.indexProject({ projectID, directory: absolute })
        const deleteMs = Date.now() - deleteStart

        const renameStart = Date.now()
        yield* Effect.promise(() =>
          Promise.all(
            Array.from({ length: 5 }, (_, index) =>
              fs.rename(
                path.join(sources, `Service${index + 10}.java`),
                path.join(sources, `Renamed${index + 10}.java`),
              ),
            ),
          ),
        )
        const renamed = yield* index.indexProject({ projectID, directory: absolute })
        const renameMs = Date.now() - renameStart

        const afterDelete = yield* index.getIndexStatus({ projectID, directory: absolute })
        const heap = process.memoryUsage().heapUsed
        console.log(
          `[java-large] ${JSON.stringify({
            files: SIZE,
            discoveryMs,
            coldIndexMs: coldMs,
            incremental20Ms: incrementalMs,
            incrementalFiles: incremental.filesIndexed,
            delete10Ms: deleteMs,
            deleteFiles: deleted.filesIndexed,
            rename5Ms: renameMs,
            renameFiles: renamed.filesIndexed,
            lookupMs,
            indexedFiles: afterDelete.files,
            heapUsedMiB: Math.round(heap / 1024 / 1024),
          })}`,
        )
        expect(afterDelete.files).toBe(SIZE - 10)
      }),
    )
  }, 600_000)
})
