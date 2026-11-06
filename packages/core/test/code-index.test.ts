import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { eq, sql } from "drizzle-orm"
import { Deferred, Effect, Layer, PubSub, Stream, type Scope } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { CodeIndex } from "@openbots/core/code-index"
import { CodeIndexSchema } from "@openbots/core/code-index/schema"
import { CodeIndexMetadataTable, CodeSymbolTable } from "@openbots/core/code-index/sql"
import { Database } from "@openbots/core/database/database"
import { Watcher } from "@openbots/core/filesystem/watcher"
import { ProjectSchema } from "@openbots/core/project/schema"
import { ProjectTable } from "@openbots/core/project/sql"
import { WorktreeTable } from "@openbots/core/worktree/sql"
import { AbsolutePath } from "@openbots/core/schema"
import { tmpdir } from "./fixture/tmpdir"

type Context = {
  readonly root: string
  readonly index: CodeIndex.Interface
  readonly db: Database.Interface["db"]
  readonly emit: (update: Watcher.Update) => Effect.Effect<void>
}

const makeWatcher = () => {
  const pubsub = Effect.runSync(PubSub.unbounded<Watcher.Update>())
  return {
    service: Watcher.Service.of({ subscribe: () => Effect.succeed(Stream.fromPubSub(pubsub)) }),
    emit: (update: Watcher.Update) => Effect.sync(() => PubSub.publishUnsafe(pubsub, update)),
  }
}

async function withIndex<A>(body: (context: Context) => Effect.Effect<A, unknown, Scope.Scope>): Promise<A> {
  await using tmp = await tmpdir("openbots-code-index-")
  const watcher = makeWatcher()
  // The configured database is both a root (so the test can seed rows through
  // it) and the replacement the index resolves its own dependency to.
  const configured = Database.configured({ path: path.join(tmp.path, "index.sqlite") })
  const layer = AppNodeBuilder.build(LayerNode.group([CodeIndex.node, configured]), [
    Database.node.replace(configured),
    Watcher.node.replace(Layer.succeed(Watcher.Service, watcher.service)),
  ])
  const result = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const index = yield* CodeIndex.Service
        const database = yield* Database.Service
        return yield* body({ root: tmp.path, index, db: database.db, emit: watcher.emit })
      }).pipe(Effect.provide(layer)),
    ),
  )
  return result
}

const write = (file: string, content: string) =>
  Effect.promise(async () => {
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, content)
  })

const remove = (file: string) => Effect.promise(() => fs.rm(file, { force: true }))

const move = (from: string, to: string) =>
  Effect.promise(async () => {
    await fs.mkdir(path.dirname(to), { recursive: true })
    await fs.rename(from, to)
  })

const setup = (root: string, name: string, files: Record<string, string>) =>
  Effect.gen(function* () {
    const directory = path.join(root, name)
    yield* Effect.promise(() => fs.mkdir(directory, { recursive: true }))
    for (const [relative, content] of Object.entries(files)) yield* write(path.join(directory, relative), content)
    return AbsolutePath.make(directory)
  })

const seed = (db: Database.Interface["db"], id: string, directory: string) =>
  Effect.gen(function* () {
    const projectID = ProjectSchema.ID.make(id)
    yield* db
      .insert(ProjectTable)
      .values({ id: projectID, worktree: AbsolutePath.make(directory), sandboxes: [] })
      .run()
      .pipe(Effect.orDie)
    yield* db
      .insert(WorktreeTable)
      .values({ project_id: projectID, directory: AbsolutePath.make(directory) })
      .run()
      .pipe(Effect.orDie)
    return projectID
  })

const sample = {
  "src/a.ts": "export function alpha() {}\nexport class Beta {}\n",
  "src/b.py": "def beta():\n    pass\n",
  "lib/c.go": "package lib\n\nfunc Gamma() {}\n",
}

const sleep = (milliseconds: number) => Effect.sleep(milliseconds)

describe("CodeIndex", () => {
  test("indexes a cold project and answers symbol queries", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "cold", sample)
        const projectID = yield* seed(db, "cold", directory)
        const summary = yield* index.indexProject({ projectID, directory })
        const status = yield* index.getIndexStatus({ projectID, directory })
        const alpha = yield* index.findSymbols({ projectID, directory, query: "alpha" })
        const classes = yield* index.findSymbols({ projectID, directory, kind: "class" })
        return { summary, status, alpha, classes }
      }),
    )
    expect(result.summary.filesIndexed).toBe(3)
    expect(result.summary.symbols).toBe(5)
    expect(result.status.status).toBe("ready")
    expect(result.status.indexed).toBe(true)
    expect(result.status.files).toBe(3)
    expect(result.status.symbols).toBe(5)
    expect(result.alpha).toHaveLength(1)
    expect(result.alpha[0]).toMatchObject({
      name: "alpha",
      filePath: "src/a.ts",
      kind: "function",
      line: 1,
    })
    expect(result.alpha[0]?.id).toBe("typescript:src/a.ts#alpha")
    expect(result.classes.map((symbol) => symbol.name)).toEqual(["Beta"])
  })

  test("reuses a warm index without reparsing unchanged files", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "warm", sample)
        const projectID = yield* seed(db, "warm", directory)
        const first = yield* index.indexProject({ projectID, directory })
        const second = yield* index.indexProject({ projectID, directory })
        return { first, second }
      }),
    )
    expect(result.first.filesIndexed).toBe(3)
    expect(result.second.filesIndexed).toBe(0)
    expect(result.second.filesSkipped).toBe(3)
  })

  test("reindexes one modified file and drops its stale symbols", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "modified", sample)
        const projectID = yield* seed(db, "modified", directory)
        yield* index.indexProject({ projectID, directory })
        yield* write(path.join(directory, "src/a.ts"), "export function omega() {}\n")
        const file = yield* index.indexFile({ projectID, directory, filePath: "src/a.ts" })
        const omega = yield* index.findSymbols({ projectID, directory, query: "omega" })
        const alpha = yield* index.findSymbols({ projectID, directory, query: "alpha" })
        return { file, omega, alpha }
      }),
    )
    expect(result.file.indexed).toBe(true)
    expect(result.omega).toHaveLength(1)
    expect(result.alpha).toHaveLength(0)
  })

  test("handles explicit deletion and removes files gone from disk", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "deleted", sample)
        const projectID = yield* seed(db, "deleted", directory)
        yield* index.indexProject({ projectID, directory })
        yield* index.removeFile({ projectID, directory, filePath: "src/b.py" })
        const beta = yield* index.getFileSymbols({ projectID, directory, filePath: "src/b.py" })
        yield* remove(path.join(directory, "src/a.ts"))
        const next = yield* index.indexProject({ projectID, directory })
        const alpha = yield* index.findSymbols({ projectID, directory, query: "alpha" })
        return { beta, next, alpha }
      }),
    )
    expect(result.beta.indexed).toBe(false)
    expect(result.beta.symbols).toHaveLength(0)
    expect(result.next.filesRemoved).toBe(1)
    expect(result.alpha).toHaveLength(0)
  })

  test("moves indexed rows and symbol ids on rename", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "renamed", sample)
        const projectID = yield* seed(db, "renamed", directory)
        yield* index.indexProject({ projectID, directory })
        yield* move(path.join(directory, "src/a.ts"), path.join(directory, "src/moved/alpha.ts"))
        yield* index.renameFile({ projectID, directory, from: "src/a.ts", to: "src/moved/alpha.ts" })
        const moved = yield* index.getFileSymbols({ projectID, directory, filePath: "src/moved/alpha.ts" })
        const old = yield* index.getFileSymbols({ projectID, directory, filePath: "src/a.ts" })
        const alpha = yield* index.findSymbols({ projectID, directory, query: "alpha" })
        return { moved, old, alpha }
      }),
    )
    expect(result.moved.indexed).toBe(true)
    expect(result.moved.symbols.map((symbol) => symbol.name)).toEqual(["alpha", "Beta"])
    expect(result.moved.symbols[0]?.id).toBe("typescript:src/moved/alpha.ts#alpha")
    expect(result.old.indexed).toBe(false)
    expect(result.alpha[0]?.filePath).toBe("src/moved/alpha.ts")
  })

  test("coalesces rapid duplicate changes without duplicating rows", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "rapid", { "src/a.ts": "export function one() {}\n" })
        const projectID = yield* seed(db, "rapid", directory)
        yield* index.indexProject({ projectID, directory })
        yield* write(
          path.join(directory, "src/a.ts"),
          "export function one() {}\nexport function two() {}\nexport function three() {}\n",
        )
        yield* Effect.all(
          Array.from({ length: 6 }, () =>
            index.indexFile({ projectID, directory, filePath: "src/a.ts", force: true }),
          ),
          { concurrency: "unbounded" },
        )
        const file = yield* index.getFileSymbols({ projectID, directory, filePath: "src/a.ts" })
        const symbols = yield* index.findSymbols({ projectID, directory, query: "one" })
        return { file, symbols }
      }),
    )
    expect(result.file.symbols.map((symbol) => symbol.name)).toEqual(["one", "two", "three"])
    expect(result.symbols).toHaveLength(1)
  })

  test("detects an index left behind by a previous process", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "restart", sample)
        const projectID = yield* seed(db, "restart", directory)
        yield* index.indexProject({ projectID, directory })
        yield* db
          .update(CodeIndexMetadataTable)
          .set({ status: "indexing", time_started: Date.now() })
          .where(eq(CodeIndexMetadataTable.project_id, projectID))
          .run()
          .pipe(Effect.orDie)
        const status = yield* index.getIndexStatus({ projectID, directory })
        return status
      }),
    )
    // A fresh process has no live fiber for this project, so "indexing" is stale.
    expect(result.status).toBe("stale")
    expect(result.stale).toBe(true)
    expect(result.requiresRebuild).toBe(false)
  })

  test("recovers a corrupted index by rebuilding it", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "corrupt", sample)
        const projectID = yield* seed(db, "corrupt", directory)
        yield* index.indexProject({ projectID, directory })
        yield* db
          .delete(CodeSymbolTable)
          .where(eq(CodeSymbolTable.project_id, projectID))
          .run()
          .pipe(Effect.orDie)
        const corrupted = yield* index.getIndexStatus({ projectID, directory })
        const summary = yield* index.rebuildIndex({ projectID, directory })
        const recovered = yield* index.getIndexStatus({ projectID, directory })
        return { corrupted, summary, recovered }
      }),
    )
    expect(result.corrupted.symbols).toBe(0)
    expect(result.summary.filesIndexed).toBe(3)
    expect(result.recovered.symbols).toBe(5)
    expect(result.recovered.status).toBe("ready")
  })

  test("isolates projects by id and directory ownership", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const first = yield* setup(root, "isolation-a", sample)
        const second = yield* setup(root, "isolation-b", { "src/other.ts": "export function other() {}\n" })
        const projectA = yield* seed(db, "isolation-a", first)
        const projectB = yield* seed(db, "isolation-b", second)
        yield* index.indexProject({ projectID: projectA, directory: first })
        const foreign = yield* index.findSymbols({ projectID: projectB, directory: second })
        const denied = yield* Effect.flip(index.findSymbols({ projectID: projectB, directory: first }))
        const own = yield* index.findSymbols({ projectID: projectA, directory: first })
        return { foreign, denied, own }
      }),
    )
    expect(result.foreign).toHaveLength(0)
    expect(result.own.length).toBeGreaterThan(0)
    expect(result.denied).toBeInstanceOf(CodeIndexSchema.NotAuthorizedError)
  })

  test("supports cancellation with progress and leaves a stale index", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const files = Object.fromEntries(
          Array.from({ length: 12 }, (_, position) => [
            `src/file${position}.ts`,
            `export function handler${position}() {}\n`,
          ]),
        )
        const directory = yield* setup(root, "cancel", files)
        const projectID = yield* seed(db, "cancel", directory)
        const idle = yield* index.cancelIndexing({ projectID, directory })
        const started = yield* Deferred.make<void>()
        const release = yield* Deferred.make<void>()
        yield* Effect.forkScoped(
          index.indexProject({
            projectID,
            directory,
            concurrency: 1,
            progress: () => Deferred.succeed(started, undefined).pipe(Effect.andThen(Deferred.await(release))),
          }),
        )
        yield* Deferred.await(started)
        const canceled = yield* index.cancelIndexing({ projectID, directory })
        const status = yield* index.getIndexStatus({ projectID, directory })
        return { idle, canceled, status }
      }),
    )
    expect(result.idle).toBe(false)
    expect(result.canceled).toBe(true)
    expect(result.status.status).toBe("stale")
  })

  test("bounds large runs by the configured file cap", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const files = Object.fromEntries(
          Array.from({ length: 40 }, (_, position) => [`src/f${position}.ts`, `export const value${position} = 1\n`]),
        )
        const directory = yield* setup(root, "large", files)
        const projectID = yield* seed(db, "large", directory)
        const capped = yield* index.indexProject({ projectID, directory, maxFiles: 25, concurrency: 4 })
        const full = yield* index.indexProject({ projectID, directory, concurrency: 4 })
        const status = yield* index.getIndexStatus({ projectID, directory })
        return { capped, full, status }
      }),
    )
    expect(result.capped.filesIndexed).toBe(25)
    // The second pass reuses the first 25 and parses only the remainder.
    expect(result.full.filesIndexed + result.full.filesSkipped).toBe(40)
    expect(result.full.filesSkipped).toBe(25)
    expect(result.status.files).toBe(40)
  })

  test("runs over the migrated schema", async () => {
    const result = await withIndex(({ index, db, root }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "schema", sample)
        const projectID = yield* seed(db, "schema", directory)
        yield* index.indexProject({ projectID, directory })
        const tables = yield* db
          .all<{ name: string }>(sql`SELECT name FROM sqlite_master WHERE type = 'table' AND name LIKE 'code_%'`)
          .pipe(Effect.orDie)
        const applied = yield* db
          .all<{ id: string }>(sql`SELECT id FROM ${sql.identifier("migration")} WHERE id LIKE '%code_index%'`)
          .pipe(Effect.orDie)
        return { tables: tables.map((row) => row.name).toSorted(), applied }
      }),
    )
    expect(result.tables).toEqual([
      "code_file",
      "code_import",
      "code_index_metadata",
      "code_reference",
      "code_symbol",
    ])
    expect(result.applied).toHaveLength(1)
  })

  test("invalidates the index after a grammar upgrade", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "grammar", sample)
        const projectID = yield* seed(db, "grammar", directory)
        yield* index.indexProject({ projectID, directory })
        yield* db
          .update(CodeIndexMetadataTable)
          .set({ grammar_version: "tree-sitter-0.0.0" })
          .where(eq(CodeIndexMetadataTable.project_id, projectID))
          .run()
          .pipe(Effect.orDie)
        const stale = yield* index.getIndexStatus({ projectID, directory })
        const summary = yield* index.indexProject({ projectID, directory })
        const fresh = yield* index.getIndexStatus({ projectID, directory })
        return { stale, summary, fresh }
      }),
    )
    expect(result.stale.requiresRebuild).toBe(true)
    expect(result.stale.stale).toBe(true)
    expect(result.summary.filesIndexed).toBe(3)
    expect(result.fresh.requiresRebuild).toBe(false)
    expect(result.fresh.grammarVersion).toBe(CodeIndexSchema.GRAMMAR_VERSION)
  })

  test("excludes ignored, sensitive, oversized, and unsupported files", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "excluded", {
          ".gitignore": "generated.ts\nvendor-cache/\n",
          "src/kept.ts": "export function kept() {}\n",
          "generated.ts": "export function generated() {}\n",
          "vendor-cache/cached.ts": "export function cached() {}\n",
          "node_modules/dependency/index.ts": "export function dependency() {}\n",
          ".env": "SECRET=1\n",
          "notes.md": "# notes\n",
          "src/large.ts": `export const large = "${"x".repeat(200)}"\n`,
        })
        const projectID = yield* seed(db, "excluded", directory)
        const summary = yield* index.indexProject({ projectID, directory, maxFileBytes: 128 })
        const excluded = yield* index.indexFile({ projectID, directory, filePath: ".env" })
        const oversized = yield* index.indexFile({ projectID, directory, filePath: "src/large.ts", maxFileBytes: 128 })
        const unsupported = yield* index.indexFile({ projectID, directory, filePath: "notes.md" })
        const missing = yield* index.indexFile({ projectID, directory, filePath: "src/missing.ts" })
        const symbols = yield* index.findSymbols({ projectID, directory, query: "kept" })
        const generated = yield* index.findSymbols({ projectID, directory, query: "generated" })
        return { summary, excluded, oversized, unsupported, missing, symbols, generated }
      }),
    )
    expect(result.summary.filesIndexed).toBe(1)
    expect(result.symbols).toHaveLength(1)
    expect(result.generated).toHaveLength(0)
    expect(result.excluded.reason).toBe("excluded")
    expect(result.oversized.reason).toBe("too-large")
    expect(result.unsupported.reason).toBe("unsupported")
    expect(result.missing.reason).toBe("missing")
  })

  test("applies watched changes, including inferred renames", async () => {
    const result = await withIndex(({ root, index, db, emit }) =>
      Effect.gen(function* () {
        const directory = yield* setup(root, "watched", { "src/one.ts": "export function watched() {}\n" })
        const projectID = yield* seed(db, "watched", directory)
        yield* index.indexProject({ projectID, directory })
        yield* index.watch({ projectID, directory, debounceMilliseconds: 20 })
        yield* emit({ path: path.join(directory, "src/one.ts"), type: "update" })
        yield* sleep(200)
        const updated = yield* index.getFileSymbols({ projectID, directory, filePath: "src/one.ts" })
        yield* move(path.join(directory, "src/one.ts"), path.join(directory, "src/two.ts"))
        yield* emit({ path: path.join(directory, "src/one.ts"), type: "delete" })
        yield* emit({ path: path.join(directory, "src/two.ts"), type: "create" })
        yield* sleep(300)
        const renamed = yield* index.getFileSymbols({ projectID, directory, filePath: "src/two.ts" })
        const removed = yield* index.findSymbols({ projectID, directory, query: "watched" })
        yield* index.unwatch
        return { updated, renamed, removed }
      }),
    )
    expect(result.updated.indexed).toBe(true)
    expect(result.renamed.indexed).toBe(true)
    expect(result.renamed.symbols.map((symbol) => symbol.name)).toEqual(["watched"])
    expect(result.removed).toHaveLength(1)
    expect(result.removed[0]?.filePath).toBe("src/two.ts")
  })
})
