import { describe, expect } from "bun:test"
import fs from "fs/promises"
import path from "path"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { Agent } from "@openbots/core/agent"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { Environment } from "@openbots/core/environment/index"
import { FileAccess } from "@openbots/core/file-access"
import { FileMutation } from "@openbots/core/file-mutation"
import { Formatter } from "@openbots/core/formatter"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { ChangeSet } from "@openbots/core/change-set"
import { Protection } from "@openbots/core/protection"
import { ProjectRoots } from "@openbots/core/project-roots"
import { ProjectV2 } from "@openbots/core/project-v2"
import { Project } from "@openbots/core/project"
import { ProjectTable } from "@openbots/core/project/sql"
import { Ripgrep } from "@openbots/core/ripgrep"
import { SessionMessage } from "@openbots/core/session/message"
import { projectFolderParts } from "@openbots/core/session/runner/project-folders-prompt"
import { SessionStore } from "@openbots/core/session/store"
import { SessionTable } from "@openbots/core/session/sql"
import { Tool } from "@openbots/core/tool"
import { GlobTool } from "@openbots/core/tool/plugin/glob"
import { GrepTool } from "@openbots/core/tool/plugin/grep"
import { WriteTool } from "@openbots/core/tool/plugin/write"
import { AbsolutePath } from "@openbots/core/schema"
import { CallID } from "@openbots/schema/tool"
import { SessionID } from "@openbots/schema/session-id"
import { location } from "./fixture/location"
import { withTempDir } from "./fixture/tmpdir"
import { it } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolIdentity } from "./lib/tool"

/**
 * A project with three source folders, the session living in the primary one, and a second project
 * whose folder must stay invisible to it.
 */
const folders = (root: string) => ({
  app: AbsolutePath.make(path.join(root, "app")),
  backend: AbsolutePath.make(path.join(root, "backend")),
  frontend: AbsolutePath.make(path.join(root, "frontend")),
  foreign: AbsolutePath.make(path.join(root, "foreign")),
})

type Fixture = ReturnType<typeof folders>

const createFolders = (fixture: Fixture) =>
  Effect.promise(() => Promise.all(Object.values(fixture).map((dir) => fs.mkdir(dir, { recursive: true }))))

const invocation = (sessionID: SessionID) => ({
  sessionID,
  agent: Agent.ID.make("build"),
  messageID: SessionMessage.ID.make("msg_project_folders"),
  id: CallID.make("call_project_folders"),
})

const blocked = (input: Permission.AssertInput) =>
  new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources })

/** The real services; only the permission reply is recorded so a test can assert the gate itself. */
const graph = (input: {
  readonly directory: string
  readonly assertions: Permission.AssertInput[]
  readonly denyExternal?: boolean
}) =>
  AppNodeBuilder.build(
    LayerNode.group([
      FileAccess.node,
      Database.node,
      ProjectV2.node,
      SessionStore.node,
      Bus.node,
      Tool.node,
      Environment.node,
      Ripgrep.node,
      FileMutation.node,
      Formatter.node,
      Permission.node,
      Protection.node,
      ChangeSet.node,
      ProjectRoots.node,
      globToolNode,
      grepToolNode,
      writeToolNode,
    ]),
    [
      Location.node.replace(
        Layer.succeed(
          Location.Service,
          Location.Service.of(location({ directory: AbsolutePath.make(input.directory) })),
        ),
      ),
      Formatter.node.replace(Layer.mock(Formatter.Service, { file: () => Effect.succeed(false) })),
      Protection.node.replace(Protection.noopLayer),
      ChangeSet.node.replace(ChangeSet.noopLayer),
      Permission.node.replace(
        permissionLayer({
          assert: (assertion) =>
            Effect.sync(() => input.assertions.push(assertion)).pipe(
              Effect.andThen(input.denyExternal === true && assertion.action === "external_directory"
                ? Effect.fail(blocked(assertion))
                : Effect.void),
            ),
        }),
      ),
    ],
  )

const globToolNode = makeLocationNode({
  name: "test/project-folders-glob",
  layer: Layer.effectDiscard(registerToolPlugin(GlobTool.Plugin)),
  deps: [Tool.node, Environment.node, Ripgrep.node, Location.node, FileAccess.node, Permission.node, ProjectRoots.node],
})
const grepToolNode = makeLocationNode({
  name: "test/project-folders-grep",
  layer: Layer.effectDiscard(registerToolPlugin(GrepTool.Plugin)),
  deps: [Tool.node, Environment.node, Ripgrep.node, Location.node, FileAccess.node, Permission.node, ProjectRoots.node],
})
const writeToolNode = makeLocationNode({
  name: "test/project-folders-write",
  layer: Layer.effectDiscard(registerToolPlugin(WriteTool.Plugin)),
  deps: [
    Tool.node,
    Environment.node,
    FileMutation.node,
    FileAccess.node,
    Formatter.node,
    Permission.node,
    Protection.node,
    ChangeSet.node,
    ProjectRoots.node,
  ],
})

/** One stored project, one stored session inside `app`, and a second project pointing at `foreign`. */
const seed = (fixture: Fixture, input: { readonly app: AbsolutePath; readonly project?: boolean }) =>
  Effect.gen(function* () {
    const projects = yield* ProjectV2.Service
    const db = (yield* Database.Service).db
    const project = input.project === false
      ? undefined
      : yield* projects.create({
          name: "Multi",
          roots: [fixture.app, fixture.backend, fixture.frontend],
          defaultRoot: fixture.app,
        })
    yield* projects.create({ name: "Foreign", roots: [fixture.foreign], defaultRoot: fixture.foreign })
    yield* db
      .insert(ProjectTable)
      .values({ id: Project.ID.make("project_multi"), worktree: input.app, sandboxes: [] })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    const sessionID = SessionID.create()
    yield* db
      .insert(SessionTable)
      .values({
        id: sessionID,
        project_id: Project.ID.make("project_multi"),
        project_v2_id: project?.id ?? null,
        directory: input.app,
        slug: `slug-${sessionID}`,
        version: "test",
      })
      .run()
      .pipe(Effect.orDie)
    return { sessionID, project }
  })

const callFor = (sessionID: SessionID, name: string, input: unknown) => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id: `call-${name}`, name, input },
})

const summaries = (assertions: Permission.AssertInput[]) => assertions.map((item) => item.action)

describe("project folder context (WP-17A.04)", () => {
  it.live("1. folder set and primary come from the stored project row", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const roots = yield* ProjectRoots.Service

        const scope = yield* roots.forSession(sessionID)

        expect(scope.folders.map((folder) => folder.directory)).toEqual([fixture.app, fixture.backend, fixture.frontend])
        expect(scope.folders.map((folder) => folder.primary)).toEqual([true, false, false])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("2. a session without a project record gets no folders, so nothing widens", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app, project: false })
        const roots = yield* ProjectRoots.Service

        const scope = yield* roots.forSession(sessionID)

        expect(scope).toEqual({ projectID: undefined, folders: [] })
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("3. an associated folder is internal for a read and keeps its own root", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve(
          { path: path.join(fixture.backend, "src", "main.ts") },
          invocation(sessionID),
        )

        expect(target.absolute).toBe(AbsolutePath.make(path.join(fixture.backend, "src", "main.ts")))
        expect(target.externalDirectory).toBeUndefined()
        expect(target.root).toBe(fixture.backend)
        // Location-relative, so the result stays attributable to its folder.
        expect(target.resource).toBe("../backend/src/main.ts")
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("4. reading an associated folder needs the read gate and no external approval", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const file = path.join(fixture.backend, "README.md")
        yield* Effect.promise(() => fs.writeFile(file, "backend\n"))
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        yield* access.authorizeRead(file, invocation(sessionID))

        expect(summaries(assertions)).toEqual(["read"])
        expect(assertions[0]?.resources).toEqual([path.relative(fixture.app, file).replaceAll("\\", "/")])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("5. a mutation of an associated folder still needs one folder-scoped approval", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve(
          { path: path.join(fixture.backend, "src", "main.ts"), kind: "file" },
          invocation(sessionID),
        )
        yield* access.authorizeMutation([target], invocation(sessionID))

        expect(summaries(assertions)).toEqual(["external_directory"])
        expect(assertions[0]?.resources).toEqual([path.join(fixture.backend, "*").replaceAll("\\", "/")])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("6. a mutation inside the session folder needs no external approval", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: "src/main.ts", kind: "file" }, invocation(sessionID))
        yield* access.authorizeMutation([target], invocation(sessionID))

        expect(target.root).toBeUndefined()
        expect(assertions).toEqual([])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("7. another project's folder is external even when its path is known", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve(
          { path: path.join(fixture.foreign, "secret.txt") },
          invocation(sessionID),
        )

        expect(target.root).toBeUndefined()
        expect(target.externalDirectory?.directory).toBe(fixture.foreign)
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("8. a path outside every authorized folder stays external", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: path.join(root, "elsewhere.txt") }, invocation(sessionID))

        expect(target.root).toBeUndefined()
        expect(target.externalDirectory).toBeDefined()
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("9. single-folder behavior is unchanged when the session has no project", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app, project: false })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve(
          { path: path.join(fixture.backend, "README.md") },
          invocation(sessionID),
        )

        expect(target.root).toBeUndefined()
        expect(target.externalDirectory).toBeDefined()
        yield* access.authorizeMutation([target], invocation(sessionID))
        expect(summaries(assertions)).toEqual(["external_directory"])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("10. the most specific nested folder owns the target", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const projects = yield* ProjectV2.Service
        const db = (yield* Database.Service).db
        const nested = AbsolutePath.make(path.join(fixture.backend, "packages", "api"))
        yield* Effect.promise(() => fs.mkdir(nested, { recursive: true }))
        const project = yield* projects.create({
          name: "Nested",
          roots: [fixture.app, fixture.backend, nested],
          defaultRoot: fixture.app,
        })
        yield* db
          .insert(ProjectTable)
          .values({ id: Project.ID.make("project_multi"), worktree: fixture.app, sandboxes: [] })
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie)
        const sessionID = SessionID.create()
        yield* db
          .insert(SessionTable)
          .values({
            id: sessionID,
            project_id: Project.ID.make("project_multi"),
            project_v2_id: project.id,
            directory: fixture.app,
            slug: `slug-${sessionID}`,
            version: "test",
          })
          .run()
          .pipe(Effect.orDie)
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: path.join(nested, "index.ts") }, invocation(sessionID))

        expect(target.root).toBe(nested)
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("11. the session's own folder wins over a project folder that contains it", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const projects = yield* ProjectV2.Service
        const db = (yield* Database.Service).db
        const wide = AbsolutePath.make(root)
        const project = yield* projects.create({ name: "Wide", roots: [wide], defaultRoot: wide })
        yield* db
          .insert(ProjectTable)
          .values({ id: Project.ID.make("project_multi"), worktree: wide, sandboxes: [] })
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie)
        const sessionID = SessionID.create()
        yield* db
          .insert(SessionTable)
          .values({
            id: sessionID,
            project_id: Project.ID.make("project_multi"),
            project_v2_id: project.id,
            directory: fixture.app,
            slug: `slug-${sessionID}`,
            version: "test",
          })
          .run()
          .pipe(Effect.orDie)
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: "src/main.ts" }, invocation(sessionID))
        yield* access.authorizeMutation([target], invocation(sessionID))

        // Inside the location: no folder root, no mutation approval.
        expect(target.root).toBeUndefined()
        expect(assertions).toEqual([])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("12. a denied folder approval rejects the mutation and leaves the file untouched", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const file = path.join(fixture.backend, "protected.txt")
        yield* Effect.promise(() => fs.writeFile(file, "original\n"))
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: file, kind: "file" }, invocation(sessionID))
        const outcome = yield* access.authorizeMutation([target], invocation(sessionID)).pipe(Effect.exit)

        expect(outcome._tag).toBe("Failure")
        expect(yield* Effect.promise(() => Bun.file(file).text())).toBe("original\n")
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions, denyExternal: true })))
    }),
  )

  it.live("13. a child session inherits only the parent's project folder set", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID, project } = yield* seed(fixture, { app: fixture.app })
        const db = (yield* Database.Service).db
        const childID = SessionID.create()
        yield* db
          .insert(SessionTable)
          .values({
            id: childID,
            project_id: Project.ID.make("project_multi"),
            project_v2_id: project?.id ?? null,
            directory: fixture.app,
            slug: `slug-${childID}`,
            version: "test",
            parent_id: sessionID,
          })
          .run()
          .pipe(Effect.orDie)
        const roots = yield* ProjectRoots.Service

        const parent = yield* roots.forSession(sessionID)
        const child = yield* roots.forSession(childID)

        expect(child.projectID).toBe(parent.projectID)
        expect(child.folders).toEqual(parent.folders)
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("14. removing a folder revokes it on the next request", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID, project } = yield* seed(fixture, { app: fixture.app })
        const projects = yield* ProjectV2.Service
        const access = yield* FileAccess.Service
        const before = yield* access.resolve({ path: path.join(fixture.backend, "a.ts") }, invocation(sessionID))
        expect(before.root).toBe(fixture.backend)

        yield* projects.update({ projectID: project!.id, roots: [fixture.app] })

        const after = yield* access.resolve({ path: path.join(fixture.backend, "a.ts") }, invocation(sessionID))
        expect(after.root).toBeUndefined()
        expect(after.externalDirectory).toBeDefined()
        // The conversation keeps its project; only the folder association changed.
        const session = yield* SessionStore.Service
        expect((yield* session.get(sessionID))?.projectV2ID).toBe(project!.id)
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("15. a junction escape is classified by its target, not by its path string (R-1)", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        yield* Effect.promise(() => fs.writeFile(path.join(fixture.foreign, "secret.txt"), "foreign\n"))
        yield* Effect.promise(() =>
          fs.symlink(fixture.foreign, path.join(fixture.backend, "escape"), process.platform === "win32" ? "junction" : "dir"),
        )
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve(
          { path: path.join(fixture.backend, "escape", "secret.txt") },
          invocation(sessionID),
        )

        // Containment follows the resolved target, so a link inside an authorized folder that points
        // outside it is external and needs the approval the outside path would need.
        expect(target.root).toBeUndefined()
        expect(target.externalDirectory?.directory).toBe(
          AbsolutePath.make(yield* Effect.promise(() => fs.realpath(fixture.foreign))),
        )
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("16. searching project scope covers every folder and labels each result", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        yield* Effect.promise(() =>
          Promise.all([
            Bun.write(path.join(fixture.app, "primary.ts"), "export const a = 1\n"),
            Bun.write(path.join(fixture.backend, "service.ts"), "export const b = 2\n"),
            Bun.write(path.join(fixture.frontend, "view.tsx"), "export const c = 3\n"),
          ]),
        )
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const registry = yield* Tool.Service

        const result = yield* executeTool(registry, callFor(sessionID, "glob", { pattern: "**/*.{ts,tsx}", scope: "project" }))

        expect(result.status).toBe("completed")
        expect((result.output as Array<{ path: string }>).map((entry) => entry.path).sort()).toEqual(
          [
            "primary.ts",
            path.join("..", "backend", "service.ts"),
            path.join("..", "frontend", "view.tsx"),
          ].sort(),
        )
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("17. grepping project scope reports matches from the folder that owns them", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        yield* Effect.promise(() =>
          Promise.all([
            Bun.write(path.join(fixture.app, "a.ts"), "const needle = 1\n"),
            Bun.write(path.join(fixture.backend, "b.ts"), "const needle = 2\n"),
          ]),
        )
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const registry = yield* Tool.Service

        const result = yield* executeTool(registry, callFor(sessionID, "grep", { pattern: "needle", scope: "project" }))

        expect(result.status).toBe("completed")
        const files = [...new Set((result.output as Array<{ entry: { path: string } }>).map((match) => match.entry.path))]
        expect(files.sort()).toEqual(["a.ts", path.join("..", "backend", "b.ts")].sort())
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("18. an explicit path wins over project scope", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        yield* Effect.promise(() =>
          Promise.all([
            Bun.write(path.join(fixture.app, "a.ts"), "export const a = 1\n"),
            Bun.write(path.join(fixture.backend, "b.ts"), "export const b = 2\n"),
          ]),
        )
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const registry = yield* Tool.Service

        const result = yield* executeTool(
          registry,
          callFor(sessionID, "glob", { pattern: "**/*.ts", scope: "project", path: fixture.backend }),
        )

        expect(result.status).toBe("completed")
        expect((result.output as Array<{ path: string }>).map((entry) => entry.path)).toEqual([
          path.join("..", "backend", "b.ts"),
        ])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("19. the result limit still bounds a whole-project search", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        yield* Effect.promise(() =>
          Promise.all([
            Bun.write(path.join(fixture.app, "a.ts"), "1\n"),
            Bun.write(path.join(fixture.backend, "b.ts"), "2\n"),
            Bun.write(path.join(fixture.frontend, "c.ts"), "3\n"),
          ]),
        )
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const registry = yield* Tool.Service

        const result = yield* executeTool(
          registry,
          callFor(sessionID, "glob", { pattern: "**/*.ts", scope: "project", limit: 2 }),
        )

        expect(result.status).toBe("completed")
        expect(result.output).toHaveLength(2)
        expect(result.metadata).toMatchObject({ truncated: true })
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("20. a folder removed from disk does not fail a project-wide search", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        yield* Effect.promise(() => fs.rm(fixture.frontend, { recursive: true, force: true }))
        yield* Effect.promise(() => Bun.write(path.join(fixture.backend, "b.ts"), "export const b = 2\n"))
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const registry = yield* Tool.Service

        const result = yield* executeTool(registry, callFor(sessionID, "glob", { pattern: "**/*.ts", scope: "project" }))

        expect(result.status).toBe("completed")
        expect((result.output as Array<{ path: string }>).map((entry) => entry.path)).toEqual([
          path.join("..", "backend", "b.ts"),
        ])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("21. writing into an associated folder is refused without approval and writes nothing", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const registry = yield* Tool.Service
        const file = path.join(fixture.backend, "created.ts")

        const result = yield* executeTool(registry, callFor(sessionID, "write", { path: file, content: "export {}\n" }))

        expect(result.status).toBe("error")
        expect(summaries(assertions)).toContain("external_directory")
        expect(assertions.some((item) => item.action === "edit")).toBe(false)
        expect(yield* Effect.promise(() => Bun.file(file).exists())).toBe(false)
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions, denyExternal: true })))
    }),
  )

  it.live("22. writing into an associated folder is allowed once the folder approval is granted", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const registry = yield* Tool.Service
        const file = path.join(fixture.backend, "created.ts")

        const result = yield* executeTool(registry, callFor(sessionID, "write", { path: file, content: "export {}\n" }))

        expect(result.status).toBe("completed")
        expect(summaries(assertions)).toEqual(["external_directory", "edit"])
        expect(assertions[0]?.resources).toEqual([path.join(fixture.backend, "*").replaceAll("\\", "/")])
        expect(yield* Effect.promise(() => Bun.file(file).text())).toBe("export {}\n")
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )
})

describe("project folder prompt (WP-17A.04)", () => {
  const root = (value: string) => AbsolutePath.make(value)

  it.live("27. a single folder adds nothing to the prompt", () =>
    Effect.sync(() => {
      expect(projectFolderParts({ roots: [root("C:/w/app")], defaultRoot: root("C:/w/app") })).toEqual([])
    }),
  )

  it.live("28. several folders add one compact block that names the primary", () =>
    Effect.sync(() => {
      const parts = projectFolderParts({
        roots: [root("C:/w/app"), root("C:/w/backend")],
        defaultRoot: root("C:/w/backend"),
      })

      expect(parts).toHaveLength(1)
      const text = JSON.stringify(parts[0])
      expect(text).toContain("2 source folders")
      expect(text).toContain("- C:/w/app")
      expect(text).toContain("- C:/w/backend (primary)")
    }),
  )
})

describe("project folder search scope (WP-17A.04)", () => {
  it.live("23. location scope is still the default", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        yield* Effect.promise(() =>
          Promise.all([
            Bun.write(path.join(fixture.app, "a.ts"), "1\n"),
            Bun.write(path.join(fixture.backend, "b.ts"), "2\n"),
          ]),
        )
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const registry = yield* Tool.Service

        const result = yield* executeTool(registry, callFor(sessionID, "glob", { pattern: "**/*.ts" }))

        expect(result.status).toBe("completed")
        expect((result.output as Array<{ path: string }>).map((entry) => entry.path)).toEqual(["a.ts"])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("25. a relative file path never resolves into another folder", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        yield* Effect.promise(() =>
          Promise.all([
            Bun.write(path.join(fixture.app, "README.md"), "primary\n"),
            Bun.write(path.join(fixture.backend, "README.md"), "backend\n"),
          ]),
        )
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: "README.md", kind: "file" }, invocation(sessionID))

        // Relative paths stay session-relative, so the same name in another folder is never picked.
        expect(target.absolute).toBe(AbsolutePath.make(path.join(fixture.app, "README.md")))
        expect(target.root).toBeUndefined()
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("26. a terminal working directory follows the same folder boundary", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID } = yield* seed(fixture, { app: fixture.app })
        const access = yield* FileAccess.Service

        const primary = yield* access.resolve({ path: ".", kind: "directory" }, invocation(sessionID))
        expect(primary.absolute).toBe(AbsolutePath.make(fixture.app))

        const associated = yield* access.resolve(
          { path: fixture.backend, kind: "directory" },
          invocation(sessionID),
        )
        yield* access.authorizeExternal([associated], invocation(sessionID))
        expect(associated.root).toBe(fixture.backend)
        // Command approval remains the gate for running there; no folder-wide write grant is implied.
        expect(assertions).toEqual([])

        const outsider = yield* access.resolve({ path: root, kind: "directory" }, invocation(sessionID))
        expect(outsider.externalDirectory).toBeDefined()
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("24. a nested folder is not searched twice", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const projects = yield* ProjectV2.Service
        const db = (yield* Database.Service).db
        const nested = AbsolutePath.make(path.join(fixture.backend, "packages", "api"))
        yield* Effect.promise(() => fs.mkdir(nested, { recursive: true }))
        yield* Effect.promise(() => Bun.write(path.join(nested, "index.ts"), "export {}\n"))
        const project = yield* projects.create({
          name: "Nested",
          roots: [fixture.app, fixture.backend, nested],
          defaultRoot: fixture.app,
        })
        yield* db
          .insert(ProjectTable)
          .values({ id: Project.ID.make("project_multi"), worktree: fixture.app, sandboxes: [] })
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie)
        const sessionID = SessionID.create()
        yield* db
          .insert(SessionTable)
          .values({
            id: sessionID,
            project_id: Project.ID.make("project_multi"),
            project_v2_id: project.id,
            directory: fixture.app,
            slug: `slug-${sessionID}`,
            version: "test",
          })
          .run()
          .pipe(Effect.orDie)
        const registry = yield* Tool.Service

        const result = yield* executeTool(registry, callFor(sessionID, "glob", { pattern: "**/*.ts", scope: "project" }))

        expect(result.status).toBe("completed")
        expect((result.output as Array<{ path: string }>).map((entry) => entry.path)).toEqual([
          path.join("..", "backend", "packages", "api", "index.ts"),
        ])
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )

  it.live("29. two conversations in different projects never adopt each other's folder set", () =>
    withTempDir(({ path: root }) => {
      const fixture = folders(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* createFolders(fixture)
        const { sessionID, project } = yield* seed(fixture, { app: fixture.app })
        const projects = yield* ProjectV2.Service
        const db = (yield* Database.Service).db
        const foreign = (yield* projects.list()).find((entry) => entry.name === "Foreign")
        if (foreign === undefined) throw new Error("expected the seeded foreign project")
        yield* db
          .insert(ProjectTable)
          .values({ id: Project.ID.make("project_foreign"), worktree: fixture.foreign, sandboxes: [] })
          .onConflictDoNothing()
          .run()
          .pipe(Effect.orDie)
        const foreignSession = SessionID.create()
        yield* db
          .insert(SessionTable)
          .values({
            id: foreignSession,
            project_id: Project.ID.make("project_foreign"),
            project_v2_id: foreign.id,
            directory: fixture.foreign,
            slug: `slug-${foreignSession}`,
            version: "test",
          })
          .run()
          .pipe(Effect.orDie)
        const roots = yield* ProjectRoots.Service

        // Switching conversations resolves each one's own stored project, in either order. Nothing is cached
        // between calls, so a second conversation can neither inherit nor contaminate the first one's folders.
        const first = yield* roots.forSession(sessionID)
        const second = yield* roots.forSession(foreignSession)
        const again = yield* roots.forSession(sessionID)

        expect(first.projectID).toBe(project?.id)
        expect(first.folders.map((folder) => folder.directory)).toEqual([
          fixture.app,
          fixture.backend,
          fixture.frontend,
        ])
        expect(second.projectID).toBe(foreign.id)
        expect(second.folders.map((folder) => folder.directory)).toEqual([fixture.foreign])
        expect(again.folders).toEqual(first.folders)
        expect(second.folders.map((folder) => folder.directory)).not.toContain(fixture.backend)
      }).pipe(Effect.provide(graph({ directory: fixture.app, assertions })))
    }),
  )
})
