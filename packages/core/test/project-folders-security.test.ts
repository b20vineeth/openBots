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
import { SessionStore } from "@openbots/core/session/store"
import { SessionTable } from "@openbots/core/session/sql"
import { Tool } from "@openbots/core/tool"
import { GlobTool } from "@openbots/core/tool/plugin/glob"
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
 * Two projects that must not see each other, one unrelated directory, and a session in each project.
 * Every path below is synthetic and disposable.
 */
const layout = (root: string) => ({
  backend: AbsolutePath.make(path.join(root, "project-a", "backend")),
  frontend: AbsolutePath.make(path.join(root, "project-a", "frontend")),
  database: AbsolutePath.make(path.join(root, "project-a", "database")),
  inner: AbsolutePath.make(path.join(root, "project-a", "database", "inner")),
  foreign: AbsolutePath.make(path.join(root, "project-b", "private")),
  external: AbsolutePath.make(path.join(root, "external")),
})

type Layout = ReturnType<typeof layout>

const build = (fixture: Layout) =>
  Effect.promise(() =>
    Promise.all(
      [fixture.backend, fixture.frontend, fixture.database, fixture.inner, fixture.foreign, fixture.external].map((dir) =>
        fs.mkdir(dir, { recursive: true }),
      ),
    ),
  )

const invocation = (sessionID: SessionID) => ({
  sessionID,
  agent: Agent.ID.make("build"),
  messageID: SessionMessage.ID.make("msg_project_folders_security"),
  id: CallID.make("call_project_folders_security"),
})

const blocked = (input: Permission.AssertInput) =>
  new Permission.BlockedError({ rules: [], permission: input.action, resources: input.resources })

const globNode = makeLocationNode({
  name: "test/security-glob",
  layer: Layer.effectDiscard(registerToolPlugin(GlobTool.Plugin)),
  deps: [Tool.node, Environment.node, Ripgrep.node, Location.node, FileAccess.node, Permission.node, ProjectRoots.node],
})
const writeNode = makeLocationNode({
  name: "test/security-write",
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

const graph = (input: {
  readonly directory: AbsolutePath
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
      globNode,
      writeNode,
    ]),
    [
      Location.node.replace(
        Layer.succeed(
          Location.Service,
          Location.Service.of(location({ directory: input.directory })),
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

/** Project A (three folders), project B (one), and one stored session per project. */
const seed = (fixture: Layout) =>
  Effect.gen(function* () {
    const projects = yield* ProjectV2.Service
    const db = (yield* Database.Service).db
    const projectA = yield* projects.create({
      name: "Project A",
      roots: [fixture.backend, fixture.frontend, fixture.database],
      defaultRoot: fixture.backend,
    })
    const projectB = yield* projects.create({ name: "Project B", roots: [fixture.foreign], defaultRoot: fixture.foreign })
    yield* db
      .insert(ProjectTable)
      .values({ id: Project.ID.make("project_a"), worktree: fixture.backend, sandboxes: [] })
      .onConflictDoNothing()
      .run()
      .pipe(Effect.orDie)
    const sessionA = SessionID.create()
    const sessionB = SessionID.create()
    yield* db
      .insert(SessionTable)
      .values([
        {
          id: sessionA,
          project_id: Project.ID.make("project_a"),
          project_v2_id: projectA.id,
          directory: fixture.backend,
          slug: `slug-${sessionA}`,
          version: "test",
        },
        {
          id: sessionB,
          project_id: Project.ID.make("project_a"),
          project_v2_id: projectB.id,
          directory: fixture.foreign,
          slug: `slug-${sessionB}`,
          version: "test",
        },
      ])
      .run()
      .pipe(Effect.orDie)
    return { projectA, projectB, sessionA, sessionB }
  })

const write = (file: string, content: string) => Effect.promise(() => Bun.write(file, content))
const read = (file: string) => Effect.promise(() => Bun.file(file).text())
const exists = (file: string) => Effect.promise(() => Bun.file(file).exists())

describe("project folder security (WP-17A.05)", () => {
  it.live("1. a session reaches only its own project's folders", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        // The session's own folder is internal through the location; the other two through the project.
        for (const folder of [fixture.backend, fixture.frontend, fixture.database]) {
          const target = yield* access.resolve({ path: path.join(folder, "file.ts") }, invocation(sessionA))
          expect(target.externalDirectory).toBeUndefined()
          expect(target.root).toBe(folder === fixture.backend ? undefined : folder)
        }
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("2. another project's folder is never internal, even by exact path", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: path.join(fixture.foreign, "secret.txt") }, invocation(sessionA))

        expect(target.root).toBeUndefined()
        expect(target.externalDirectory?.directory).toBe(fixture.foreign)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("3. the folder set follows the session, not a shared or global list", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA, sessionB } = yield* seed(fixture)
        const roots = yield* ProjectRoots.Service

        const a = yield* roots.forSession(sessionA)
        const b = yield* roots.forSession(sessionB)

        expect(a.folders.map((folder) => folder.directory).sort()).toEqual(
          [fixture.backend, fixture.frontend, fixture.database].sort(),
        )
        expect(b.folders.map((folder) => folder.directory)).toEqual([fixture.foreign])
        // Project A's folders are not in project B's set, so B's tools cannot reach them either.
        expect(b.folders.some((folder) => folder.directory === fixture.backend)).toBe(false)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("4. adding a folder association grants no permission by itself", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { projectA } = yield* seed(fixture)
        const projects = yield* ProjectV2.Service

        yield* projects.update({ projectID: projectA.id, roots: [fixture.backend, fixture.frontend] })

        expect(assertions).toEqual([])
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("5. a denied read of a foreign file returns no content", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const secret = path.join(fixture.foreign, "secret.txt")
        yield* write(secret, "project-b-secret\n")
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const outcome = yield* access.authorizeRead(secret, invocation(sessionA)).pipe(Effect.exit)

        expect(outcome._tag).toBe("Failure")
        expect(assertions.map((item) => item.action)).toEqual(["external_directory"])
        expect(assertions.every((item) => item.resources.every((resource) => !resource.includes("project-b-secret")))).toBe(true)
        expect(yield* read(secret)).toBe("project-b-secret\n")
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions, denyExternal: true })))
    }),
  )

  it.live("6. a denied write to a foreign file changes nothing and never reaches edit", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const secret = path.join(fixture.foreign, "secret.txt")
        yield* write(secret, "original\n")
        const { sessionA } = yield* seed(fixture)
        const registry = yield* Tool.Service

        const result = yield* executeTool(
          registry,
          {
            sessionID: sessionA,
            ...toolIdentity,
            call: { type: "tool-call" as const, id: "call-foreign-write", name: "write", input: { path: secret, content: "hijacked\n" } },
          },
        )

        expect(result.status).toBe("error")
        expect(assertions.map((item) => item.action)).toEqual(["external_directory"])
        expect(yield* read(secret)).toBe("original\n")
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions, denyExternal: true })))
    }),
  )

  it.live("7. traversal from an authorized folder to a foreign one needs external approval", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const target = yield* access.resolve(
          { path: path.join(fixture.backend, "..", "..", "project-b", "private", "secret.txt") },
          invocation(sessionA),
        )

        expect(target.root).toBeUndefined()
        expect(target.externalDirectory?.directory).toBe(fixture.foreign)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("8. mixed separators, dot segments and trailing separators cannot fake containment", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const mixed = fixture.foreign.replaceAll(path.sep, "/") + "/./nested/../secret.txt/"
        const target = yield* access.resolve({ path: mixed }, invocation(sessionA))

        expect(target.root).toBeUndefined()
        expect(target.externalDirectory?.directory).toBe(fixture.foreign)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("9. case and separator variants of an authorized folder stay internal", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const variant =
          process.platform === "win32"
            ? fixture.frontend.toUpperCase().replaceAll("\\", "/") + "/"
            : fixture.frontend + "/./"
        const target = yield* access.resolve({ path: variant + "app.tsx" }, invocation(sessionA))

        expect(target.root).toBe(fixture.frontend)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("10. the most specific folder owns a nested target", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { projectA, sessionA } = yield* seed(fixture)
        const projects = yield* ProjectV2.Service
        yield* projects.update({ projectID: projectA.id, roots: [fixture.backend, fixture.database, fixture.inner] })
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: path.join(fixture.inner, "index.ts") }, invocation(sessionA))

        expect(target.root).toBe(fixture.inner)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("11. a prospective file in an authorized folder is allowed with folder approval only", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: path.join(fixture.frontend, "new", "file.tsx") }, invocation(sessionA))
        yield* access.authorizeMutation([target], invocation(sessionA))

        expect(target.root).toBe(fixture.frontend)
        expect(assertions.map((item) => item.action)).toEqual(["external_directory"])
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("12. removing a folder does not touch its files", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const keep = path.join(fixture.frontend, "keep.tsx")
        yield* write(keep, "export {}\n")
        const { projectA } = yield* seed(fixture)
        const projects = yield* ProjectV2.Service

        yield* projects.update({ projectID: projectA.id, roots: [fixture.backend] })

        expect(yield* read(keep)).toBe("export {}\n")
        expect(yield* exists(keep)).toBe(true)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("13. a folder removed after resolution cannot be approved from the stale target", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { projectA, sessionA } = yield* seed(fixture)
        const projects = yield* ProjectV2.Service
        const access = yield* FileAccess.Service
        const target = yield* access.resolve({ path: path.join(fixture.frontend, "app.tsx"), kind: "file" }, invocation(sessionA))
        expect(target.root).toBe(fixture.frontend)

        yield* projects.update({ projectID: projectA.id, roots: [fixture.backend] })
        yield* access.authorizeMutation([target], invocation(sessionA))

        // Reclassified at approval time: the folder is no longer a project folder, so the request falls
        // back to the ordinary external gate instead of the stale association.
        expect(assertions.map((item) => item.action)).toEqual(["external_directory"])
        expect(assertions[0]?.resources).toEqual([path.join(fixture.frontend, "*").replaceAll("\\", "/")])
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("14. a project-wide search cannot reach a foreign folder", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        yield* write(path.join(fixture.backend, "a.ts"), "export const a = 1\n")
        yield* write(path.join(fixture.foreign, "b.ts"), "export const b = 2\n")
        const { sessionA } = yield* seed(fixture)
        const registry = yield* Tool.Service

        const result = yield* executeTool(
          registry,
          {
            sessionID: sessionA,
            ...toolIdentity,
            call: { type: "tool-call" as const, id: "call-scope", name: "glob", input: { pattern: "**/*.ts", scope: "project" } },
          },
        )

        expect(result.status).toBe("completed")
        const paths = (result.output as Array<{ path: string }>).map((entry) => entry.path)
        expect(paths).toEqual(["a.ts"])
        expect(paths.some((entry) => entry.includes("project-b"))).toBe(false)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("15. an explicit foreign search root is refused before any result", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        yield* write(path.join(fixture.foreign, "b.ts"), "export const b = 2\n")
        const { sessionA } = yield* seed(fixture)
        const registry = yield* Tool.Service

        const result = yield* executeTool(
          registry,
          {
            sessionID: sessionA,
            ...toolIdentity,
            call: {
              type: "tool-call" as const,
              id: "call-foreign-root",
              name: "glob",
              input: { pattern: "**/*.ts", path: fixture.foreign },
            },
          },
        )

        expect(result.status).toBe("error")
        expect(assertions.map((item) => item.action)).toEqual(["external_directory"])
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions, denyExternal: true })))
    }),
  )

  it.live("16. a terminal working directory outside the project needs approval", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const primary = yield* access.resolve({ path: ".", kind: "directory" }, invocation(sessionA))
        expect(primary.absolute).toBe(fixture.backend)

        const foreign = yield* access.resolve({ path: fixture.foreign, kind: "directory" }, invocation(sessionA))
        const outcome = yield* access.authorizeExternal([foreign], invocation(sessionA)).pipe(Effect.exit)

        expect(foreign.externalDirectory?.directory).toBe(fixture.foreign)
        expect(outcome._tag).toBe("Failure")
        expect(assertions.map((item) => item.action)).toEqual(["external_directory"])
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions, denyExternal: true })))
    }),
  )

  it.live("17. an unknown session falls back to the location-only boundary", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service
        const roots = yield* ProjectRoots.Service

        expect(yield* roots.forSession(SessionID.create())).toEqual({ projectID: undefined, folders: [] })
        const target = yield* access.resolve(
          { path: path.join(fixture.frontend, "app.tsx") },
          invocation(sessionA),
        )
        // Sanity check that the same path is internal for the real session, so the fallback above is
        // not an artefact of the fixture.
        expect(target.root).toBe(fixture.frontend)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("18. a link inside an authorized folder is classified by its target (R-1 fixed)", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        yield* write(path.join(fixture.foreign, "secret.txt"), "project-b-secret\n")
        yield* Effect.promise(() =>
          fs.symlink(
            fixture.foreign,
            path.join(fixture.database, "escape"),
            process.platform === "win32" ? "junction" : "dir",
          ),
        )
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const throughLink = yield* access.resolve(
          { path: path.join(fixture.database, "escape", "secret.txt") },
          invocation(sessionA),
        )

        // The path string is inside the database folder; the target is inside project B. Classification
        // follows the target, so this is external and names project B as the approval boundary.
        expect(throughLink.root).toBeUndefined()
        expect(throughLink.externalDirectory?.directory).toBe(
          AbsolutePath.make(yield* Effect.promise(() => fs.realpath(fixture.foreign))),
        )
        // The reported identity stays attributable to the path the caller named.
        expect(throughLink.absolute).toBe(
          AbsolutePath.make(path.join(fixture.database, "escape", "secret.txt")),
        )
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("18b. a write through a link outside the authorized folders is denied with no side effect", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        yield* Effect.promise(() =>
          fs.symlink(
            fixture.foreign,
            path.join(fixture.database, "escape"),
            process.platform === "win32" ? "junction" : "dir",
          ),
        )
        const { sessionA } = yield* seed(fixture)
        const registry = yield* Tool.Service
        const injected = path.join(fixture.foreign, "injected.txt")

        const result = yield* executeTool(registry, {
          sessionID: sessionA,
          ...toolIdentity,
          call: {
            type: "tool-call" as const,
            id: "call-link-write",
            name: "write",
            input: { path: path.join(fixture.database, "escape", "injected.txt"), content: "hijacked\n" },
          },
        })

        expect(result.status).toBe("error")
        expect(assertions.map((item) => item.action)).toEqual(["external_directory"])
        expect(yield* exists(injected)).toBe(false)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions, denyExternal: true })))
    }),
  )

  it.live("18c. a denied read through a link stops before the read approval", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        yield* write(path.join(fixture.foreign, "secret.txt"), "project-b-secret\n")
        yield* Effect.promise(() =>
          fs.symlink(
            fixture.foreign,
            path.join(fixture.database, "escape"),
            process.platform === "win32" ? "junction" : "dir",
          ),
        )
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const outcome = yield* access
          .authorizeRead(path.join(fixture.database, "escape", "secret.txt"), invocation(sessionA))
          .pipe(Effect.exit)

        expect(outcome._tag).toBe("Failure")
        expect(assertions.map((item) => item.action)).toEqual(["external_directory"])
        expect(assertions.every((item) => item.resources.every((resource) => !resource.includes("project-b-secret")))).toBe(true)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions, denyExternal: true })))
    }),
  )

  it.live("19. a broken link inside an authorized folder does not escape the boundary", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        yield* Effect.promise(() =>
          fs.symlink(
            path.join(fixture.external, "missing-target"),
            path.join(fixture.frontend, "broken"),
            process.platform === "win32" ? "junction" : "dir",
          ).catch(() => undefined),
        )
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const target = yield* access.resolve(
          { path: path.join(fixture.frontend, "broken", "file.ts") },
          invocation(sessionA),
        )

        expect(target.root).toBe(fixture.frontend)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )

  it.live("20. an unrelated directory outside every project stays external", () =>
    withTempDir(({ path: root }) => {
      const fixture = layout(root)
      const assertions: Permission.AssertInput[] = []
      return Effect.gen(function* () {
        yield* build(fixture)
        const { sessionA } = yield* seed(fixture)
        const access = yield* FileAccess.Service

        const target = yield* access.resolve({ path: path.join(fixture.external, "notes.txt") }, invocation(sessionA))

        expect(target.root).toBeUndefined()
        expect(target.externalDirectory?.directory).toBe(fixture.external)
      }).pipe(Effect.provide(graph({ directory: fixture.backend, assertions })))
    }),
  )
})
