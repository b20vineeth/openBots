import { describe, expect } from "bun:test"
import fs from "node:fs/promises"
import path from "node:path"
import { Effect, Layer, type Scope } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { FSUtil } from "@openbots/util/fs-util"
import { CodeIndex } from "@openbots/core/code-index"
import { Database } from "@openbots/core/database/database"
import { FileAccess } from "@openbots/core/file-access"
import { Watcher } from "@openbots/core/filesystem/watcher"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { ProjectSchema } from "@openbots/core/project/schema"
import { ProjectTable } from "@openbots/core/project/sql"
import { ProjectRoots } from "@openbots/core/project-roots"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { Tool } from "@openbots/core/tool"
import { CodeTool } from "@openbots/core/tool/plugin/code"
import { WorktreeTable } from "@openbots/core/worktree/sql"
import { location } from "./fixture/location"
import { tmpdir, tmpdirScoped } from "./fixture/tmpdir"
import { it } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolDefinitions, toolIdentity, type ToolExecution } from "./lib/tool"

const codeToolNode = makeLocationNode({
  name: "test/code-tool-plugin",
  layer: Layer.effectDiscard(registerToolPlugin(CodeTool.Plugin)),
  deps: [Tool.node, CodeIndex.node, Location.node, FileAccess.node, FSUtil.node, Permission.node],
})

// These tests exercise the single-location boundary; project folders are empty.
const noProjectRoots = ProjectRoots.node.replace(
  Layer.succeed(
    ProjectRoots.Service,
    ProjectRoots.Service.of({ forSession: () => Effect.succeed({ projectID: undefined, folders: [] }) }),
  ),
)

const unusedWatcher = Layer.succeed(
  Watcher.Service,
  Watcher.Service.of({ subscribe: () => Effect.die("code tools do not watch in these tests") }),
)

const sessionID = Session.ID.make("ses_code_tool_test")

const names = [
  "code_analyze_impact",
  "code_find_callers",
  "code_find_definition",
  "code_find_imports",
  "code_find_references",
  "code_find_react_components",
  "code_find_spring_endpoints",
  "code_find_symbol",
  "code_get_index_status",
  "code_get_symbol_context",
  "code_index_project",
  "code_list_symbols",
  "code_log_analyze",
  "code_parse_file",
  "code_repository_overview",
  "code_sql_analyze",
] as const

const call = (name: (typeof names)[number], input: unknown) => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id: `call-${name}`, name, input },
})

const write = (root: string, files: Readonly<Record<string, string>>) =>
  Effect.tryPromise(async () => {
    for (const [relative, content] of Object.entries(files)) {
      const file = path.join(root, relative)
      await fs.mkdir(path.dirname(file), { recursive: true })
      await fs.writeFile(file, content)
    }
  })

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

type Harness = {
  readonly registry: Tool.Interface
  readonly index: CodeIndex.Interface
  readonly db: Database.Interface["db"]
}

const withCodeTools = <A, E>(input: {
  readonly directory: string
  readonly projectID?: ProjectSchema.ID
  readonly body: (harness: Harness) => Effect.Effect<A, E>
  readonly assert?: Permission.Interface["assert"]
  readonly index?: Layer.Layer<CodeIndex.Service>
}): Effect.Effect<A, E, Scope.Scope> =>
  Effect.gen(function* () {
    const projectID = input.projectID ?? ProjectSchema.ID.make("code-tool-test")
    const configured = Database.configured({ path: path.join(input.directory, "index.sqlite") })
    const layer = AppNodeBuilder.build(LayerNode.group([CodeIndex.node, Tool.node, configured, codeToolNode]), [
      Location.node.replace(
        Layer.succeed(
          Location.Service,
          Location.Service.of({
            ...location({ directory: AbsolutePath.make(input.directory) }),
            project: {
              id: projectID,
              directory: AbsolutePath.make(input.directory),
              canonical: AbsolutePath.make(input.directory),
            },
          }),
        ),
      ),
      Permission.node.replace(permissionLayer({ assert: input.assert ?? (() => Effect.void) })),
      Database.node.replace(configured),
      Watcher.node.replace(unusedWatcher),
      noProjectRoots,
      ...(input.index === undefined ? [] : [CodeIndex.node.replace(input.index)]),
    ])
    return yield* Effect.gen(function* () {
      const registry = yield* Tool.Service
      const index = yield* CodeIndex.Service
      const database = yield* Database.Service
      return yield* input.body({ registry, index, db: database.db })
    }).pipe(Effect.provide(layer))
  })

const java = `package com.example.api;

import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RestController;

@RestController
@RequestMapping("/api/users")
public class UserController {
  @GetMapping("/{id}")
  public String find(String id) {
    return id;
  }
}
`

const react = `import { createContext, useContext } from "react"

export const UserContext = createContext<string | undefined>(undefined)

type UserListProps = { title: string }

export function UserList({ title }: UserListProps) {
  const user = useContext(UserContext)
  return <div>{title}{user}</div>
}
`

const text = (result: ToolExecution) =>
  result.content?.[0]?.type === "text" ? result.content[0].text : ""

describe("code tools", () => {
  it.live("registers every code tool with selection-oriented descriptions", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* withCodeTools({
        directory: tmp.path,
        body: ({ registry }) =>
          Effect.gen(function* () {
            const definitions = yield* toolDefinitions(registry)
            expect(definitions.map((definition) => definition.name).toSorted()).toEqual(
              [...names, "execute"].toSorted(),
            )
            const description = (name: string) =>
              definitions.find((definition) => definition.name === name)?.description ?? ""
            expect(description("code_find_symbol")).toContain("code index")
            expect(description("code_find_references")).toContain("resolved")
            expect(description("code_find_react_components")).toContain("React")
            expect(description("code_find_spring_endpoints")).toContain("Spring Boot")
            expect(description("code_parse_file")).toContain("Tree-sitter")
            expect(description("code_get_symbol_context")).toContain("line-numbered")
            expect(description("code_repository_overview")).toContain("Maven")
            expect((yield* registry.list()).map((tool) => tool.id)).toContain("code_index_project")
            expect((yield* registry.list()).map((tool) => tool.id)).toContain("code_repository_overview")
          }),
      })
    }),
  )

  it.live("validates tool input schemas before execution", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* withCodeTools({
        directory: tmp.path,
        body: ({ registry }) =>
          Effect.gen(function* () {
            expect(yield* executeTool(registry, call("code_find_symbol", { query: "" }))).toMatchObject({
              status: "error",
              error: { type: "tool.execution", message: expect.stringContaining("Query must not be empty") },
            })
            expect(yield* executeTool(registry, call("code_parse_file", { path: 42 }))).toMatchObject({
              status: "error",
              error: { type: "tool.execution", message: expect.stringContaining("Expected string") },
            })
          }),
      })
    }),
  )

  it.live("inventories Maven and Gradle modules through the registered repository-overview tool", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* write(tmp.path, {
        "pom.xml": [
          '<project><modelVersion>4.0.0</modelVersion><groupId>com.acme</groupId>',
          "<artifactId>acme-parent</artifactId><modules><module>orders</module></modules></project>",
        ].join(""),
        "orders/pom.xml": [
          '<project><parent><groupId>com.acme</groupId><artifactId>acme-parent</artifactId></parent>',
          "<artifactId>orders-service</artifactId></project>",
        ].join(""),
        "gradle-app/build.gradle.kts": 'plugins { java }\n',
        "orders/src/main/resources/application.yml": [
          "spring:",
          "  datasource:",
          "    url: jdbc:postgresql://db.internal/orders",
          "    password: supersecret-value",
          "    password: other-secret-value",
          "feature:",
          "  orders:",
          "    enabled: \u0024{ORDERS_ENABLED}",
        ].join("\n"),
        "orders/target/classes/application.yml": "spring.datasource.password: generated-output\n",
        "gradle-app/build/generated/application.yml": "generated.key: value\n",
      })
      yield* withCodeTools({
        directory: tmp.path,
        body: ({ registry }) =>
          Effect.gen(function* () {
            const overview = yield* executeTool(registry, call("code_repository_overview", {}))
            expect(overview.status).toBe("completed")
            expect(overview.output.modules).toEqual(
              expect.arrayContaining([
                expect.objectContaining({ path: ".", kind: "maven", name: "acme-parent" }),
                expect.objectContaining({ path: "orders", kind: "maven", name: "orders-service" }),
                expect.objectContaining({ path: "gradle-app", kind: "gradle" }),
              ]),
            )
            expect(overview.output.modules).toHaveLength(3)
            expect(overview.output.configs).toHaveLength(1)
            expect(overview.output.configs[0]).toMatchObject({
              path: "orders/src/main/resources/application.yml",
              format: "yaml",
              duplicates: expect.arrayContaining(["spring.datasource.password"]),
              references: ["ORDERS_ENABLED"],
            })
            expect(overview.output.truncated).toBe(false)
            expect(text(overview)).toContain("orders-service")
            // Configuration values, connection strings and generated output never reach the model.
            expect(text(overview)).not.toContain("supersecret-value")
            expect(text(overview)).not.toContain("other-secret-value")
            expect(text(overview)).not.toContain("jdbc:postgresql")
            expect(JSON.stringify(overview.output)).not.toContain("generated-output")
          }),
      })
    }),
  )

  it.live("resolves a Spring controller-to-service request trace through registered tools", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      const projectID = ProjectSchema.ID.make("code-java-trace")
      const controller = [
        "package com.example.api;",
        "import com.example.service.UserService;",
        "import org.springframework.web.bind.annotation.*;",
        "@RestController",
        '@RequestMapping("/api/users")',
        "public class TraceController {",
        "  private final UserService service;",
        "  public TraceController(UserService service) { this.service = service; }",
        '  @GetMapping("/{id}")',
        "  public String find(String id) { return service.find(id); }",
        "}",
        "",
      ].join("\n")
      const service = [
        "package com.example.service;",
        "import com.example.repository.UserRepository;",
        "import org.springframework.stereotype.Service;",
        "@Service",
        "public class UserService {",
        "  private final UserRepository repository;",
        "  public UserService(UserRepository repository) { this.repository = repository; }",
        "  public String find(String id) { return repository.find(id); }",
        "}",
        "",
      ].join("\n")
      const repository = [
        "package com.example.repository;",
        "import org.springframework.stereotype.Repository;",
        "@Repository",
        "public class UserRepository {",
        '  public String find(String id) { return "user:" + id; }',
        "}",
        "",
      ].join("\n")
      yield* write(tmp.path, {
        "src/main/java/com/example/api/TraceController.java": controller,
        "src/main/java/com/example/service/UserService.java": service,
        "src/main/java/com/example/repository/UserRepository.java": repository,
      })
      yield* withCodeTools({
        directory: tmp.path,
        projectID,
        body: ({ registry, index, db }) =>
          Effect.gen(function* () {
            yield* seed(db, projectID, tmp.path)
            yield* index.indexProject({ projectID, directory: AbsolutePath.make(tmp.path) })

            const trace = yield* executeTool(
              registry,
              call("code_find_references", { name: "UserService.find" }),
            )
            expect(trace.status).toBe("completed")
            expect(trace.output.definition).toMatchObject({
              path: "src/main/java/com/example/service/UserService.java",
              name: "find",
            })
            expect(trace.output.references).toEqual(
              expect.arrayContaining([
                expect.objectContaining({
                  path: "src/main/java/com/example/api/TraceController.java",
                  resolution: "confirmed",
                }),
              ]),
            )
            expect(trace.output.imports).toEqual(
              expect.arrayContaining([
                expect.objectContaining({
                  path: "src/main/java/com/example/api/TraceController.java",
                  specifier: "com.example.service.UserService",
                }),
              ]),
            )

            // The service-to-repository hop is resolved separately; it is not inferred from prose.
            const repositoryHop = yield* executeTool(
              registry,
              call("code_find_references", { name: "UserRepository.find" }),
            )
            expect(repositoryHop.output.references).toEqual(
              expect.arrayContaining([
                expect.objectContaining({ path: "src/main/java/com/example/service/UserService.java" }),
              ]),
            )

            // The caller tool is the only agent-reachable path to the caller graph, so it is asserted
            // here beside the references it is derived from rather than only at the service layer.
            const callers = yield* executeTool(
              registry,
              call("code_find_callers", { name: "UserRepository.find", depth: 2 }),
            )
            expect(callers.status).toBe("completed")
            expect(callers.output.depth).toBe(2)
            expect(callers.output.callers).toEqual(
              expect.arrayContaining([
                expect.objectContaining({
                  path: "src/main/java/com/example/service/UserService.java",
                  depth: 1,
                  resolution: "confirmed",
                }),
                expect.objectContaining({
                  path: "src/main/java/com/example/api/TraceController.java",
                  depth: 2,
                  resolution: "confirmed",
                }),
              ]),
            )
            expect(text(callers)).toContain("Levels followed: 2")

            const impact = yield* executeTool(
              registry,
              call("code_analyze_impact", { name: "UserRepository.find", depth: 2 }),
            )
            expect(impact.status).toBe("completed")
            expect(impact.output).toMatchObject({ indexed: true, depth: 2, truncated: false })
            expect(impact.output.direct).toEqual([
              expect.objectContaining({
                path: "src/main/java/com/example/service/UserService.java",
                classification: "directly-affected",
                reason: "caller",
              }),
            ])
            expect(impact.output.indirect).toEqual([
              expect.objectContaining({
                path: "src/main/java/com/example/api/TraceController.java",
                classification: "indirectly-affected",
              }),
            ])
            expect(impact.output.endpoints).toEqual([
              expect.objectContaining({ handler: "TraceController.find", httpMethod: "GET", route: "/api/users/{id}" }),
            ])
            expect(text(impact)).toContain("Directly affected: 1")
            expect(text(impact)).toContain("not an execution trace")

            const endpoints = yield* executeTool(registry, call("code_find_spring_endpoints", {}))
            expect(endpoints.output.endpoints).toEqual([
              expect.objectContaining({ httpMethod: "GET", route: "/api/users/{id}", resolved: true }),
            ])

            const context = yield* executeTool(
              registry,
              call("code_get_symbol_context", {
                path: "src/main/java/com/example/api/TraceController.java",
                name: "find",
              }),
            )
            expect(context.status).toBe("completed")
            expect(text(context)).toContain("service.find(id)")
          }),
      })
    }),
  )

  it.live("finds Java symbols and Spring Boot endpoints from the index", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      const projectID = ProjectSchema.ID.make("code-java")
      yield* write(tmp.path, { "src/main/java/com/example/api/UserController.java": java })
      yield* withCodeTools({
        directory: tmp.path,
        projectID,
        body: ({ registry, index, db }) =>
          Effect.gen(function* () {
            yield* seed(db, projectID, tmp.path)
            yield* index.indexProject({ projectID, directory: AbsolutePath.make(tmp.path) })

            const symbol = yield* executeTool(registry, call("code_find_symbol", { query: "UserController" }))
            expect(symbol.status).toBe("completed")
            expect(symbol.output.symbols[0]).toMatchObject({
              name: "UserController",
              kind: "class",
              path: "src/main/java/com/example/api/UserController.java",
            })
            expect(text(symbol)).toContain("src/main/java/com/example/api/UserController.java:")

            const endpoints = yield* executeTool(registry, call("code_find_spring_endpoints", {}))
            expect(endpoints.status).toBe("completed")
            expect(endpoints.output.endpoints[0]).toMatchObject({
              httpMethod: "GET",
              route: "/api/users/{id}",
              annotation: "@GetMapping",
              resolved: true,
            })
            expect(endpoints.output.endpoints[0]?.handler).toContain("UserController.find")

            const route = yield* executeTool(
              registry,
              call("code_find_spring_endpoints", { httpMethod: "GET", route: "/api/users" }),
            )
            expect(route.output.endpoints).toHaveLength(1)
          }),
      })
    }),
  )

  it.live("finds React components and returns accurate source references", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      const projectID = ProjectSchema.ID.make("code-react")
      yield* write(tmp.path, { "src/UserList.tsx": react })
      yield* withCodeTools({
        directory: tmp.path,
        projectID,
        body: ({ registry, index, db }) =>
          Effect.gen(function* () {
            yield* seed(db, projectID, tmp.path)
            yield* index.indexProject({ projectID, directory: AbsolutePath.make(tmp.path) })

            const components = yield* executeTool(
              registry,
              call("code_find_react_components", { hook: "useContext" }),
            )
            expect(components.status).toBe("completed")
            expect(components.output.components[0]).toMatchObject({
              name: "UserList",
              role: "component",
              path: "src/UserList.tsx",
              consumer: true,
              hooks: ["useContext"],
            })

            const parsed = yield* executeTool(registry, call("code_parse_file", { path: "src/UserList.tsx" }))
            expect(parsed.status).toBe("completed")
            expect(parsed.output.symbols.find((symbol: { name: string }) => symbol.name === "UserList")).toMatchObject(
              { line: 7, kind: "component" },
            )

            const context = yield* executeTool(
              registry,
              call("code_get_symbol_context", { path: "src/UserList.tsx", name: "UserList" }),
            )
            expect(context.status).toBe("completed")
            expect(context.output).toMatchObject({ path: "src/UserList.tsx", line: 7, truncated: false })
            expect(text(context)).toContain("7: export function UserList")
            expect(text(context)).toContain("useContext(UserContext)")

            const imports = yield* executeTool(registry, call("code_find_imports", { path: "src/UserList.tsx" }))
            expect(imports.status).toBe("completed")
            expect(imports.output.imports[0]).toMatchObject({ specifier: "react", line: 1 })

            const definition = yield* executeTool(registry, call("code_find_definition", { name: "UserList" }))
            expect(definition.output.definition).toMatchObject({ path: "src/UserList.tsx", line: 7 })
          }),
      })
    }),
  )

  it.live("rejects a project that does not own the active directory", () =>
    Effect.gen(function* () {
      const root = yield* tmpdirScoped()
      const owned = path.join(root.path, "owned")
      const other = path.join(root.path, "other")
      yield* write(owned, { "src/UserList.tsx": react })
      yield* write(other, { "src/Other.ts": "export const other = 1\n" })
      yield* withCodeTools({
        directory: owned,
        projectID: ProjectSchema.ID.make("code-other"),
        body: ({ registry, index, db }) =>
          Effect.gen(function* () {
            const owner = ProjectSchema.ID.make("code-owner")
            yield* seed(db, owner, owned)
            yield* seed(db, ProjectSchema.ID.make("code-other"), other)
            yield* index.indexProject({ projectID: owner, directory: AbsolutePath.make(owned) })
            expect(yield* executeTool(registry, call("code_find_symbol", { query: "UserList" }))).toEqual({
              status: "error",
              error: {
                type: "tool.execution",
                message: "The code index is not available for this project directory.",
              },
            })
          }),
      })
    }),
  )

  it.live("rejects unauthorized external paths", () =>
    Effect.gen(function* () {
      const root = yield* tmpdirScoped()
      const active = path.join(root.path, "active")
      const outside = path.join(root.path, "outside")
      yield* Effect.promise(() => fs.mkdir(active, { recursive: true }))
      yield* write(outside, { "Secret.java": "public class Secret {}\n" })
      yield* withCodeTools({
        directory: active,
        assert: (assertion) =>
          assertion.action === "external_directory"
            ? Effect.fail(
                new Permission.BlockedError({
                  rules: [],
                  permission: assertion.action,
                  resources: assertion.resources,
                }),
              )
            : Effect.void,
        body: ({ registry }) =>
          Effect.gen(function* () {
            expect(
              yield* executeTool(registry, call("code_parse_file", { path: path.join(outside, "Secret.java") })),
            ).toMatchObject({
              status: "error",
              error: { message: expect.stringContaining("external_directory") },
            })
          }),
      })
    }),
  )

  it.live("analyzes SQL schema and a supplied plan without executing anything", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* write(tmp.path, {
        "db/schema.sql": `CREATE TABLE accounts (\r\n  tenant_id NUMBER NOT NULL,\r\n  account_id NUMBER NOT NULL,\r\n  email VARCHAR2(200),\r\n  PRIMARY KEY (tenant_id, account_id)\r\n);\r\nCREATE TABLE payments (\r\n  payment_id NUMBER PRIMARY KEY,\r\n  tenant_id NUMBER NOT NULL,\r\n  account_id NUMBER NOT NULL\r\n);\r\n`,
      })
      yield* withCodeTools({
        directory: tmp.path,
        body: ({ registry }) =>
          Effect.gen(function* () {
            const schema = yield* executeTool(
              registry,
              call("code_sql_analyze", { path: "db", mode: "schema" }),
            )
            expect(schema.status).toBe("completed")
            expect(schema.output).toMatchObject({
              mode: "schema",
              dialect: "oracle",
              schema: { tables: expect.arrayContaining([expect.objectContaining({ name: "accounts" })]) },
            })
            expect(schema.output.schema.relations).toEqual(
              expect.arrayContaining([expect.objectContaining({ from: "payments", to: "accounts", inferred: true })]),
            )
            expect(text(schema)).toContain("No SQL was executed")

            const plan = yield* executeTool(
              registry,
              call("code_sql_analyze", {
                mode: "plan",
                dialect: "oracle",
                plan: "| Id | Operation | Name | Rows | Cost |\n| 0 | SELECT STATEMENT | | 1 | 10 |\n| 1 | TABLE ACCESS FULL | ACCOUNTS | 1000 | 9 |",
              }),
            )
            expect(plan.status).toBe("completed")
            expect(plan.output.plan).toMatchObject({
              dialect: "oracle",
              findings: [expect.objectContaining({ title: "Full scan in the supplied plan" })],
            })
            expect(text(plan)).toContain("plan only")
          }),
      })
    }),
  )

  it.live("analyzes application logs and separates confirmed facts from an RCA hypothesis", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      yield* write(tmp.path, {
        "logs/app.log": `2026-11-24T10:00:00Z ERROR [checkout] [trace=abc123] Payment failed: card_declined token=sk-abcdefghijklmnopqrstuvwx\n    at com.shop.PaymentService.charge(PaymentService.java:42)\n    at org.springframework.web.servlet.DispatcherServlet.doDispatch(DispatcherServlet.java:1)\n2026-11-24T10:00:01Z INFO [checkout] [trace=abc123] retrying payment\n2026-11-24T10:00:02Z ERROR [checkout] [trace=abc123] Payment failed: card_declined token=sk-abcdefghijklmnopqrstuvwx\n`,
      })
      yield* withCodeTools({
        directory: tmp.path,
        body: ({ registry }) =>
          Effect.gen(function* () {
            const analysis = yield* executeTool(registry, call("code_log_analyze", { path: "logs/app.log" }))
            expect(analysis.status).toBe("completed")
            expect(analysis.output).toMatchObject({ counts: { total: 3, errors: 2, groups: 1 } })
            expect(analysis.output.groups[0]).toMatchObject({
              count: 2,
              correlationIDs: ["abc123"],
              relatedLines: [4],
            })
            const rca = analysis.output.rca
            if (rca === undefined) throw new Error("expected an RCA")
            expect(rca.confirmed.length).toBeGreaterThan(0)
            expect(rca.sourceReferences).toContain("PaymentService.java:42")
            expect(rca.hypotheses[0]?.confidence).toBe("high")
            expect(text(analysis)).toContain("RCA:")
            expect(text(analysis)).not.toContain("sk-abcdefghijklmnopqrstuvwx")
          }),
      })
    }),
  )

  it.live("stays interruptible while the index runs", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      const hanging = Layer.mock(CodeIndex.Service, { indexProject: () => Effect.never })
      const result = yield* withCodeTools({
        directory: tmp.path,
        index: hanging,
        body: ({ registry }) =>
          executeTool(registry, call("code_index_project", {})).pipe(
            Effect.timeoutOrElse({ duration: "100 millis", orElse: () => Effect.succeed("timeout" as const) }),
          ),
      })
      expect(result).toBe("timeout")
    }),
  )

  it.live("handles unsupported files and falls back when the index is cold", () =>
    Effect.gen(function* () {
      const tmp = yield* tmpdirScoped()
      const projectID = ProjectSchema.ID.make("code-cold")
      yield* write(tmp.path, { "src/UserList.tsx": react, "notes.md": "# notes\n" })
      yield* withCodeTools({
        directory: tmp.path,
        projectID,
        body: ({ registry, db }) =>
          Effect.gen(function* () {
            yield* seed(db, projectID, tmp.path)

            expect(yield* executeTool(registry, call("code_parse_file", { path: "notes.md" }))).toMatchObject({
              status: "error",
              error: { type: "tool.execution", message: expect.stringContaining("Unsupported file type: notes.md") },
            })

            const symbols = yield* executeTool(registry, call("code_find_symbol", { query: "UserList" }))
            expect(symbols.status).toBe("completed")
            expect(symbols.output).toMatchObject({ indexed: false, symbols: [] })
            expect(text(symbols)).toContain("code_index_project")

            const listed = yield* executeTool(registry, call("code_list_symbols", { path: "src/UserList.tsx" }))
            expect(listed.status).toBe("completed")
            expect(listed.output.source).toBe("file")
            expect(listed.output.symbols).toEqual(
              expect.arrayContaining([expect.objectContaining({ name: "UserList", kind: "component" })]),
            )

            const definition = yield* executeTool(
              registry,
              call("code_find_definition", { name: "UserList", path: "src/UserList.tsx" }),
            )
            expect(definition.output).toMatchObject({
              indexed: false,
              definition: { name: "UserList", path: "src/UserList.tsx" },
            })

            expect(yield* executeTool(registry, call("code_get_index_status", {}))).toMatchObject({
              status: "completed",
              output: { status: "idle", indexed: false, files: 0 },
            })

            const indexed = yield* executeTool(registry, call("code_index_project", {}))
            expect(indexed.status).toBe("completed")
            expect(indexed.output).toMatchObject({ status: "ready", filesIndexed: 1 })

            const warm = yield* executeTool(registry, call("code_find_symbol", { query: "UserList" }))
            expect(warm.output).toMatchObject({ indexed: true })
            expect(warm.output.symbols).toEqual(
              expect.arrayContaining([expect.objectContaining({ name: "UserList", kind: "component" })]),
            )
          }),
      })
    }),
  )
})

// Referenced so the shared tmpdir fixture stays type-checked alongside the scoped one.
void tmpdir
