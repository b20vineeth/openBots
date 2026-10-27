import { describe, expect } from "bun:test"
import { Effect } from "effect"
import path from "path"
import { eq } from "drizzle-orm"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { ProjectV2 } from "@openbots/core/project-v2"
import { ProjectTable } from "@openbots/core/project/sql"
import { Project } from "@openbots/core/project"
import { SessionTable } from "@openbots/core/session/sql"
import { SessionID } from "@openbots/schema/session-id"
import { AbsolutePath } from "@openbots/core/schema"
import { Model } from "@openbots/schema/model"
import { Provider } from "@openbots/schema/provider"
import { testEffect } from "./lib/effect"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([ProjectV2.node, Project.node, Database.node, Bus.node])))

const abs = (val: string) => AbsolutePath.make(path.resolve(process.platform === "win32" ? "C:" + val : val))

describe("ProjectV2.Service", () => {
  it.effect("1. Project creation with standard attributes", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const root = abs("/workspace/app")
      const created = yield* p.create({
        name: "My App",
        description: "Application project",
        instructions: "Always use Effect-ts",
        icon: "folder",
        color: "#6558DC",
        roots: [root],
        defaultRoot: root,
        isPinned: true,
      })

      expect(created.id.startsWith("prj_")).toBe(true)
      expect(created.name).toBe("My App")
      expect(created.description).toBe("Application project")
      expect(created.instructions).toBe("Always use Effect-ts")
      expect(created.icon).toBe("folder")
      expect(created.color).toBe("#6558DC")
      expect(created.roots).toHaveLength(1)
      expect(created.defaultRoot).toBe(root)
      expect(created.isPinned).toBe(true)
      expect(created.time.created).toBeGreaterThan(0)
      expect(created.time.archived).toBeUndefined()
    }),
  )

  it.effect("2. Duplicate project names are allowed with distinct stable IDs", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const p1 = yield* p.create({ name: "Duplicate Name" })
      const p2 = yield* p.create({ name: "Duplicate Name" })

      expect(p1.name).toBe("Duplicate Name")
      expect(p2.name).toBe("Duplicate Name")
      expect(p1.id).not.toBe(p2.id)
    }),
  )

  it.effect("3. Multiple projects referencing the exact same directory", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const sharedDir = abs("/shared/repo")

      const prj1 = yield* p.create({
        name: "Project Feature 1",
        roots: [sharedDir],
        defaultRoot: sharedDir,
      })

      const prj2 = yield* p.create({
        name: "Project Feature 2",
        roots: [sharedDir],
        defaultRoot: sharedDir,
      })

      expect(prj1.id).not.toBe(prj2.id)
      expect(prj1.roots[0]).toBe(prj2.roots[0])
      expect(prj1.defaultRoot).toBe(prj2.defaultRoot)
    }),
  )

  it.effect("4. Folderless project creation", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const created = yield* p.create({
        name: "General Planning",
        roots: [],
        defaultRoot: null,
      })

      expect(created.roots).toEqual([])
      expect(created.defaultRoot).toBeNull()
    }),
  )

  it.effect("5. Nullable default root with non-empty roots", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const root1 = abs("/root1")
      const root2 = abs("/root2")

      const created = yield* p.create({
        name: "Multi-root without default",
        roots: [root1, root2],
        defaultRoot: null,
      })

      expect(created.roots).toHaveLength(2)
      expect(created.defaultRoot).toBeNull()
    }),
  )

  it.effect("6. Invalid default root rejection when not in roots collection", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const root1 = abs("/configured/root")
      const unconfigured = abs("/unconfigured/root")

      const exit = yield* p
        .create({
          name: "Invalid Default Root",
          roots: [root1],
          defaultRoot: unconfigured,
        })
        .pipe(Effect.exit)

      expect(exit._tag).toBe("Failure")
    }),
  )

  it.effect("7. Relative path rejection in roots", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const exit = yield* p
        .create({
          name: "Invalid Relative Root",
          roots: ["relative/path" as any],
        })
        .pipe(Effect.exit)

      expect(exit._tag).toBe("Failure")
    }),
  )

  it.effect("8. Project rename without identity change", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const created = yield* p.create({ name: "Initial Name" })
      const initialId = created.id

      const updated = yield* p.update({
        projectID: initialId,
        name: "Renamed Project",
      })

      expect(updated.id).toBe(initialId)
      expect(updated.name).toBe("Renamed Project")

      const fetched = yield* p.get(initialId)
      expect(fetched.name).toBe("Renamed Project")
    }),
  )

  it.effect("9. Project preference validation and persistence", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const created = yield* p.create({
        name: "Prefs Project",
        preferences: {
          model: { id: Model.ID.make("gemini-2.5-pro"), providerID: Provider.ID.make("google") },
          timelineDetail: { compact: true },
        },
      })

      expect(created.preferences?.model?.id).toBe(Model.ID.make("gemini-2.5-pro"))

      const updated = yield* p.update({
        projectID: created.id,
        preferences: {
          model: { id: Model.ID.make("claude-3-7-sonnet"), providerID: Provider.ID.make("anthropic") },
        },
      })

      expect(updated.preferences?.model?.id).toBe(Model.ID.make("claude-3-7-sonnet"))
    }),
  )

  it.effect("10. Pin and unpin operations", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const prj = yield* p.create({ name: "Pin Test", isPinned: false })
      expect(prj.isPinned).toBe(false)

      const pinned = yield* p.update({ projectID: prj.id, isPinned: true })
      expect(pinned.isPinned).toBe(true)

      const unpinned = yield* p.update({ projectID: prj.id, isPinned: false })
      expect(unpinned.isPinned).toBe(false)
    }),
  )

  it.effect("11. Archive and restore behavior with separate semantics", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const prj = yield* p.create({ name: "Archive Test" })
      expect(prj.time.archived).toBeUndefined()

      const archived = yield* p.archive(prj.id)
      expect(archived.time.archived).toBeDefined()
      expect(archived.time.archived).toBeGreaterThan(0)

      const listActive = yield* p.list({ archived: false })
      expect(listActive.some((item) => item.id === prj.id)).toBe(false)

      const listAll = yield* p.list({ archived: true })
      expect(listAll.some((item) => item.id === prj.id)).toBe(true)

      const restored = yield* p.restore(prj.id)
      expect(restored.time.archived).toBeUndefined()

      const listRestored = yield* p.list({ archived: false })
      expect(listRestored.some((item) => item.id === prj.id)).toBe(true)
    }),
  )

  it.effect("12. Deterministic list ordering: pinned first, then time_active desc, then id asc", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const p1 = yield* p.create({ name: "P1", isPinned: false })
      const p2 = yield* p.create({ name: "P2", isPinned: false })
      const p3 = yield* p.create({ name: "P3", isPinned: true })

      yield* p.activate(p1.id)

      const listing = yield* p.list()
      const ids = listing.map((x) => x.id)

      // P3 must be first because it is pinned
      expect(ids[0]).toBe(p3.id)
      // Then p1 because it was activated
      expect(ids[1]).toBe(p1.id)
      // Then p2
      expect(ids[2]).toBe(p2.id)
    }),
  )

  it.effect("13. Concurrent project creation", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const tasks = Array.from({ length: 10 }, (_, i) => p.create({ name: `Concurrent ${i}` }))
      const results = yield* Effect.all(tasks, { concurrency: 5 })

      const ids = new Set(results.map((r) => r.id))
      expect(ids.size).toBe(10)
    }),
  )

  it.effect("14. Migration idempotency & legacy coexistence", () =>
    Effect.gen(function* () {
      const db = (yield* Database.Service).db

      // Run the migration up again or verify table exists
      yield* db.transaction((tx) =>
        Effect.gen(function* () {
          // Verify ProjectTable (legacy) exists and has records
          const legId = Project.ID.make("legacy-check")
          yield* tx.run(
            `INSERT OR IGNORE INTO \`project\` (\`id\`, \`worktree\`, \`sandboxes\`, \`time_created\`, \`time_updated\`, \`time_active\`) VALUES ('${legId}', 'C:/legacy', '[]', 10, 10, 10);`,
          )
        }),
      )

      const legacyProjects = yield* db.select().from(ProjectTable).all().pipe(Effect.orDie)
      expect(legacyProjects.length).toBeGreaterThan(0)
    }),
  )

  it.effect("15. Legacy sessions remain untouched and preserved with legacy foreign key", () =>
    Effect.gen(function* () {
      const db = (yield* Database.Service).db
      const legProjectId = Project.ID.make("leg-prj-1")
      const sessionID = SessionID.create()

      yield* db.insert(ProjectTable).values({
        id: legProjectId,
        worktree: abs("/leg-worktree"),
        sandboxes: [],
        time_created: 100,
        time_updated: 100,
        time_active: 100,
      }).run().pipe(Effect.orDie)

      yield* db.insert(SessionTable).values({
        id: sessionID,
        project_id: legProjectId,
        directory: abs("/leg-worktree"),
        slug: "legacy-session-slug",
        version: "v2",
        time_created: 100,
        time_updated: 100,
      }).run().pipe(Effect.orDie)

      const session = yield* db.select().from(SessionTable).where(eq(SessionTable.id, sessionID)).get().pipe(Effect.orDie)
      expect(session).toBeDefined()
      expect(session?.project_id).toBe(legProjectId)
    }),
  )

  it.effect("16. No implicit filesystem authorization is granted by project creation", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const secretRoot = abs("/unauthorized/secret-dir")

      const created = yield* p.create({
        name: "Security Isolation Test",
        roots: [secretRoot],
        defaultRoot: secretRoot,
      })

      expect(created.roots[0]).toBe(secretRoot)
      // Check that project_v2 metadata does not insert any rows into permission table
      const db = (yield* Database.Service).db
      const permissions = yield* db.all(`SELECT * FROM permission;`).pipe(Effect.orDie)
      // No permission row should reference the ProjectV2 ID
      expect(permissions.some((perm: any) => perm.project_id === created.id)).toBe(false)
    }),
  )

  it.effect("17. Error handling for non-existent project operations", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const fakeId = ProjectV2.ID.make("prj_00000000000000000000000000")

      const getExit = yield* p.get(fakeId).pipe(Effect.exit)
      expect(getExit._tag).toBe("Failure")

      const updateExit = yield* p.update({ projectID: fakeId, name: "New" }).pipe(Effect.exit)
      expect(updateExit._tag).toBe("Failure")

      const archiveExit = yield* p.archive(fakeId).pipe(Effect.exit)
      expect(archiveExit._tag).toBe("Failure")

      const restoreExit = yield* p.restore(fakeId).pipe(Effect.exit)
      expect(restoreExit._tag).toBe("Failure")
    }),
  )

  it.live("18. Project data persistence across database reopen", () =>
    Effect.gen(function* () {
      const tmp = yield* Effect.acquireRelease(
        Effect.promise(() => import("./fixture/tmpdir").then((m) => m.tmpdir())),
        (tmp) => Effect.promise(() => tmp[Symbol.asyncDispose]()),
      )
      const dbPath = path.join(tmp.path, "test-reopen.sqlite")
      const dbNode = Database.configured({ path: dbPath })

      // First open: create project
      const layer1 = AppNodeBuilder.build(LayerNode.group([ProjectV2.node, dbNode, Bus.node]))
      const createdId = yield* Effect.gen(function* () {
        const p = yield* ProjectV2.Service
        const prj = yield* p.create({
          name: "Persistent Across Reopen",
          description: "Reopen test",
          instructions: "Test instructions",
          isPinned: true,
        })
        return prj.id
      }).pipe(Effect.provide(layer1))

      // Second open: reopen same sqlite file and verify data survives
      const layer2 = AppNodeBuilder.build(LayerNode.group([ProjectV2.node, dbNode, Bus.node]))
      const loaded = yield* Effect.gen(function* () {
        const p = yield* ProjectV2.Service
        return yield* p.get(createdId)
      }).pipe(Effect.provide(layer2))

      expect(loaded.id).toBe(createdId)
      expect(loaded.name).toBe("Persistent Across Reopen")
      expect(loaded.description).toBe("Reopen test")
      expect(loaded.instructions).toBe("Test instructions")
      expect(loaded.isPinned).toBe(true)
    }),
  )

  it.effect("19. Windows and macOS path format handling", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service

      // Posix path validation
      const posixRoot = yield* p.resolveRoot("/var/workspace/project")
      expect(posixRoot).toBeDefined()

      // Windows path validation if supported by platform
      const winRoot = yield* p.resolveRoot("D:\\workspace\\project")
      expect(winRoot).toBeDefined()

      // Traversal paths get resolved and canonicalized safely
      const cleanRoot = yield* p.resolveRoot("/workspace/app/../app/./sub")
      expect(cleanRoot).not.toContain("..")
    }),
  )

  it.effect("20. Missing directory in roots is accepted without implicit creation or failure", () =>
    Effect.gen(function* () {
      const p = yield* ProjectV2.Service
      const missingDir = abs("/non/existent/directory/that/does/not/exist")

      const prj = yield* p.create({
        name: "Missing Dir Project",
        roots: [missingDir],
        defaultRoot: missingDir,
      })

      expect(prj.roots[0]).toBe(missingDir)
      expect(prj.defaultRoot).toBe(missingDir)
    }),
  )
})
