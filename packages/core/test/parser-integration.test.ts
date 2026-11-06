import { afterAll, describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { sql } from "drizzle-orm"
import { Effect, Layer, PubSub, Stream, type Scope } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { CodeIndex } from "@openbots/core/code-index"
import { CodeIndexSchema } from "@openbots/core/code-index/schema"
import { Database } from "@openbots/core/database/database"
import { Watcher } from "@openbots/core/filesystem/watcher"
import { CodeParser } from "@openbots/core/parser/code"
import { ProjectSchema } from "@openbots/core/project/schema"
import { ProjectTable } from "@openbots/core/project/sql"
import { WorktreeTable } from "@openbots/core/worktree/sql"
import { AbsolutePath } from "@openbots/core/schema"
import { tmpdir } from "./fixture/tmpdir"

const java = [
  "package com.example.shop;",
  "",
  "import org.springframework.web.bind.annotation.GetMapping;",
  "",
  "@RestController",
  "public class OrderController {",
  '  @GetMapping("/orders")',
  "  public String list() {",
  '    return "";',
  "  }",
  "}",
].join("\n")

const javascript = [
  'import { readFile } from "node:fs/promises"',
  'const fs = require("node:fs")',
  'export { helper } from "./helper"',
  "",
  "export function load(file) {",
  '  return readFile(file, "utf8")',
  "}",
  "",
  'export const App = () => <div className="app">{load("x")}</div>',
].join("\n")

const typescript = [
  'import type { Model } from "./model"',
  "",
  "export interface Store {",
  "  get(id: string): string | undefined",
  "}",
  "",
  "export enum Kind {",
  "  A,",
  "}",
  "",
  "export class MemoryStore implements Store {",
  "  get(id: string) {",
  "    return undefined",
  "  }",
  "}",
].join("\n")

const tsx = [
  'import { useContext } from "react"',
  "",
  "type BadgeProps = { label: string }",
  "",
  "export function Badge({ label }: BadgeProps) {",
  "  const theme = useContext(ThemeContext)",
  "  return <span>{label}{theme}</span>",
  "}",
  "",
  "export const Panel = () => (",
  "  <section>",
  "    <Badge label=\"x\" />",
  "  </section>",
  ")",
].join("\n")

const python = [
  "import json",
  "from pathlib import Path",
  "",
  "class Store:",
  "    def load(self, key):",
  "        return key",
  "",
  "@staticmethod",
  "def reset():",
  "    pass",
].join("\n")

const go = [
  "package cache",
  "",
  "import (",
  '  "sync"',
  ")",
  "",
  "type Cache struct {",
  "  mu sync.Mutex",
  "}",
  "",
  "func (c *Cache) Get(key string) string {",
  "  return key",
  "}",
  "",
  "func New() *Cache { return &Cache{} }",
].join("\n")

const sqlSchema = [
  "CREATE TABLE orders (",
  "  id INT PRIMARY KEY,",
  "  total INT",
  ");",
  "",
  "CREATE INDEX orders_total_idx ON orders (total);",
  "",
  "CREATE VIEW big_orders AS SELECT * FROM orders;",
].join("\n")

type Fixture = {
  readonly file: string
  readonly source: string
  readonly symbols: readonly (readonly [string, string, number?])[]
  readonly imports: readonly string[]
}

const fixtures: readonly Fixture[] = [
  {
    file: "OrderController.java",
    source: java,
    symbols: [
      ["OrderController", "class"],
      ["list", "method"],
    ],
    imports: ["org.springframework.web.bind.annotation.GetMapping"],
  },
  {
    file: "sample.jsx",
    source: javascript,
    symbols: [
      ["load", "function", 5],
      ["App", "component", 9],
    ],
    imports: ["node:fs/promises", "./helper"],
  },
  {
    file: "store.ts",
    source: typescript,
    symbols: [
      ["Store", "interface"],
      ["Kind", "enum"],
      ["MemoryStore", "class", 11],
      ["get", "method"],
    ],
    imports: ["./model"],
  },
  {
    file: "Panel.tsx",
    source: tsx,
    symbols: [
      ["Badge", "component", 5],
      ["Panel", "component", 10],
    ],
    imports: ["react"],
  },
  {
    file: "store.py",
    source: python,
    symbols: [
      ["Store", "class", 4],
      ["load", "method"],
      ["reset", "function"],
    ],
    imports: ["json", "pathlib"],
  },
  {
    file: "cache.go",
    source: go,
    symbols: [
      ["cache", "package", 1],
      ["Cache", "struct", 7],
      ["Get", "method", 11],
      ["New", "function", 15],
    ],
    imports: ["sync"],
  },
  {
    file: "orders.sql",
    source: sqlSchema,
    symbols: [
      ["orders", "table", 1],
      ["big_orders", "view", 8],
    ],
    imports: [],
  },
]

const parse = (input: CodeParser.ParseInput) => Effect.runPromise(CodeParser.parseFile(input))

afterAll(async () => {
  await Effect.runPromise(CodeParser.dispose())
})

describe("parser end-to-end", () => {
  for (const fixture of fixtures) {
    test(`parses ${fixture.file} with accurate ranges and imports`, async () => {
      const result = await parse({ filePath: fixture.file, content: fixture.source })
      expect(result.hasErrors).toBe(false)
      expect(result.diagnostics).toEqual([])
      expect(result.language).toBe(CodeParser.detectLanguage(fixture.file)!)

      for (const [name, kind, line] of fixture.symbols) {
        const symbol = result.symbols.find((candidate) => candidate.name === name && candidate.kind === kind)
        expect(symbol).toBeDefined()
        if (line !== undefined) expect(symbol?.line).toBe(line)
      }

      const lines = fixture.source.split("\n")
      for (const symbol of result.symbols) {
        // The reported range must stay inside the file and contain its own
        // declaration; otherwise edits guided by the outline would land wrong.
        expect(symbol.line).toBeGreaterThanOrEqual(1)
        expect(symbol.endLine).toBeGreaterThanOrEqual(symbol.line)
        expect(symbol.endLine).toBeLessThanOrEqual(lines.length)
        expect(lines.slice(symbol.line - 1, symbol.endLine).join("\n")).toContain(symbol.name)
        expect(symbol.qualifiedName.length).toBeGreaterThan(0)
        expect(symbol.signature.length).toBeGreaterThan(0)
      }

      expect(result.imports.map((item) => item.specifier).toSorted()).toEqual([...fixture.imports].toSorted())
    })
  }

  test("extracts Spring Boot controller metadata and route", async () => {
    const result = await parse({ filePath: "OrderController.java", content: java })
    expect(result.symbols.find((symbol) => symbol.name === "OrderController")?.framework).toMatchObject({
      framework: "spring-boot",
      role: "rest-controller",
    })
    // Tree-sitter reports the annotation name without its leading `@`.
    expect(result.symbols.find((symbol) => symbol.name === "list")?.framework).toMatchObject({
      framework: "spring-boot",
      role: "handler",
      endpoints: [{ annotation: "GetMapping", httpMethod: "GET", path: "/orders", resolved: true }],
    })
  })

  test("extracts React component roles, props, hooks, and providers", async () => {
    const result = await parse({ filePath: "Panel.tsx", content: tsx })
    expect(result.symbols.find((symbol) => symbol.name === "Badge")?.framework).toMatchObject({
      framework: "react",
      role: "component",
      component: "function",
      hooks: ["useContext"],
    })
    expect(result.symbols.find((symbol) => symbol.name === "BadgeProps")?.framework).toMatchObject({
      framework: "react",
      role: "props",
    })
  })

  test("reports static, re-export, and type-only imports", async () => {
    const result = await parse({ filePath: "sample.jsx", content: javascript })
    const bySpecifier = new Map(result.imports.map((item) => [item.specifier, item]))
    expect(bySpecifier.get("node:fs/promises")).toMatchObject({ kind: "import", names: ["readFile"], line: 1 })
    expect(bySpecifier.get("./helper")?.kind).toBe("export-from")
    const typed = await parse({ filePath: "store.ts", content: typescript })
    expect(typed.imports).toEqual([{ specifier: "./model", kind: "import", names: ["Model"], line: 1, column: 1 }])
  })

  test("flags unsupported SQL dialect constructs instead of guessing", async () => {
    const result = await parse({ filePath: "proc.sql", content: "CREATE PROCEDURE p() BEGIN SELECT 1; END;\n" })
    expect(result.unsupported).toContain("CREATE PROCEDURE is not supported by the bundled grammar")
    expect(result.hasErrors).toBe(true)
  })

  test("keeps malformed input bounded and diagnostic", async () => {
    const result = await parse({
      filePath: "broken.ts",
      content: `export function broken( {\n${"const value = ".repeat(200)}`,
    })
    expect(result.hasErrors).toBe(true)
    expect(result.diagnostics.length).toBeGreaterThan(0)
    expect(result.diagnostics.length).toBeLessThanOrEqual(100)
  })
})

type Context = {
  readonly root: string
  readonly index: CodeIndex.Interface
  readonly db: Database.Interface["db"]
}

const makeWatcher = () => {
  const pubsub = Effect.runSync(PubSub.unbounded<Watcher.Update>())
  return Watcher.Service.of({ subscribe: () => Effect.succeed(Stream.fromPubSub(pubsub)) })
}

async function withIndex<A>(body: (context: Context) => Effect.Effect<A, unknown, Scope.Scope>): Promise<A> {
  await using tmp = await tmpdir("openbots-parser-integration-")
  const configured = Database.configured({ path: path.join(tmp.path, "index.sqlite") })
  const layer = AppNodeBuilder.build(LayerNode.group([CodeIndex.node, configured]), [
    Database.node.replace(configured),
    Watcher.node.replace(Layer.succeed(Watcher.Service, makeWatcher())),
  ])
  // The result is awaited before returning: `await using` disposes the temp
  // directory on function exit, which would otherwise race the open database.
  const result = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const index = yield* CodeIndex.Service
        const database = yield* Database.Service
        return yield* body({ root: tmp.path, index, db: database.db })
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
  "src/a.ts": 'import { readFile } from "node:fs/promises"\nexport function alpha() {}\nexport class Beta {}\n',
  "lib/c.go": "package lib\n\nfunc Gamma() {}\n",
  "src/b.py": "def beta():\n    pass\n",
}

describe("code index end-to-end", () => {
  test("indexes cold, reuses warm, updates incrementally, and prunes deletions", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "lifecycle")
        for (const [relative, content] of Object.entries(sample)) yield* write(path.join(directory, relative), content)
        const projectID = yield* seed(db, "lifecycle", directory)
        const scope = { projectID, directory: AbsolutePath.make(directory) }

        const cold = yield* index.indexProject(scope)
        const warm = yield* index.indexProject(scope)
        const upper = yield* index.findSymbols({ ...scope, query: "ALPHA" })
        const imports = yield* index.findImports({ ...scope, specifier: "node:fs" })

        yield* write(path.join(directory, "src/a.ts"), "export function omega() {}\n")
        const incremental = yield* index.indexFile({ ...scope, filePath: "src/a.ts" })
        const omega = yield* index.findSymbols({ ...scope, query: "omega" })
        const alpha = yield* index.findSymbols({ ...scope, query: "alpha" })

        yield* Effect.promise(() => fs.rm(path.join(directory, "src/b.py")))
        const pruned = yield* index.indexProject(scope)
        const beta = yield* index.findSymbols({ ...scope, query: "beta" })
        return { cold, warm, upper, imports, incremental, omega, alpha, pruned, beta }
      }),
    )
    expect(result.cold.status).toBe("ready")
    expect(result.cold.filesIndexed).toBe(3)
    expect(result.cold.symbols).toBe(5)
    expect(result.warm.filesIndexed).toBe(0)
    expect(result.warm.filesSkipped).toBe(3)
    // SQLite LIKE is ASCII case-insensitive, which the tool descriptions promise.
    expect(result.upper.map((symbol) => symbol.name)).toEqual(["alpha"])
    expect(result.imports.map((item) => item.path)).toEqual(["src/a.ts"])
    expect(result.incremental).toMatchObject({ indexed: true, symbols: 1 })
    expect(result.omega).toHaveLength(1)
    expect(result.alpha).toHaveLength(0)
    expect(result.pruned.filesRemoved).toBe(1)
    expect(result.beta).toHaveLength(0)
  })

  test("keeps source text out of the index tables", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "privacy-2")
        const secret = "sk-live-abcdef123456"
        yield* write(
          path.join(directory, "src/secret.ts"),
          `export function leak() {\n  return "${secret}"\n}\n`,
        )
        const projectID = yield* seed(db, "privacy-2", directory)
        const scope = { projectID, directory: AbsolutePath.make(directory) }
        yield* index.indexProject(scope)
        const columns = yield* db
          .all<{ name: string }>(sql`SELECT name FROM pragma_table_info('code_file')`)
          .pipe(Effect.orDie)
        const leaked = yield* db
          .all<{ count: number }>(sql`SELECT count(*) AS count FROM code_symbol WHERE signature LIKE '%sk-live%'`)
          .pipe(Effect.orDie)
        return { columns: columns.map((column) => column.name), leaked: Number(leaked[0]?.count ?? 0) }
      }),
    )
    expect(result.columns).not.toContain("content")
    expect(result.columns).toContain("content_hash")
    expect(result.leaked).toBe(0)
  })

  test("rejects traversal and absolute paths outside the project", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "traversal")
        const outside = path.join(root, "outside")
        yield* write(path.join(directory, "src/kept.ts"), "export const kept = 1\n")
        yield* write(path.join(outside, "Secret.java"), "public class Secret {}\n")
        const projectID = yield* seed(db, "traversal", directory)
        const scope = { projectID, directory: AbsolutePath.make(directory) }
        const relative = yield* Effect.flip(index.indexFile({ ...scope, filePath: "../outside/Secret.java" }))
        const absolute = yield* Effect.flip(
          index.indexFile({ ...scope, filePath: path.join(outside, "Secret.java") }),
        )
        const summary = yield* index.indexProject(scope)
        const secret = yield* index.findSymbols({ ...scope, query: "Secret" })
        return { relative, absolute, summary, secret }
      }),
    )
    expect(result.relative).toBeInstanceOf(CodeIndexSchema.InvalidPathError)
    expect(result.absolute).toBeInstanceOf(CodeIndexSchema.InvalidPathError)
    expect(result.summary.filesIndexed).toBe(1)
    expect(result.secret).toHaveLength(0)
  })

  test("does not follow links out of the project", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "links")
        const outside = path.join(root, "outside-links")
        yield* write(path.join(directory, "src/kept.ts"), "export const kept = 1\n")
        yield* write(path.join(outside, "outside.py"), "def outsideSecret():\n    pass\n")
        const linked = yield* Effect.promise(async () => {
          try {
            await fs.symlink(outside, path.join(directory, "linked"), "junction")
            return true
          } catch {
            return false
          }
        })
        const fileLink = yield* Effect.promise(async () => {
          try {
            await fs.symlink(path.join(outside, "outside.py"), path.join(directory, "linked.py"), "file")
            return true
          } catch {
            return false
          }
        })
        const projectID = yield* seed(db, "links", directory)
        const scope = { projectID, directory: AbsolutePath.make(directory) }
        const summary = yield* index.indexProject(scope)
        const outsideSymbols = yield* index.findSymbols({ ...scope, query: "outsideSecret" })
        const direct = fileLink
          ? yield* Effect.flip(index.indexFile({ ...scope, filePath: "linked.py" }))
          : undefined
        return { linked, fileLink, summary, outsideSymbols, direct }
      }),
    )
    // A directory junction is the portable way to test link traversal on Windows;
    // when the host forbids creating one, the case is reported as unverified.
    if (result.linked) {
      expect(result.summary.filesIndexed).toBe(1)
      expect(result.outsideSymbols).toHaveLength(0)
    }
    if (result.fileLink) expect(result.direct).toBeInstanceOf(CodeIndexSchema.InvalidPathError)
  })

  test("excludes sensitive files, build output, and dependencies", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "sensitive")
        yield* write(path.join(directory, "src/kept.ts"), "export const kept = 1\n")
        for (const relative of [".env", ".env.local", "keys/id_rsa", "certs/server.pem", ".netrc"])
          yield* write(path.join(directory, relative), "SECRET=1\n")
        for (const relative of ["node_modules/dependency/index.ts", "dist/bundle.ts", "build/output.ts"])
          yield* write(path.join(directory, relative), "export const dependency = 1\n")
        const projectID = yield* seed(db, "sensitive", directory)
        const scope = { projectID, directory: AbsolutePath.make(directory) }
        const summary = yield* index.indexProject(scope)
        const env = yield* index.indexFile({ ...scope, filePath: ".env" })
        const key = yield* index.indexFile({ ...scope, filePath: "keys/id_rsa" })
        const dependency = yield* index.indexFile({ ...scope, filePath: "node_modules/dependency/index.ts" })
        const symbols = yield* index.findSymbols({ ...scope, query: "dependency" })
        return { summary, env, key, dependency, symbols }
      }),
    )
    expect(result.summary.filesIndexed).toBe(1)
    expect(result.env.reason).toBe("excluded")
    expect(result.key.reason).toBe("excluded")
    expect(result.dependency.reason).toBe("excluded")
    expect(result.symbols).toHaveLength(0)
  })

  test("bounds oversized files, run size, and result counts", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "bounds")
        yield* write(path.join(directory, "src/large.ts"), `export const large = "${"x".repeat(400)}"\n`)
        for (let position = 0; position < 30; position++)
          yield* write(path.join(directory, `src/generated${position}.ts`), `export const value${position} = 1\n`)
        const projectID = yield* seed(db, "bounds", directory)
        const scope = { projectID, directory: AbsolutePath.make(directory) }
        const oversized = yield* index.indexFile({ ...scope, filePath: "src/large.ts", maxFileBytes: 128 })
        const summary = yield* index.indexProject({ ...scope, maxFiles: 10, maxFileBytes: 128 })
        const capped = yield* index.findSymbols({ ...scope, limit: 10_000 })
        const imports = yield* index.findImports({ ...scope, limit: 10_000 })
        return { oversized, summary, capped, imports }
      }),
    )
    expect(result.oversized.reason).toBe("too-large")
    expect(result.summary.filesIndexed).toBeLessThanOrEqual(10)
    expect(result.capped.length).toBeLessThanOrEqual(500)
    expect(result.imports.length).toBeLessThanOrEqual(500)
  })

  test("indexes malformed siblings without failing the pass", async () => {
    const result = await withIndex(({ root, index, db }) =>
      Effect.gen(function* () {
        const directory = path.join(root, "malformed")
        yield* write(path.join(directory, "src/broken.ts"), "export function broken( {\n")
        yield* write(path.join(directory, "src/good.ts"), "export function good() {}\n")
        const projectID = yield* seed(db, "malformed", directory)
        const scope = { projectID, directory: AbsolutePath.make(directory) }
        const summary = yield* index.indexProject(scope)
        const status = yield* index.getIndexStatus(scope)
        const good = yield* index.findSymbols({ ...scope, query: "good" })
        return { summary, status, good }
      }),
    )
    expect(result.summary.status).toBe("ready")
    expect(result.summary.filesFailed).toBe(0)
    expect(result.status.files).toBe(2)
    expect(result.good).toHaveLength(1)
  })
})
