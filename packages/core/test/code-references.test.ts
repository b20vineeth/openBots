import { describe, expect, test } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { CodeIndex } from "@openbots/core/code-index"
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
  readonly projectID: ProjectSchema.ID
  readonly directory: AbsolutePath
}

const unusedWatcher = Layer.succeed(
  Watcher.Service,
  Watcher.Service.of({ subscribe: () => Effect.die("reference tests do not watch") }),
)

const write = async (root: string, files: Readonly<Record<string, string>>) => {
  for (const [relative, content] of Object.entries(files)) {
    const file = path.join(root, relative)
    await fs.mkdir(path.dirname(file), { recursive: true })
    await fs.writeFile(file, content)
  }
}

const seed = (db: Database.Interface["db"], projectID: ProjectSchema.ID, directory: string) =>
  Effect.gen(function* () {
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
  })

async function withProject<A>(input: {
  readonly files: Readonly<Record<string, string>>
  readonly body: (context: Context) => Effect.Effect<A, unknown>
}): Promise<A> {
  await using tmp = await tmpdir("openbots-code-references-")
  const root = path.join(tmp.path, "project")
  await fs.mkdir(root, { recursive: true })
  await write(root, input.files)
  const configured = Database.configured({ path: path.join(tmp.path, "index.sqlite") })
  const layer = AppNodeBuilder.build(LayerNode.group([CodeIndex.node, configured]), [
    Database.node.replace(configured),
    Watcher.node.replace(unusedWatcher),
  ])
  const projectID = ProjectSchema.ID.make("prj_references")
  // The scope (and the temporary directory) must outlive the run, so await it
  // before returning rather than returning the promise.
  const result = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const index = yield* CodeIndex.Service
        const database = yield* Database.Service
        const directory = AbsolutePath.make(root)
        yield* seed(database.db, projectID, root)
        return yield* input.body({ root, index, db: database.db, projectID, directory })
      }).pipe(Effect.provide(layer)),
    ),
  )
  return result
}

const javaFiles = {
  "src/main/java/com/example/UserService.java": `package com.example;

public class UserService {
  public String findUserById(String id) {
    return id;
  }
}
`,
  "src/main/java/com/example/UserController.java": `package com.example;

import com.example.UserService;

public class UserController {
  private final UserService userService;

  public UserController(UserService userService) {
    this.userService = userService;
  }

  public String get(String id) {
    return userService.findUserById(id);
  }
}
`,
}

describe("code references", () => {
  test("confirms a Java service call through its import", async () => {
    const result = await withProject({
      files: javaFiles,
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.findReferences({ projectID, directory, name: "UserService.findUserById" })
        }),
    })
    expect(result.definition?.filePath).toBe("src/main/java/com/example/UserService.java")
    expect(result.definition?.kind).toBe("method")
    expect(result.references).toHaveLength(1)
    expect(result.references[0]).toMatchObject({
      path: "src/main/java/com/example/UserController.java",
      kind: "call",
      member: "findUserById",
    })
    expect(result.imports.map((item) => item.path)).toContain("src/main/java/com/example/UserController.java")
  })

  test("resolves an aliased TypeScript import used as JSX", async () => {
    const result = await withProject({
      files: {
        "src/Button.tsx": `export function Button() {
  return <button>ok</button>
}
`,
        "src/App.tsx": `import { Button as Primary } from "./Button"

export function App() {
  return <Primary />
}
`,
      },
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.findReferences({ projectID, directory, name: "Button" })
        }),
    })
    expect(result.definition?.filePath).toBe("src/Button.tsx")
    expect(result.references).toHaveLength(1)
    expect(result.references[0]).toMatchObject({ path: "src/App.tsx", kind: "jsx", resolution: "confirmed" })
  })

  test("reports a bare specifier that resolves to more than one file as ambiguous", async () => {
    const result = await withProject({
      files: {
        "src/ui.ts": `export function Widget() {
  return "ts"
}
`,
        "src/ui.tsx": `export function Widget() {
  return <div />
}
`,
        "src/App.ts": `import { Widget } from "./ui"

export function App() {
  return Widget()
}
`,
      },
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.findReferences({ projectID, directory, name: "Widget" })
        }),
    })
    expect(result.definition).toBeDefined()
    expect(result.ambiguous).toHaveLength(1)
    expect(result.ambiguous[0]?.candidates).toHaveLength(2)
    expect(result.references).toHaveLength(0)
  })

  test("never confirms a same-name declaration that is not imported", async () => {
    const result = await withProject({
      files: {
        "src/service.ts": `export function compute(input: number) {
  return input * 2
}
`,
        "src/caller.ts": `export function run() {
  return compute(2)
}
`,
      },
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.findReferences({ projectID, directory, name: "compute" })
        }),
    })
    expect(result.definition?.filePath).toBe("src/service.ts")
    expect(result.references).toHaveLength(0)
    expect(result.unresolved).toBeGreaterThan(0)
  })

  test("resolves Python relative imports and Go package selectors", async () => {
    const result = await withProject({
      files: {
        "pkg/store.py": `class Store:
    pass
`,
        "pkg/api.py": `from .store import Store as S

value = S()
`,
        "cache/cache.go": `package cache

func Get() string {
	return "cached"
}
`,
        "app/main.go": `package main

import "example.com/app/cache"

func main() {
	_ = cache.Get()
}
`,
      },
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          const python = yield* index.findReferences({ projectID, directory, name: "Store" })
          const go = yield* index.findReferences({ projectID, directory, name: "Get" })
          return { python, go }
        }),
    })
    expect(result.python.references.map((item) => item.path)).toEqual(["pkg/api.py"])
    expect(result.python.references[0]?.kind).toBe("call")
    expect(result.go.references.map((item) => item.path)).toEqual(["app/main.go"])
    expect(result.go.references[0]?.kind).toBe("call")
  })

  test("updates stored references when a file is reindexed", async () => {
    const result = await withProject({
      files: {
        "src/UserService.ts": `export class UserService {
  find(id: string) {
    return id
  }

  findAll() {
    return []
  }
}
`,
        "src/Controller.ts": `import { UserService } from "./UserService"

export function run(service: UserService) {
  return service.find("1")
}
`,
      },
      body: ({ index, projectID, directory, root }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          const before = yield* index.findReferences({ projectID, directory, name: "UserService.find" })
          yield* Effect.promise(() =>
            fs.writeFile(
              path.join(root, "src/Controller.ts"),
              `import { UserService } from "./UserService"

export function run(service: UserService) {
  return service.findAll()
}
`,
            ),
          )
          yield* index.indexFile({ projectID, directory, filePath: "src/Controller.ts" })
          const after = yield* index.findReferences({ projectID, directory, name: "UserService.find" })
          const moved = yield* index.findReferences({ projectID, directory, name: "UserService.findAll" })
          return { before, after, moved }
        }),
    })
    expect(result.before.references).toHaveLength(1)
    expect(result.after.references).toHaveLength(0)
    expect(result.moved.references).toHaveLength(1)
  })

  test("does not leak references across projects", async () => {
    const result = await withProject({
      files: {
        "a/Service.ts": `export class Service {
  run() {
    return 1
  }
}
`,
        "a/Use.ts": `import { Service } from "./Service"

export function useA(service: Service) {
  return service.run()
}
`,
      },
      body: ({ index, projectID, directory, root, db }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          const other = path.join(root, "other")
          yield* Effect.promise(() =>
            write(other, {
              "b/Service.ts": `export class Service {
  run() {
    return 2
  }
}
`,
              "b/Use.ts": `import { Service } from "./Service"

export function useB(service: Service) {
  return service.run()
}
`,
            }),
          )
          const otherID = ProjectSchema.ID.make("prj_other")
          yield* seed(db, otherID, other)
          yield* index.indexProject({ projectID: otherID, directory: AbsolutePath.make(other) })
          const first = yield* index.findReferences({ projectID, directory, name: "Service.run" })
          const second = yield* index.findReferences({
            projectID: otherID,
            directory: AbsolutePath.make(other),
            name: "Service.run",
          })
          return { first, second }
        }),
    })
    expect(result.first.references.map((item) => item.path)).toEqual(["a/Use.ts"])
    expect(result.second.references.map((item) => item.path)).toEqual(["b/Use.ts"])
  })
})
