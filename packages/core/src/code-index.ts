export * as CodeIndex from "./code-index.js"

import { and, asc, eq, like, or, sql } from "drizzle-orm"
import { Duration, Effect, Fiber, Layer, Option, Schedule, Stream } from "effect"
import { Context } from "effect"
import path from "path"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { FSUtil } from "@openbots/util/fs-util"
import { Hash } from "@openbots/util/hash"
import type { EffectDrizzleSqlite } from "./database/drizzle.js"
import { Database } from "./database/database.js"
import { Watcher } from "./filesystem/watcher.js"
import { CodeParser } from "./parser/code.js"
import type { CodeSymbol } from "./parser/symbol.js"
import { ProjectSchema } from "./project/schema.js"
import { ProjectTable } from "./project/sql.js"
import { WorktreeTable } from "./worktree/sql.js"
import { AbsolutePath } from "./schema.js"
import { CodeIndexIgnore } from "./code-index/ignore.js"
import { CodeIndexResolve } from "./code-index/resolve.js"
import { CodeIndexSchema } from "./code-index/schema.js"
import {
  CodeFileTable,
  CodeImportTable,
  CodeIndexMetadataTable,
  CodeReferenceTable,
  CodeSymbolTable,
} from "./code-index/sql.js"

type Client = EffectDrizzleSqlite.EffectSQLiteDatabase
type Transaction = Parameters<Parameters<Client["transaction"]>[0]>[0]
type IndexingOptions = CodeIndexSchema.IndexingOptions
type Candidate = { readonly absolute: string; readonly relative: string; readonly size: number; readonly mtime: number }

export interface Interface {
  readonly indexProject: (
    input: CodeIndexSchema.IndexProjectInput,
  ) => Effect.Effect<CodeIndexSchema.IndexSummary, CodeIndexSchema.Error>
  readonly indexFile: (
    input: CodeIndexSchema.IndexFileInput,
  ) => Effect.Effect<CodeIndexSchema.FileIndexResult, CodeIndexSchema.Error>
  readonly removeFile: (input: CodeIndexSchema.RemoveFileInput) => Effect.Effect<void, CodeIndexSchema.Error>
  readonly renameFile: (input: CodeIndexSchema.RenameFileInput) => Effect.Effect<void, CodeIndexSchema.Error>
  readonly findSymbols: (
    input: CodeIndexSchema.FindSymbolsInput,
  ) => Effect.Effect<CodeIndexSchema.SymbolRecord[], CodeIndexSchema.Error>
  readonly getFileSymbols: (
    input: CodeIndexSchema.FileSymbolsInput,
  ) => Effect.Effect<CodeIndexSchema.FileSymbols, CodeIndexSchema.Error>
  readonly findImports: (
    input: CodeIndexSchema.FindImportsInput,
  ) => Effect.Effect<CodeIndexSchema.ImportMatch[], CodeIndexSchema.Error>
  readonly findReferences: (
    input: CodeIndexSchema.FindReferencesInput,
  ) => Effect.Effect<CodeIndexSchema.ReferenceResult, CodeIndexSchema.Error>
  readonly findCallers: (
    input: CodeIndexSchema.FindCallersInput,
  ) => Effect.Effect<CodeIndexSchema.CallerResult, CodeIndexSchema.Error>
  readonly analyzeImpact: (
    input: CodeIndexSchema.FindCallersInput,
  ) => Effect.Effect<CodeIndexSchema.ImpactResult, CodeIndexSchema.Error>
  readonly getIndexStatus: (input: CodeIndexSchema.StatusInput) => Effect.Effect<CodeIndexSchema.Status, CodeIndexSchema.Error>
  readonly rebuildIndex: (
    input: CodeIndexSchema.IndexProjectInput,
  ) => Effect.Effect<CodeIndexSchema.IndexSummary, CodeIndexSchema.Error>
  readonly cancelIndexing: (input: CodeIndexSchema.CancelInput) => Effect.Effect<boolean, CodeIndexSchema.Error>
  /** Watches one project at a time; a new project replaces the previous watch. */
  readonly watch: (input: CodeIndexSchema.WatchInput) => Effect.Effect<void, CodeIndexSchema.Error>
  readonly unwatch: Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/CodeIndex") {}

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const fs = yield* FSUtil.Service
    const watcher = yield* Watcher.Service
    // The watcher outlives a single request, so it forks into the layer scope.
    const scope = yield* Effect.scope

    const running = new Map<string, Fiber.Fiber<CodeIndexSchema.IndexSummary, CodeIndexSchema.Error>>()
    const progress = new Map<string, CodeIndexSchema.IndexProgress>()
    let watching: { readonly projectID: string; readonly fiber: Fiber.Fiber<unknown, unknown> } | undefined

    const authorize = Effect.fnUntraced(function* (projectID: ProjectSchema.ID, directory: AbsolutePath) {
      const resolved = AbsolutePath.make(yield* fs.resolve(directory).pipe(Effect.orDie))
      const projects = yield* db
        .select({ directory: ProjectTable.worktree })
        .from(ProjectTable)
        .where(eq(ProjectTable.id, projectID))
        .all()
        .pipe(Effect.orDie)
      const worktrees = yield* db
        .select({ directory: WorktreeTable.directory })
        .from(WorktreeTable)
        .where(eq(WorktreeTable.project_id, projectID))
        .all()
        .pipe(Effect.orDie)
      const known = [...projects.map((row) => row.directory), ...worktrees.map((row) => row.directory)]
      // Project ownership is directory containment: a project may index its own
      // checkout or a directory inside it, never another project's tree.
      if (!known.some((item) => FSUtil.contains(item, resolved)))
        return yield* new CodeIndexSchema.NotAuthorizedError({ projectID, directory: resolved })
      return resolved
    })

    const resolveFile = Effect.fnUntraced(function* (directory: string, filePath: string) {
      const absolute = path.resolve(directory, filePath)
      const relative = relativePath(directory, absolute)
      if (relative === undefined)
        return yield* new CodeIndexSchema.InvalidPathError({ path: filePath, directory })
      // A link inside the project can point anywhere, so containment is checked
      // against the canonical target, not the path the caller supplied.
      const canonical = yield* fs.resolve(absolute)
      if (!FSUtil.contains(directory, canonical))
        return yield* new CodeIndexSchema.InvalidPathError({ path: filePath, directory })
      return { absolute: canonical, relative }
    })

    const metaRow = (projectID: ProjectSchema.ID) =>
      db
        .select()
        .from(CodeIndexMetadataTable)
        .where(eq(CodeIndexMetadataTable.project_id, projectID))
        .get()
        .pipe(Effect.orDie)

    const upsertMeta = (input: {
      readonly projectID: ProjectSchema.ID
      readonly directory: string
      readonly status: CodeIndexSchema.IndexStatus
      readonly files_total?: number
      readonly files_indexed?: number
      readonly symbols_total?: number
      readonly time_started?: number | null
      readonly time_indexed?: number | null
      readonly error?: string | null
    }) =>
      db
        .insert(CodeIndexMetadataTable)
        .values({
          project_id: input.projectID,
          directory: AbsolutePath.make(input.directory),
          status: input.status,
          index_version: CodeIndexSchema.INDEX_VERSION,
          grammar_version: CodeIndexSchema.GRAMMAR_VERSION,
          files_total: input.files_total ?? 0,
          files_indexed: input.files_indexed ?? 0,
          symbols_total: input.symbols_total ?? 0,
          time_started: input.time_started ?? null,
          time_indexed: input.time_indexed ?? null,
          error: input.error ?? null,
        })
        .onConflictDoUpdate({
          target: CodeIndexMetadataTable.project_id,
          set: {
            directory: AbsolutePath.make(input.directory),
            status: input.status,
            index_version: CodeIndexSchema.INDEX_VERSION,
            grammar_version: CodeIndexSchema.GRAMMAR_VERSION,
            time_started: input.time_started ?? null,
            time_indexed: input.time_indexed ?? null,
            error: input.error ?? null,
            time_updated: Date.now(),
            ...(input.files_total === undefined ? {} : { files_total: input.files_total }),
            ...(input.files_indexed === undefined ? {} : { files_indexed: input.files_indexed }),
            ...(input.symbols_total === undefined ? {} : { symbols_total: input.symbols_total }),
          },
        })
        .run()
        .pipe(Effect.orDie)

    const deleteFileRows = (client: Client | Transaction, projectID: ProjectSchema.ID, relative: string) =>
      Effect.gen(function* () {
        yield* client
          .delete(CodeSymbolTable)
          .where(and(eq(CodeSymbolTable.project_id, projectID), eq(CodeSymbolTable.path, relative)))
          .run()
          .pipe(Effect.orDie)
        yield* client
          .delete(CodeImportTable)
          .where(and(eq(CodeImportTable.project_id, projectID), eq(CodeImportTable.path, relative)))
          .run()
          .pipe(Effect.orDie)
        yield* client
          .delete(CodeReferenceTable)
          .where(and(eq(CodeReferenceTable.project_id, projectID), eq(CodeReferenceTable.path, relative)))
          .run()
          .pipe(Effect.orDie)
        yield* client
          .delete(CodeFileTable)
          .where(and(eq(CodeFileTable.project_id, projectID), eq(CodeFileTable.path, relative)))
          .run()
          .pipe(Effect.orDie)
      })

    const writeFile = (
      projectID: ProjectSchema.ID,
      relative: string,
      parsed: {
        symbols: CodeSymbol[]
        imports: CodeIndexSchema.ImportRecord[]
        references: readonly CodeIndexSchema.ReferenceRecord[]
        language: CodeIndexSchema.SymbolRecord["language"]
      },
      file: { hash: string; size: number; mtime: number },
    ) =>
      db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* deleteFileRows(tx, projectID, relative)
            if (parsed.symbols.length > 0)
              yield* tx
                .insert(CodeSymbolTable)
                .values(parsed.symbols.map((symbol) => symbolRow(projectID, relative, symbol)))
                .run()
                .pipe(Effect.orDie)
            if (parsed.imports.length > 0)
              yield* tx
                .insert(CodeImportTable)
                .values(
                  parsed.imports.map((item) => ({
                    project_id: projectID,
                    path: relative,
                    specifier: item.specifier,
                    kind: item.kind,
                    names: item.names,
                    ...(item.bindings === undefined ? {} : { bindings: [...item.bindings] }),
                    line: item.line,
                    column: item.column,
                  })),
                )
                .run()
                .pipe(Effect.orDie)
            if (parsed.references.length > 0)
              yield* tx
                .insert(CodeReferenceTable)
                .values(
                  parsed.references.map((item) => ({
                    project_id: projectID,
                    path: relative,
                    name: item.name,
                    member: item.member ?? null,
                    kind: item.kind,
                    specifier: item.specifier ?? null,
                    namespace: item.namespace ?? false,
                    line: item.line,
                    column: item.column,
                    end_line: item.endLine,
                    end_column: item.endColumn,
                    enclosing: item.enclosing ?? null,
                  })),
                )
                .run()
                .pipe(Effect.orDie)
            yield* tx
              .insert(CodeFileTable)
              .values({
                project_id: projectID,
                path: relative,
                content_hash: file.hash,
                size: file.size,
                mtime: file.mtime,
                language: parsed.language,
                grammar_version: CodeIndexSchema.GRAMMAR_VERSION,
                index_version: CodeIndexSchema.INDEX_VERSION,
                time_indexed: Date.now(),
              })
              .onConflictDoUpdate({
                target: [CodeFileTable.project_id, CodeFileTable.path],
                set: {
                  content_hash: file.hash,
                  size: file.size,
                  mtime: file.mtime,
                  language: parsed.language,
                  grammar_version: CodeIndexSchema.GRAMMAR_VERSION,
                  index_version: CodeIndexSchema.INDEX_VERSION,
                  time_indexed: Date.now(),
                },
              })
              .run()
              .pipe(Effect.orDie)
          }),
        )
        .pipe(Effect.orDie)

    /** Parses one file and replaces its rows atomically. */
    const indexOne: (
      projectID: ProjectSchema.ID,
      candidate: Candidate,
      options: IndexingOptions,
    ) => Effect.Effect<CodeIndexSchema.FileIndexResult> = Effect.fnUntraced(function* (
      projectID: ProjectSchema.ID,
      candidate: Candidate,
      options: IndexingOptions,
    ) {
      const maxBytes = options.maxFileBytes ?? CodeIndexSchema.DEFAULT_MAX_FILE_BYTES
      if (candidate.size > maxBytes) {
        yield* deleteFileRows(db, projectID, candidate.relative)
        return skipped(candidate.relative, "too-large")
      }
      const content = yield* fs.readFileString(candidate.absolute).pipe(Effect.orDie)
      const hash = Hash.sha256(content)
      const existing = yield* db
        .select({
          hash: CodeFileTable.content_hash,
          grammar: CodeFileTable.grammar_version,
          version: CodeFileTable.index_version,
        })
        .from(CodeFileTable)
        .where(and(eq(CodeFileTable.project_id, projectID), eq(CodeFileTable.path, candidate.relative)))
        .get()
        .pipe(Effect.orDie)
      if (
        !options.force &&
        existing !== undefined &&
        existing.hash === hash &&
        existing.grammar === CodeIndexSchema.GRAMMAR_VERSION &&
        existing.version === CodeIndexSchema.INDEX_VERSION
      )
        return skipped(candidate.relative, "unchanged")
      const parsed = yield* CodeParser.parseFile({
        filePath: candidate.absolute,
        content,
        maxFileSize: maxBytes,
      }).pipe(Effect.orElseSucceed(() => undefined))
      if (parsed === undefined) {
        yield* deleteFileRows(db, projectID, candidate.relative)
        return skipped(candidate.relative, "parse-error")
      }
      yield* writeFile(
        projectID,
        candidate.relative,
        {
          symbols: parsed.symbols,
          imports: parsed.imports,
          references: parsed.references,
          language: parsed.language,
        },
        { hash, size: candidate.size, mtime: candidate.mtime },
      )
      return {
        path: candidate.relative,
        indexed: true,
        symbols: parsed.symbols.length,
        imports: parsed.imports.length,
        references: parsed.references.length,
      }
    })

    const collect = (directory: string, options: IndexingOptions) =>
      Effect.gen(function* () {
        const files: Candidate[] = []
        const maxFiles = options.maxFiles ?? CodeIndexSchema.DEFAULT_MAX_FILES
        const maxBytes = options.maxFileBytes ?? CodeIndexSchema.DEFAULT_MAX_FILE_BYTES
        const walk = (current: string, base: string, inherited: CodeIndexIgnore.Rule[]): Effect.Effect<void> =>
          Effect.gen(function* () {
            const rules = [...inherited, ...(yield* CodeIndexIgnore.gitignore(fs, current, base))]
            const entries = yield* fs
              .readDirectoryEntries(current)
              .pipe(Effect.orElseSucceed(() => [] as FSUtil.DirEntry[]))
            for (const entry of entries) {
              if (files.length >= maxFiles) return
              const relative = base === "" ? entry.name : `${base}/${entry.name}`
              // Symlinks are never followed: a link can escape the project root.
              if (entry.type === "symlink") continue
              if (entry.type === "directory") {
                if (CodeIndexIgnore.ignored(rules, relative, true)) continue
                yield* walk(path.join(current, entry.name), relative, rules)
                continue
              }
              if (entry.type !== "file") continue
              if (CodeIndexIgnore.ignored(rules, relative, false)) continue
              if (CodeParser.detectLanguage(entry.name) === undefined) continue
              const info = yield* fs
                .stat(path.join(current, entry.name))
                .pipe(Effect.orElseSucceed(() => undefined))
              if (info === undefined || info.type !== "File") continue
              const size = Number(info.size)
              if (size > maxBytes) continue
              const mtime = Option.match(info.mtime, {
                onNone: () => 0,
                onSome: (value) => value.getTime(),
              })
              files.push({ absolute: path.join(current, entry.name), relative, size, mtime })
            }
          })
        yield* walk(directory, "", CodeIndexIgnore.rulesForDirectory(options.excluded))
        return files
      })

    const countFiles = (projectID: ProjectSchema.ID) =>
      db
        .select({ value: sql<number>`count(*)` })
        .from(CodeFileTable)
        .where(eq(CodeFileTable.project_id, projectID))
        .get()
        .pipe(
          Effect.map((row) => Number(row?.value ?? 0)),
          Effect.orDie,
        )

    const countSymbols = (projectID: ProjectSchema.ID) =>
      db
        .select({ value: sql<number>`count(*)` })
        .from(CodeSymbolTable)
        .where(eq(CodeSymbolTable.project_id, projectID))
        .get()
        .pipe(
          Effect.map((row) => Number(row?.value ?? 0)),
          Effect.orDie,
        )

    const indexProject = Effect.fn("CodeIndex.indexProject")(function* (
      input: CodeIndexSchema.IndexProjectInput,
    ) {
      const directory = yield* authorize(input.projectID, input.directory)
      // A version mismatch means every stored row predates the current extractor
      // or grammar, so reuse would keep stale symbols alive.
      const meta = yield* metaRow(input.projectID)
      const options = {
        ...input,
        force:
          input.force === true ||
          (meta !== undefined &&
            (meta.grammar_version !== CodeIndexSchema.GRAMMAR_VERSION ||
              meta.index_version !== CodeIndexSchema.INDEX_VERSION)),
      }
      const run = Effect.gen(function* () {
        const started = Date.now()
        const candidates = yield* collect(directory, options)
        const existing = yield* db
          .select({ path: CodeFileTable.path })
          .from(CodeFileTable)
          .where(eq(CodeFileTable.project_id, input.projectID))
          .all()
          .pipe(Effect.orDie)
        const seen = new Set<string>()
        const totals = { indexed: 0, skipped: 0, failed: 0, symbols: 0, imports: 0, references: 0 }
        progress.set(input.projectID, {
          projectID: input.projectID,
          filesIndexed: 0,
          filesTotal: candidates.length,
        })
        yield* upsertMeta({
          projectID: input.projectID,
          directory,
          status: "indexing",
          files_total: candidates.length,
          files_indexed: 0,
          time_started: started,
          time_indexed: null,
          error: null,
        })
        let processed = 0
        yield* Effect.forEach(
          candidates,
          (candidate) =>
            Effect.gen(function* () {
              seen.add(candidate.relative)
              const result = yield* indexOne(input.projectID, candidate, options)
              processed += 1
              if (result.indexed) {
                totals.indexed += 1
                totals.symbols += result.symbols
                totals.imports += result.imports
                totals.references += result.references
              } else if (result.reason === "parse-error") totals.failed += 1
              else totals.skipped += 1
              const update = {
                projectID: input.projectID,
                filesIndexed: processed,
                filesTotal: candidates.length,
              }
              progress.set(input.projectID, update)
              if (input.progress !== undefined) yield* input.progress(update)
            }),
          { concurrency: Math.max(1, input.concurrency ?? CodeIndexSchema.DEFAULT_CONCURRENCY), discard: true },
        )
        const removed = existing.map((row) => row.path).filter((item) => !seen.has(item))
        for (const relative of removed) yield* deleteFileRows(db, input.projectID, relative)
        const symbolsTotal = yield* countSymbols(input.projectID)
        yield* upsertMeta({
          projectID: input.projectID,
          directory,
          status: "ready",
          files_total: candidates.length,
          files_indexed: totals.indexed + totals.skipped,
          symbols_total: symbolsTotal,
          time_started: null,
          time_indexed: Date.now(),
          error: null,
        })
        return {
          projectID: input.projectID,
          directory,
          status: "ready",
          filesIndexed: totals.indexed,
          filesSkipped: totals.skipped,
          filesRemoved: removed.length,
          filesFailed: totals.failed,
          symbols: totals.symbols,
          imports: totals.imports,
          references: totals.references,
          durationMilliseconds: Date.now() - started,
        } satisfies CodeIndexSchema.IndexSummary
      }).pipe(
        // A canceled or crashed pass must not look complete after a restart.
        Effect.onInterrupt(() =>
          upsertMeta({ projectID: input.projectID, directory, status: "stale" }).pipe(Effect.ignore),
        ),
      )
      return yield* Effect.scoped(
        Effect.gen(function* () {
          const fiber = yield* Effect.forkScoped(run)
          running.set(input.projectID, fiber)
          return yield* Fiber.join(fiber).pipe(
            Effect.ensuring(
              Effect.sync(() => {
                running.delete(input.projectID)
                progress.delete(input.projectID)
              }),
            ),
            Effect.onInterrupt(() => Fiber.interrupt(fiber).pipe(Effect.ignore)),
          )
        }),
      )
    })

    const indexFile = Effect.fn("CodeIndex.indexFile")(function* (input: CodeIndexSchema.IndexFileInput) {
      const directory = yield* authorize(input.projectID, input.directory)
      const target = yield* resolveFile(directory, input.filePath)
      const rules = yield* CodeIndexIgnore.loadRules(fs, directory, target.absolute, input.excluded)
      if (CodeIndexIgnore.ignoredPath(rules, target.relative)) {
        yield* deleteFileRows(db, input.projectID, target.relative)
        return skipped(target.relative, "excluded")
      }
      if (CodeParser.detectLanguage(target.relative) === undefined) {
        yield* deleteFileRows(db, input.projectID, target.relative)
        return skipped(target.relative, "unsupported")
      }
      const info = yield* fs.stat(target.absolute).pipe(Effect.option)
      if (Option.isNone(info) || info.value.type !== "File") {
        yield* deleteFileRows(db, input.projectID, target.relative)
        return skipped(target.relative, "missing")
      }
      const mtime = Option.match(info.value.mtime, {
        onNone: () => 0,
        onSome: (value) => value.getTime(),
      })
      return yield* indexOne(
        input.projectID,
        {
          absolute: target.absolute,
          relative: target.relative,
          size: Number(info.value.size),
          mtime,
        },
        input,
      )
    })

    const removeFile = Effect.fn("CodeIndex.removeFile")(function* (input: CodeIndexSchema.RemoveFileInput) {
      const directory = yield* authorize(input.projectID, input.directory)
      const target = yield* resolveFile(directory, input.filePath)
      yield* deleteFileRows(db, input.projectID, target.relative)
    })

    const renameFile = Effect.fn("CodeIndex.renameFile")(function* (input: CodeIndexSchema.RenameFileInput) {
      const directory = yield* authorize(input.projectID, input.directory)
      const from = yield* resolveFile(directory, input.from)
      const to = yield* resolveFile(directory, input.to)
      if (from.relative === to.relative) return
      yield* db
        .transaction((tx) =>
          Effect.gen(function* () {
            yield* deleteFileRows(tx, input.projectID, to.relative)
            const file = yield* tx
              .select()
              .from(CodeFileTable)
              .where(and(eq(CodeFileTable.project_id, input.projectID), eq(CodeFileTable.path, from.relative)))
              .get()
            if (file === undefined) return
            const symbols = yield* tx
              .select()
              .from(CodeSymbolTable)
              .where(and(eq(CodeSymbolTable.project_id, input.projectID), eq(CodeSymbolTable.path, from.relative)))
              .all()
            const imports = yield* tx
              .select()
              .from(CodeImportTable)
              .where(and(eq(CodeImportTable.project_id, input.projectID), eq(CodeImportTable.path, from.relative)))
              .all()
            const references = yield* tx
              .select()
              .from(CodeReferenceTable)
              .where(and(eq(CodeReferenceTable.project_id, input.projectID), eq(CodeReferenceTable.path, from.relative)))
              .all()
            yield* deleteFileRows(tx, input.projectID, from.relative)
            if (symbols.length > 0)
              yield* tx
                .insert(CodeSymbolTable)
                .values(
                  symbols.map((row) => ({
                    ...row,
                    path: to.relative,
                    id: rebase(row.id, from.relative, to.relative),
                    parent_id: row.parent_id === null ? null : rebase(row.parent_id, from.relative, to.relative),
                  })),
                )
                .run()
                .pipe(Effect.orDie)
            if (imports.length > 0)
              yield* tx
                .insert(CodeImportTable)
                .values(imports.map((row) => ({ ...row, path: to.relative })))
                .run()
                .pipe(Effect.orDie)
            if (references.length > 0)
              yield* tx
                .insert(CodeReferenceTable)
                .values(references.map((row) => ({ ...row, path: to.relative })))
                .run()
                .pipe(Effect.orDie)
            yield* tx
              .insert(CodeFileTable)
              .values({ ...file, path: to.relative })
              .run()
              .pipe(Effect.orDie)
          }),
        )
        .pipe(Effect.orDie)
    })

    const findSymbols = Effect.fn("CodeIndex.findSymbols")(function* (input: CodeIndexSchema.FindSymbolsInput) {
      yield* authorize(input.projectID, input.directory)
      const conditions = [eq(CodeSymbolTable.project_id, input.projectID)]
      if (input.kind !== undefined) conditions.push(eq(CodeSymbolTable.kind, input.kind))
      if (input.language !== undefined) conditions.push(eq(CodeSymbolTable.language, input.language))
      if (input.query !== undefined && input.query !== "") {
        const pattern = `%${input.query}%`
        const search = or(like(CodeSymbolTable.name, pattern), like(CodeSymbolTable.qualified_name, pattern))
        if (search !== undefined) conditions.push(search)
      }
      const rows = yield* db
        .select()
        .from(CodeSymbolTable)
        .where(and(...conditions))
        .orderBy(asc(CodeSymbolTable.qualified_name))
        .limit(Math.min(Math.max(1, input.limit ?? 50), 500))
        .all()
        .pipe(Effect.orDie)
      return rows.map(toSymbol)
    })

    const getFileSymbols = Effect.fn("CodeIndex.getFileSymbols")(function* (
      input: CodeIndexSchema.FileSymbolsInput,
    ) {
      const directory = yield* authorize(input.projectID, input.directory)
      const target = yield* resolveFile(directory, input.filePath)
      const file = yield* db
        .select()
        .from(CodeFileTable)
        .where(and(eq(CodeFileTable.project_id, input.projectID), eq(CodeFileTable.path, target.relative)))
        .get()
        .pipe(Effect.orDie)
      const symbols = yield* db
        .select()
        .from(CodeSymbolTable)
        .where(and(eq(CodeSymbolTable.project_id, input.projectID), eq(CodeSymbolTable.path, target.relative)))
        .orderBy(asc(CodeSymbolTable.line), asc(CodeSymbolTable.column))
        .all()
        .pipe(Effect.orDie)
      const imports = yield* db
        .select()
        .from(CodeImportTable)
        .where(and(eq(CodeImportTable.project_id, input.projectID), eq(CodeImportTable.path, target.relative)))
        .orderBy(asc(CodeImportTable.line), asc(CodeImportTable.column))
        .all()
        .pipe(Effect.orDie)
      return {
        path: target.relative,
        indexed: file !== undefined,
        ...(file === undefined ? {} : { language: file.language, contentHash: file.content_hash, timeIndexed: file.time_indexed }),
        symbols: symbols.map(toSymbol),
        imports: imports.map((row) => ({
          specifier: row.specifier,
          kind: row.kind,
          names: row.names,
          line: row.line,
          column: row.column,
        })),
      }
    })

    const findImports = Effect.fn("CodeIndex.findImports")(function* (input: CodeIndexSchema.FindImportsInput) {
      const directory = yield* authorize(input.projectID, input.directory)
      const conditions = [eq(CodeImportTable.project_id, input.projectID)]
      if (input.path !== undefined) {
        const target = yield* resolveFile(directory, input.path)
        conditions.push(eq(CodeImportTable.path, target.relative))
      }
      if (input.specifier !== undefined && input.specifier !== "")
        conditions.push(like(CodeImportTable.specifier, `%${input.specifier}%`))
      const rows = yield* db
        .select()
        .from(CodeImportTable)
        .where(and(...conditions))
        .orderBy(asc(CodeImportTable.path), asc(CodeImportTable.line), asc(CodeImportTable.column))
        .limit(Math.min(Math.max(1, input.limit ?? 100), 500))
        .all()
        .pipe(Effect.orDie)
      return rows.map((row) => ({
        path: row.path,
        specifier: row.specifier,
        kind: row.kind,
        names: row.names,
        line: row.line,
        column: row.column,
      }))
    })

    const findReferences = Effect.fn("CodeIndex.findReferences")(function* (
      input: CodeIndexSchema.FindReferencesInput,
    ) {
      yield* authorize(input.projectID, input.directory)
      const target = input.path === undefined ? undefined : yield* resolveFile(input.directory, input.path)
      const files = yield* db
        .select({ path: CodeFileTable.path, language: CodeFileTable.language })
        .from(CodeFileTable)
        .where(eq(CodeFileTable.project_id, input.projectID))
        .all()
        .pipe(Effect.orDie)
      const languages = new Map(files.map((row) => [row.path, row.language]))
      const symbols = yield* db
        .select()
        .from(CodeSymbolTable)
        .where(eq(CodeSymbolTable.project_id, input.projectID))
        .all()
        .pipe(Effect.orDie)
      // Definition lookup is by declared name, but confirmation below is only
      // granted when the language's import/scope rule reaches that declaration.
      const found = symbols.filter(
        (symbol) =>
          (target === undefined || symbol.path === target.relative) &&
          (symbol.name === input.name ||
            symbol.qualified_name === input.name ||
            symbol.qualified_name.endsWith(`.${input.name}`)),
      )
      const definition =
        found.find((symbol) => symbol.qualified_name === input.name) ??
        found.find((symbol) => symbol.name === input.name) ??
        found[0]
      if (definition === undefined)
        return {
          indexed: languages.size > 0,
          candidates: [],
          references: [],
          ambiguous: [],
          unresolved: 0,
          imports: [],
          note:
            languages.size === 0
              ? "The code index is empty for this project. Call code_index_project to build it."
              : `No indexed definition of "${input.name}" was found.`,
        } satisfies CodeIndexSchema.ReferenceResult

      const parent =
        definition.parent_id === null ? undefined : symbols.find((symbol) => symbol.id === definition.parent_id)
      const owner = parent?.name
      const rows = yield* db
        .select()
        .from(CodeReferenceTable)
        .where(
          and(
            eq(CodeReferenceTable.project_id, input.projectID),
            or(
              eq(CodeReferenceTable.name, definition.name),
              eq(CodeReferenceTable.member, definition.name),
              ...(owner === undefined ? [] : [eq(CodeReferenceTable.name, owner)]),
            ),
          ),
        )
        .limit(5_000)
        .all()
        .pipe(Effect.orDie)
      const resolve = CodeIndexResolve.makeResolver({
        files: languages,
        symbols: symbols.map((symbol) => ({
          id: symbol.id,
          path: symbol.path,
          name: symbol.name,
          qualifiedName: symbol.qualified_name,
          kind: symbol.kind,
          exported: symbol.exported,
        })),
      })
      const match = (
        row: (typeof rows)[number],
        resolution: "ambiguous" | "confirmed",
        targetPath?: string,
      ): CodeIndexSchema.ReferenceMatch => ({
        path: row.path,
        line: row.line,
        column: row.column,
        endLine: row.end_line,
        endColumn: row.end_column,
        name: row.name,
        ...(row.member === null ? {} : { member: row.member }),
        kind: row.kind,
        ...(row.enclosing === null ? {} : { enclosing: row.enclosing }),
        resolution,
        ...(targetPath === undefined ? {} : { targetPath }),
      })
      const references: CodeIndexSchema.ReferenceMatch[] = []
      const ambiguous: CodeIndexSchema.AmbiguousReference[] = []
      let unresolved = 0
      for (const row of rows) {
        const resolution = resolve(
          {
            path: row.path,
            name: row.name,
            member: row.member,
            specifier: row.specifier,
            namespace: row.namespace,
            kind: row.kind,
            line: row.line,
            column: row.column,
            endLine: row.end_line,
            endColumn: row.end_column,
            enclosing: row.enclosing,
          },
          languages.get(row.path) ?? "typescript",
        )
        if (resolution.resolution === "confirmed") {
          if (resolution.targetId !== definition.id) continue
          references.push(match(row, "confirmed", resolution.targetPath))
          continue
        }
        if (resolution.resolution === "ambiguous") {
          ambiguous.push({ ...match(row, "ambiguous"), candidates: resolution.candidates })
          continue
        }
        unresolved += 1
      }
      const imports = yield* db
        .select()
        .from(CodeImportTable)
        .where(eq(CodeImportTable.project_id, input.projectID))
        .limit(2_000)
        .all()
        .pipe(Effect.orDie)
      const importers = imports.flatMap((row) =>
        CodeIndexResolve
          .moduleTargets({
            language: languages.get(row.path) ?? "typescript",
            fromPath: row.path,
            specifier: row.specifier,
            files: languages,
          })
          .includes(definition.path)
          ? [
              {
                path: row.path,
                specifier: row.specifier,
                kind: row.kind,
                names: row.names,
                line: row.line,
                column: row.column,
              },
            ]
          : [],
      )
      const limit = Math.min(Math.max(1, input.limit ?? 50), 500)
      return {
        indexed: true,
        definition: toSymbol(definition),
        candidates: found.slice(0, 20).map(toSymbol),
        references: references.slice(0, limit),
        ambiguous: ambiguous.slice(0, 20),
        unresolved,
        imports: importers.slice(0, 200),
        note:
          "Only references that resolve through an import or the enclosing scope are confirmed. Same-name declarations are reported as ambiguous or unresolved, and calls through reflection, string keys, dependency injection containers, or dynamic imports are not detected.",
      } satisfies CodeIndexSchema.ReferenceResult
    })

    /**
     * Direct and transitive callers, derived from reference sites that already resolve to a
     * declaration. The traversal is bounded in depth and size because each level re-queries the
     * references for the previous level's symbols.
     */
    const findCallers = Effect.fn("CodeIndex.findCallers")(function* (
      input: CodeIndexSchema.FindCallersInput,
    ) {
      const depth = Math.min(Math.max(1, input.depth ?? 1), 4)
      const limit = Math.min(Math.max(1, input.limit ?? 100), 500)
      yield* authorize(input.projectID, input.directory)
      const symbols = yield* db
        .select()
        .from(CodeSymbolTable)
        .where(eq(CodeSymbolTable.project_id, input.projectID))
        .all()
        .pipe(Effect.orDie)
      const within = (reference: CodeIndexSchema.ReferenceMatch) =>
        reference.enclosing === undefined
          ? undefined
          : symbols.find(
              (symbol) =>
                symbol.path === reference.path &&
                // A reference records its owner by qualified name, so a method is not confused
                // with a same-named declaration elsewhere in the file.
                symbol.qualified_name === reference.enclosing &&
                symbol.line <= reference.line &&
                reference.line <= symbol.end_line,
            )
      const callers: CodeIndexSchema.CallerNode[] = []
      const seen = new Set<string>()
      let indexed = false
      let target: CodeIndexSchema.SymbolRecord | undefined
      let truncated = false
      let frontier: ReadonlyArray<{ readonly name: string; readonly path?: string; readonly depth: number }> = [
        { name: input.name, path: input.path, depth: 1 },
      ]
      while (frontier.length > 0) {
        const next: { readonly name: string; readonly path?: string; readonly depth: number }[] = []
        for (const current of frontier) {
          const found = yield* findReferences({
            projectID: input.projectID,
            directory: input.directory,
            name: current.name,
            ...(current.path === undefined ? {} : { path: current.path }),
          })
          indexed = indexed || found.indexed
          target = target ?? found.definition
          for (const reference of found.references) {
            if (callers.length >= limit) {
              truncated = true
              break
            }
            const key = `${reference.path}:${reference.line}:${reference.column}:${reference.name}`
            if (seen.has(key)) continue
            seen.add(key)
            const symbol = within(reference)
            callers.push({
              ...(symbol === undefined ? {} : { symbol: toSymbol(symbol) }),
              callSite: { line: reference.line, column: reference.column },
              path: reference.path,
              line: symbol?.line ?? reference.line,
              column: symbol?.column ?? reference.column,
              depth: current.depth,
              resolution: "confirmed",
              ...(reference.targetPath === undefined ? {} : { targetPath: reference.targetPath }),
            })
            // A file-level call site names no caller to follow, so only symbols extend the frontier.
            if (symbol !== undefined && current.depth < depth)
              next.push({ name: symbol.qualified_name, depth: current.depth + 1 })
          }
          if (truncated) break
        }
        if (truncated) break
        frontier = [...new Map(next.map((item) => [item.name, item])).values()]
      }
      return {
        indexed,
        ...(target === undefined ? {} : { target }),
        callers,
        depth,
        truncated,
        note: `Callers are call sites that resolve through an import or the enclosing scope, up to ${depth} level(s) and ${limit} call site(s). Reflection, string keys, dependency-injection containers and dynamic dispatch are not resolved, so this is not an execution-flow proof.`,
      } satisfies CodeIndexSchema.CallerResult
    })

    /**
     * Groups confirmed call and reference evidence by impact class. Tests and Spring endpoints are
     * surfaced separately so a caller list cannot be mistaken for a runtime trace or proof that a
     * test covers the change.
     */
    const analyzeImpact = Effect.fn("CodeIndex.analyzeImpact")(function* (
      input: CodeIndexSchema.FindCallersInput,
    ) {
      const depth = Math.min(Math.max(1, input.depth ?? 2), 4)
      const limit = Math.min(Math.max(1, input.limit ?? 100), 500)
      const callers = yield* findCallers({ ...input, depth, limit })
      const references = yield* findReferences({ ...input, limit })
      if (callers.target === undefined)
        return {
          indexed: callers.indexed,
          direct: [],
          indirect: [],
          potential: [],
          tests: [],
          endpoints: [],
          imports: references.imports,
          unresolved: references.unresolved,
          depth,
          truncated: callers.truncated,
          note:
            references.note ??
            `No indexed definition of "${input.name}" was found. No impact is inferred from a name alone.`,
        } satisfies CodeIndexSchema.ImpactResult

      const callerKeys = new Set(
        callers.callers.map((caller) => `${caller.path}:${caller.callSite.line}:${caller.callSite.column}`),
      )
      const toNode = (
        caller: CodeIndexSchema.CallerNode,
        classification: CodeIndexSchema.ImpactClassification,
      ): CodeIndexSchema.ImpactNode => ({
        ...(caller.symbol === undefined ? {} : { symbol: caller.symbol }),
        path: caller.path,
        line: caller.line,
        column: caller.column,
        depth: caller.depth,
        classification,
        reason: "caller",
        callSite: caller.callSite,
      })
      const isTest = (caller: CodeIndexSchema.CallerNode) =>
        /(^|\/)(?:src\/test|test|tests)(\/|$)/.test(caller.path) ||
        /(?:Test|Tests|IT)\.(?:java|kt|cs)$/.test(caller.path) ||
        /\.(?:test|spec)\.(?:[cm]?[jt]sx?|py)$/.test(caller.path)
      const tests = callers.callers.filter(isTest).map((caller) => toNode(caller, "requires-runtime-verification"))
      const direct = callers.callers
        .filter((caller) => !isTest(caller) && caller.depth === 1)
        .map((caller) => toNode(caller, "directly-affected"))
      const indirect = callers.callers
        .filter((caller) => !isTest(caller) && caller.depth > 1)
        .map((caller) => toNode(caller, "indirectly-affected"))
      const potential = references.references
        .filter((reference) => !callerKeys.has(`${reference.path}:${reference.line}:${reference.column}`))
        .slice(0, limit)
        .map(
          (reference): CodeIndexSchema.ImpactNode => ({
            path: reference.path,
            line: reference.line,
            column: reference.column,
            depth: 0,
            classification: "potentially-affected",
            reason: "reference",
          }),
        )
      const endpoints = [
        ...callers.callers.flatMap((caller) => endpointsOf(caller.symbol, caller.depth)),
        ...endpointsOf(callers.target, 0),
      ].filter(
        (endpoint, index, all) =>
          all.findIndex(
            (candidate) =>
              candidate.handler === endpoint.handler &&
              candidate.httpMethod === endpoint.httpMethod &&
              candidate.route === endpoint.route,
          ) === index,
      )
      return {
        indexed: callers.indexed,
        target: callers.target,
        direct,
        indirect,
        potential,
        tests,
        endpoints,
        imports: references.imports,
        unresolved: references.unresolved,
        depth,
        truncated: callers.truncated,
        note:
          "Impact is built only from references that resolve through an import or the enclosing scope. Direct and indirect callers, test call sites, Spring endpoints and non-call references are classified separately. Reflection, dependency-injection containers, proxies, dynamic dispatch and runtime configuration are not resolved; this is not an execution trace and tests still need to run.",
      } satisfies CodeIndexSchema.ImpactResult
    })

    const getIndexStatus = Effect.fn("CodeIndex.getIndexStatus")(function* (input: CodeIndexSchema.StatusInput) {
      const directory = yield* authorize(input.projectID, input.directory)
      const meta = yield* metaRow(input.projectID)
      const files = yield* countFiles(input.projectID)
      const symbols = yield* countSymbols(input.projectID)
      const grammarMismatch = meta !== undefined && meta.grammar_version !== CodeIndexSchema.GRAMMAR_VERSION
      const versionMismatch = meta !== undefined && meta.index_version !== CodeIndexSchema.INDEX_VERSION
      // An "indexing" row with no live fiber in this process belongs to a previous run.
      const orphaned = meta?.status === "indexing" && !running.has(input.projectID)
      return {
        projectID: input.projectID,
        directory,
        status: orphaned ? "stale" : (meta?.status ?? "idle"),
        indexed: meta !== undefined && files > 0,
        stale: grammarMismatch || versionMismatch || orphaned || meta?.status === "stale" || meta?.status === "failed",
        requiresRebuild: grammarMismatch || versionMismatch,
        files,
        symbols,
        indexVersion: meta?.index_version ?? CodeIndexSchema.INDEX_VERSION,
        grammarVersion: meta?.grammar_version ?? CodeIndexSchema.GRAMMAR_VERSION,
        ...(meta?.time_indexed === null || meta?.time_indexed === undefined
          ? {}
          : { lastIndexed: meta.time_indexed }),
        ...(progress.has(input.projectID) ? { progress: progress.get(input.projectID)! } : {}),
        ...(meta?.error === null || meta?.error === undefined ? {} : { error: meta.error }),
      } satisfies CodeIndexSchema.Status
    })

    const rebuildIndex = Effect.fn("CodeIndex.rebuildIndex")(function* (input: CodeIndexSchema.IndexProjectInput) {
      const directory = yield* authorize(input.projectID, input.directory)
      yield* db.transaction((tx) =>
        Effect.gen(function* () {
          yield* tx.delete(CodeSymbolTable).where(eq(CodeSymbolTable.project_id, input.projectID)).run()
          yield* tx.delete(CodeImportTable).where(eq(CodeImportTable.project_id, input.projectID)).run()
          yield* tx.delete(CodeReferenceTable).where(eq(CodeReferenceTable.project_id, input.projectID)).run()
          yield* tx.delete(CodeFileTable).where(eq(CodeFileTable.project_id, input.projectID)).run()
          yield* tx.delete(CodeIndexMetadataTable).where(eq(CodeIndexMetadataTable.project_id, input.projectID)).run()
        }),
      ).pipe(Effect.orDie)
      return yield* indexProject({ ...input, directory, force: true })
    })

    const cancelIndexing = Effect.fn("CodeIndex.cancelIndexing")(function* (
      input: CodeIndexSchema.CancelInput,
    ) {
      yield* authorize(input.projectID, input.directory)
      const fiber = running.get(input.projectID)
      if (fiber === undefined) return false
      yield* Fiber.interrupt(fiber)
      return true
    })

    const watch = Effect.fn("CodeIndex.watch")(function* (input: CodeIndexSchema.WatchInput) {
      const directory = yield* authorize(input.projectID, input.directory)
      if (watching !== undefined) yield* Fiber.interrupt(watching.fiber)
      watching = undefined
      const excluded = input.excluded ?? []
      const debounce = Duration.millis(Math.max(10, input.debounceMilliseconds ?? 120))
      const pending = new Map<string, "create" | "delete" | "update">()
      let flushing: Fiber.Fiber<unknown, unknown> | undefined

      const flush = Effect.gen(function* () {
        const batch = [...pending.entries()]
        pending.clear()
        const removed: { relative: string; hash: string }[] = []
        for (const [relative, type] of batch) {
          const absolute = path.resolve(directory, relative)
          const exists = yield* fs.exists(absolute).pipe(Effect.orElseSucceed(() => false))
          if (type === "delete") {
            if (exists) continue
            const row = yield* db
              .select({ hash: CodeFileTable.content_hash })
              .from(CodeFileTable)
              .where(and(eq(CodeFileTable.project_id, input.projectID), eq(CodeFileTable.path, relative)))
              .get()
              .pipe(Effect.orDie)
            // Keep the rows until the create half of a possible rename is seen;
            // deleting here would leave rename nothing to move.
            if (row !== undefined) removed.push({ relative, hash: row.hash })
            continue
          }
          if (!exists) continue
          // A rename arrives as a delete plus a create with identical content.
          const content = yield* fs.readFileString(absolute).pipe(Effect.orElseSucceed(() => undefined))
          if (content === undefined) continue
          const hash = Hash.sha256(content)
          const match = removed.findIndex((item) => item.hash === hash)
          if (match >= 0) {
            const source = removed[match]!
            removed.splice(match, 1)
            yield* renameFile({ projectID: input.projectID, directory, from: source.relative, to: relative })
            continue
          }
          yield* indexFile({ projectID: input.projectID, directory, filePath: relative, force: true, excluded })
        }
        for (const item of removed) yield* deleteFileRows(db, input.projectID, item.relative)
      }).pipe(
        Effect.catchCause((cause) => Effect.logWarning("code index flush failed", { projectID: input.projectID, cause })),
      )

      const schedule = Effect.gen(function* () {
        if (flushing !== undefined) return
        flushing = yield* Effect.forkIn(
          Effect.sleep(debounce).pipe(
            Effect.andThen(flush),
            Effect.ensuring(
              Effect.sync(() => {
                flushing = undefined
              }),
            ),
          ),
          scope,
        )
      })

      // One subscription restart loop covers backend hiccups and watcher restarts;
      // a project switch interrupts it in favor of the new directory.
      const loop = watcher
        .subscribe({ path: directory, type: "directory" })
        .pipe(
          Effect.flatMap((stream) =>
            Stream.runForEach(stream, (update) =>
              Effect.sync(() => {
                // Stored paths are project-relative; watcher paths are absolute.
                const relative = relativePath(directory, path.resolve(update.path))
                if (relative !== undefined) pending.set(relative, update.type)
              }).pipe(Effect.andThen(schedule)),
            ),
          ),
          Effect.catchCause((cause) =>
            Effect.logWarning("code index watcher stopped", { projectID: input.projectID, cause }),
          ),
          Effect.repeat(Schedule.spaced("1 second")),
        )

      const fiber = yield* Effect.forkIn(loop, scope)
      watching = { projectID: input.projectID, fiber }
      yield* Effect.logInfo("code index watching", { projectID: input.projectID, directory })
    })

    const unwatch = Effect.gen(function* () {
      if (watching === undefined) return
      yield* Fiber.interrupt(watching.fiber)
      watching = undefined
    })

    return Service.of({
      indexProject,
      indexFile,
      removeFile,
      renameFile,
      findSymbols,
      getFileSymbols,
      findImports,
      findReferences,
      findCallers,
      analyzeImpact,
      getIndexStatus,
      rebuildIndex,
      cancelIndexing,
      watch,
      unwatch,
    })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node, FSUtil.node, Watcher.node] })

function endpointsOf(
  symbol: CodeIndexSchema.SymbolRecord | undefined,
  depth: number,
): CodeIndexSchema.ImpactEndpoint[] {
  const framework = symbol?.framework
  if (symbol === undefined || framework?.framework !== "spring-boot") return []
  return (framework.endpoints ?? []).map((endpoint) => ({
    path: symbol.filePath,
    line: symbol.line,
    handler: symbol.qualifiedName,
    className: symbol.qualifiedName.includes(".")
      ? symbol.qualifiedName.slice(0, symbol.qualifiedName.lastIndexOf("."))
      : symbol.qualifiedName,
    annotation: `@${endpoint.annotation}`,
    httpMethod: endpoint.httpMethod,
    ...(endpoint.path === undefined ? {} : { route: endpoint.path }),
    resolved: endpoint.resolved,
    depth,
  }))
}

function relativePath(directory: string, absolute: string) {
  const relative = path.relative(directory, absolute)
  if (relative === "" || path.isAbsolute(relative) || relative === ".." || relative.startsWith(`..${path.sep}`)) return
  return relative.split(path.sep).join("/")
}

function skipped(relative: string, reason: CodeIndexSchema.FileIndexReason): CodeIndexSchema.FileIndexResult {
  return { path: relative, indexed: false, reason, symbols: 0, imports: 0, references: 0 }
}

function suffix(id: string) {
  const index = id.indexOf("#")
  return index === -1 ? id : id.slice(index + 1)
}

/** Rewrites a stored symbol id after its file moves, preserving the `@n` ordinal. */
function rebase(id: string, from: string, to: string) {
  return id.replace(`:${from}#`, `:${to}#`)
}

function symbolRow(projectID: ProjectSchema.ID, relative: string, symbol: CodeSymbol) {
  return {
    project_id: projectID,
    id: `${symbol.language}:${relative}#${suffix(symbol.id)}`,
    path: relative,
    language: symbol.language,
    name: symbol.name,
    qualified_name: symbol.qualifiedName,
    kind: symbol.kind,
    parent_id: symbol.parentID === undefined ? null : `${symbol.language}:${relative}#${suffix(symbol.parentID)}`,
    signature: symbol.signature,
    visibility: symbol.visibility,
    exported: symbol.exported,
    line: symbol.line,
    column: symbol.column,
    end_line: symbol.endLine,
    end_column: symbol.endColumn,
    decorators: symbol.decorators ?? null,
    framework: symbol.framework ?? null,
    imports: symbol.imports,
  }
}

function toSymbol(row: typeof CodeSymbolTable.$inferSelect): CodeIndexSchema.SymbolRecord {
  return {
    id: row.id,
    filePath: row.path,
    language: row.language,
    name: row.name,
    qualifiedName: row.qualified_name,
    kind: row.kind,
    ...(row.parent_id === null ? {} : { parentID: row.parent_id }),
    signature: row.signature,
    visibility: row.visibility,
    exported: row.exported,
    line: row.line,
    column: row.column,
    endLine: row.end_line,
    endColumn: row.end_column,
    ...(row.decorators === null ? {} : { decorators: row.decorators }),
    ...(row.framework === null ? {} : { framework: row.framework }),
    imports: row.imports,
  }
}
