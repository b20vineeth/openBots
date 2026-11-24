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
  readonly projectID: ProjectSchema.ID
  readonly directory: AbsolutePath
}

const unusedWatcher = Layer.succeed(
  Watcher.Service,
  Watcher.Service.of({ subscribe: () => Effect.die("caller tests do not watch") }),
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
  await using tmp = await tmpdir("openbots-code-callers-")
  const root = path.join(tmp.path, "project")
  await fs.mkdir(root, { recursive: true })
  await write(root, input.files)
  const configured = Database.configured({ path: path.join(tmp.path, "index.sqlite") })
  const layer = AppNodeBuilder.build(LayerNode.group([CodeIndex.node, configured]), [
    Database.node.replace(configured),
    Watcher.node.replace(unusedWatcher),
  ])
  const projectID = ProjectSchema.ID.make("prj_callers")
  const result = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const index = yield* CodeIndex.Service
        const database = yield* Database.Service
        const directory = AbsolutePath.make(root)
        yield* seed(database.db, projectID, root)
        return yield* input.body({ root, index, projectID, directory })
      }).pipe(Effect.provide(layer)),
    ),
  )
  return result
}

const javaFiles = {
  "src/main/java/com/example/UserService.java": `package com.example;

public class UserService {
  public String findProfile(String id) {
    return findUserById(id);
  }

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
    return userService.findProfile(id);
  }
}
`,
}

const impactFiles = {
  "src/main/java/com/example/UserRepository.java": `package com.example;

import org.springframework.stereotype.Repository;

@Repository
public class UserRepository {
  public String findById(String id) {
    return id;
  }
}
`,
  "src/main/java/com/example/UserService.java": `package com.example;

import com.example.UserRepository;
import org.springframework.stereotype.Service;

@Service
public class UserService {
  private final UserRepository repository;

  public UserService(UserRepository repository) {
    this.repository = repository;
  }

  public String load(String id) {
    return repository.findById(id);
  }
}
`,
  "src/main/java/com/example/UserController.java": `package com.example;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/users")
public class UserController {
  private final UserService service;

  public UserController(UserService service) {
    this.service = service;
  }

  @GetMapping("/{id}")
  public String get(String id) {
    return service.load(id);
  }
}
`,
  "src/test/java/com/example/UserServiceTest.java": `package com.example;

import com.example.UserService;

public class UserServiceTest {
  public String testLoad(UserService service) {
    return service.load("1");
  }
}
`,
}

describe("code impact", () => {
  test("classifies direct callers, indirect callers, tests and Spring endpoints", async () => {
    const result = await withProject({
      files: impactFiles,
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.analyzeImpact({
            projectID,
            directory,
            name: "UserRepository.findById",
            depth: 2,
          })
        }),
    })

    expect(result.indexed).toBe(true)
    expect(result.target?.qualifiedName).toBe("UserRepository.findById")
    expect(result.direct.map((item) => item.symbol?.qualifiedName)).toEqual(["UserService.load"])
    expect(result.direct[0]?.classification).toBe("directly-affected")
    expect(result.indirect.map((item) => item.symbol?.qualifiedName)).toEqual(["UserController.get"])
    expect(result.indirect[0]?.classification).toBe("indirectly-affected")
    expect(result.tests.map((item) => item.symbol?.qualifiedName)).toEqual(["UserServiceTest.testLoad"])
    expect(result.tests[0]?.classification).toBe("requires-runtime-verification")
    expect(result.endpoints).toContainEqual(
      expect.objectContaining({
        handler: "UserController.get",
        httpMethod: "GET",
        route: "/api/users/{id}",
        depth: 2,
      }),
    )
    expect(result.imports.map((item) => item.path)).toContain("src/main/java/com/example/UserService.java")
    expect(result.unresolved).toBe(0)
    expect(result.truncated).toBe(false)
    expect(result.note).toContain("not an execution trace")
  })

  test("returns no impact for an unknown declaration instead of guessing", async () => {
    const result = await withProject({
      files: impactFiles,
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.analyzeImpact({ projectID, directory, name: "UserRepository.deleteEverything" })
        }),
    })

    expect(result.target).toBeUndefined()
    expect(result.direct).toEqual([])
    expect(result.indirect).toEqual([])
    expect(result.tests).toEqual([])
    expect(result.endpoints).toEqual([])
    expect(result.note).toContain("No indexed definition")
  })
})

describe("code callers", () => {
  test("lists the method that calls a declaration directly", async () => {
    const result = await withProject({
      files: javaFiles,
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.findCallers({ projectID, directory, name: "UserService.findUserById" })
        }),
    })

    expect(result.indexed).toBe(true)
    expect(result.target?.qualifiedName).toBe("UserService.findUserById")
    expect(result.depth).toBe(1)
    expect(result.truncated).toBe(false)
    expect(result.callers).toHaveLength(1)
    expect(result.callers[0]?.symbol?.name).toBe("findProfile")
    expect(result.callers[0]?.symbol?.kind).toBe("method")
    expect(result.callers[0]?.path).toBe("src/main/java/com/example/UserService.java")
    expect(result.callers[0]?.resolution).toBe("confirmed")
    expect(result.callers[0]?.depth).toBe(1)
    expect(result.callers[0]?.callSite.line).toBeGreaterThan(0)
  })

  test("follows callers transitively within the requested depth", async () => {
    const result = await withProject({
      files: javaFiles,
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.findCallers({
            projectID,
            directory,
            name: "UserService.findUserById",
            depth: 2,
          })
        }),
    })

    expect(result.depth).toBe(2)
    expect(result.callers.map((caller) => `${caller.depth}:${caller.symbol?.name ?? caller.path}`).sort()).toEqual([
      "1:findProfile",
      "2:get",
    ])
    expect(result.callers.find((caller) => caller.depth === 2)?.path).toBe(
      "src/main/java/com/example/UserController.java",
    )
  })

  test("bounds the traversal and says it did", async () => {
    const result = await withProject({
      files: javaFiles,
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.findCallers({
            projectID,
            directory,
            name: "UserService.findUserById",
            depth: 99,
            limit: 1,
          })
        }),
    })

    expect(result.depth).toBe(4)
    expect(result.callers).toHaveLength(1)
    expect(result.truncated).toBe(true)
  })

  test("reports an unknown declaration instead of inventing callers", async () => {
    const result = await withProject({
      files: javaFiles,
      body: ({ index, projectID, directory }) =>
        Effect.gen(function* () {
          yield* index.indexProject({ projectID, directory })
          return yield* index.findCallers({ projectID, directory, name: "UserService.deleteEverything" })
        }),
    })

    expect(result.target).toBeUndefined()
    expect(result.callers).toEqual([])
    expect(result.note).toContain("Callers are call sites")
  })
})
