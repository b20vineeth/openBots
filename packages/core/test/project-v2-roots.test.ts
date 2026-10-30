import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { mkdir, stat } from "node:fs/promises"
import path from "path"
import { eq } from "drizzle-orm"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Bus } from "@openbots/core/bus"
import { Database } from "@openbots/core/database/database"
import { ProjectV2 } from "@openbots/core/project-v2"
import { ProjectTable } from "@openbots/core/project/sql"
import { SessionTable } from "@openbots/core/session/sql"
import { Project } from "@openbots/core/project"
import { SessionID } from "@openbots/schema/session-id"
import { AbsolutePath } from "@openbots/core/schema"
import { testEffect } from "./lib/effect"
import { withTempDir } from "./fixture/tmpdir"

const it = testEffect(AppNodeBuilder.build(LayerNode.group([ProjectV2.node, Database.node, Bus.node])))

const abs = (value: string) => AbsolutePath.make(path.resolve(process.platform === "win32" ? "C:" + value : value))

// A project row is required by the session foreign key, so any test that seeds a
// conversation also seeds the legacy directory-based project it belongs to.
const seedSession = Effect.fnUntraced(function* (input: {
  projectV2ID: ProjectV2.ID
  projectID: Project.ID
  directory: AbsolutePath
}) {
  const db = (yield* Database.Service).db
  yield* db
    .insert(ProjectTable)
    .values({
      id: input.projectID,
      worktree: input.directory,
      sandboxes: [],
    })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  const sessionID = SessionID.create()
  yield* db
    .insert(SessionTable)
    .values({
      id: sessionID,
      project_id: input.projectID,
      project_v2_id: input.projectV2ID,
      directory: input.directory,
      slug: `slug-${sessionID}`,
      version: "test",
    })
    .run()
    .pipe(Effect.orDie)
  return sessionID
})

describe("ProjectV2 root persistence (WP-17A.02)", () => {
  it.effect("1. A single-folder project keeps its identity and primary folder", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const root = abs("/workspace/app")

      const created = yield* projects.create({ name: "App", roots: [root], defaultRoot: root })

      expect(created.id.startsWith("prj_")).toBe(true)
      expect(created.roots).toEqual([root])
      expect(created.defaultRoot).toBe(root)
    }),
  )

  it.effect("2. Adding a folder keeps the project id, the primary folder and the row count", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const main = abs("/workspace/app")
      const shared = abs("/workspace/shared")

      const created = yield* projects.create({ name: "App", roots: [main], defaultRoot: main })
      const updated = yield* projects.update({ projectID: created.id, roots: [main, shared] })

      expect(updated.id).toBe(created.id)
      expect(updated.roots).toEqual([main, shared])
      expect(updated.defaultRoot).toBe(main)
      expect(yield* projects.list()).toHaveLength(1)
    }),
  )

  it.effect("3. Three folders keep insertion order across updates and reads", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const roots = [abs("/w/one"), abs("/w/two"), abs("/w/three")]

      const created = yield* projects.create({ name: "Ordered", roots, defaultRoot: roots[0] })
      expect(created.roots).toEqual(roots)

      const renamed = yield* projects.update({ projectID: created.id, name: "Ordered Again" })
      expect(renamed.roots).toEqual(roots)

      const reloaded = yield* projects.get(created.id)
      expect(reloaded.roots).toEqual(roots)
      expect(reloaded.defaultRoot).toBe(roots[0])
    }),
  )

  it.effect("4. Duplicate associations are rejected and an unchanged root set is accepted", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const main = abs("/w/main")
      const extra = abs("/w/extra")
      const created = yield* projects.create({ name: "Dupes", roots: [main, extra], defaultRoot: main })

      const duplicate = yield* projects.update({ projectID: created.id, roots: [main, extra, main] }).pipe(Effect.flip)
      expect(duplicate._tag).toBe("ProjectV2.ValidationError")
      expect((yield* projects.get(created.id)).roots).toEqual([main, extra])

      // A trailing separator names the same directory, so it is stored in canonical form.
      const canonical = yield* projects.update({
        projectID: created.id,
        roots: [AbsolutePath.make(main + path.sep), extra],
      })
      expect(canonical.roots).toEqual([main, extra])

      // Re-saving the identical set is a no-op for the folder list.
      const idempotent = yield* projects.update({ projectID: created.id, roots: [main, extra] })
      expect(idempotent.roots).toEqual([main, extra])
    }),
  )

  it.effect("5. Removing an unused folder persists and never deletes the directory", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      yield* withTempDir((tmp) =>
        Effect.gen(function* () {
          const main = AbsolutePath.make(tmp.path)
          const extra = AbsolutePath.make(path.join(tmp.path, "extra"))
          const marker = path.join(extra, "kept.txt")
          yield* Effect.promise(() => mkdir(extra, { recursive: true }))
          yield* Effect.promise(() => Bun.write(marker, "kept"))

          const created = yield* projects.create({ name: "Removable", roots: [main, extra], defaultRoot: main })
          const updated = yield* projects.update({ projectID: created.id, roots: [main] })

          expect(updated.roots).toEqual([main])
          expect(updated.defaultRoot).toBe(main)
          expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(true)
        }),
      )
    }),
  )

  it.effect("6. Removing a folder that conversations still use is refused with no side effect", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const db = (yield* Database.Service).db
      yield* withTempDir((tmp) =>
        Effect.gen(function* () {
          const main = AbsolutePath.make(tmp.path)
          const extra = AbsolutePath.make(path.join(tmp.path, "extra"))
          const created = yield* projects.create({ name: "In Use", roots: [main, extra], defaultRoot: main })
          const sessionID = yield* seedSession({
            projectV2ID: created.id,
            projectID: Project.ID.make("legacy-in-use"),
            directory: AbsolutePath.make(path.join(extra, "nested")),
          })

          const error = yield* projects.update({ projectID: created.id, roots: [main] }).pipe(Effect.flip)
          expect(error._tag).toBe("ProjectV2.ValidationError")
          if (error._tag === "ProjectV2.ValidationError") {
            expect(error.field).toBe("roots")
            expect(error.message).toContain("1 conversation(s) still use it")
          }

          const unchanged = yield* projects.get(created.id)
          expect(unchanged.roots).toEqual([main, extra])
          expect(unchanged.defaultRoot).toBe(main)
          expect(unchanged.time.updated).toBe(created.time.updated)

          const session = yield* db
            .select({ directory: SessionTable.directory, projectV2ID: SessionTable.project_v2_id })
            .from(SessionTable)
            .where(eq(SessionTable.id, sessionID))
            .get()
            .pipe(Effect.orDie)
          expect(session?.directory).toBe(path.join(extra, "nested"))
          expect(session?.projectV2ID).toBe(created.id)
        }),
      )
    }),
  )

  it.effect("7. A sibling directory that only shares a prefix does not block removal", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      yield* withTempDir((tmp) =>
        Effect.gen(function* () {
          const first = AbsolutePath.make(path.join(tmp.path, "repo"))
          const second = AbsolutePath.make(path.join(tmp.path, "repo-tools"))
          const created = yield* projects.create({ name: "Siblings", roots: [first, second], defaultRoot: first })
          yield* seedSession({
            projectV2ID: created.id,
            projectID: Project.ID.make("legacy-sibling"),
            directory: AbsolutePath.make(path.join(second, "pkg")),
          })

          // Removing the primary folder requires naming the replacement primary in the same edit.
          const updated = yield* projects.update({ projectID: created.id, roots: [second], defaultRoot: second })
          expect(updated.roots).toEqual([second])
          expect(updated.defaultRoot).toBe(second)
        }),
      )
    }),
  )

  it.effect("8. A primary folder outside the configured roots is rejected without changing the row", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const main = abs("/w/main")
      const outside = abs("/w/outside")
      const created = yield* projects.create({ name: "Primary", roots: [main], defaultRoot: main })

      const error = yield* projects.update({ projectID: created.id, defaultRoot: outside }).pipe(Effect.flip)
      expect(error._tag).toBe("ProjectV2.ValidationError")
      expect((yield* projects.get(created.id)).defaultRoot).toBe(main)
    }),
  )

  it.effect("9. Archive and restore preserve folder associations", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const roots = [abs("/w/main"), abs("/w/shared")]
      const created = yield* projects.create({ name: "Archived", roots, defaultRoot: roots[0] })

      const archived = yield* projects.archive(created.id)
      expect(archived.roots).toEqual(roots)
      expect(archived.defaultRoot).toBe(roots[0])

      const restored = yield* projects.restore(created.id)
      expect(restored.roots).toEqual(roots)
      expect(restored.defaultRoot).toBe(roots[0])
    }),
  )

  it.effect("10. Renaming a legacy single-root project keeps its id, metadata and folder", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const main = abs("/legacy/single")
      const created = yield* projects.create({
        name: "Legacy",
        description: "kept",
        instructions: "keep me",
        roots: [main],
        defaultRoot: main,
      })

      const renamed = yield* projects.update({ projectID: created.id, name: "Legacy Renamed" })

      expect(renamed.id).toBe(created.id)
      expect(renamed.name).toBe("Legacy Renamed")
      expect(renamed.description).toBe("kept")
      expect(renamed.instructions).toBe("keep me")
      expect(renamed.roots).toEqual([main])
      expect(renamed.defaultRoot).toBe(main)
    }),
  )

  it.effect("11. Adding a folder grants no filesystem permission", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      const db = (yield* Database.Service).db
      const main = abs("/w/main")
      const extra = abs("/w/extra")
      const created = yield* projects.create({ name: "No Grant", roots: [main], defaultRoot: main })
      yield* projects.update({ projectID: created.id, roots: [main, extra] })

      const permissions = yield* db.all(`SELECT * FROM permission;`).pipe(Effect.orDie)
      expect(permissions.some((row) => (row as { project_id?: string }).project_id === created.id)).toBe(false)
    }),
  )

  it.live("12. Folder associations survive a database reopen, and removal never touches the directory", () =>
    Effect.gen(function* () {
      yield* withTempDir((tmp) =>
        Effect.gen(function* () {
          const dbPath = path.join(tmp.path, "roots-reopen.sqlite")
          const layer = AppNodeBuilder.build(
            LayerNode.group([ProjectV2.node, Database.configured({ path: dbPath }), Bus.node]),
          )
          const main = AbsolutePath.make(path.join(tmp.path, "main"))
          const shared = AbsolutePath.make(path.join(tmp.path, "shared"))
          const third = AbsolutePath.make(path.join(tmp.path, "third"))
          yield* Effect.promise(() =>
            Promise.all([
              mkdir(main, { recursive: true }),
              mkdir(shared, { recursive: true }),
              mkdir(third, { recursive: true }),
            ]),
          )

          const createdID = yield* Effect.gen(function* () {
            const projects = yield* ProjectV2.Service
            const created = yield* projects.create({
              name: "Reopened",
              roots: [main, shared, third],
              defaultRoot: shared,
            })
            return created.id
          }).pipe(Effect.provide(layer))

          const loaded = yield* Effect.gen(function* () {
            const projects = yield* ProjectV2.Service
            return yield* projects.get(createdID)
          }).pipe(Effect.provide(layer))

          expect(loaded.roots).toEqual([main, shared, third])
          expect(loaded.defaultRoot).toBe(shared)

          // Removing an association is metadata only. No conversation lives under `third`, so the edit is allowed,
          // and the directory on disk must be untouched afterwards.
          const removed = yield* Effect.gen(function* () {
            const projects = yield* ProjectV2.Service
            return yield* projects.update({ projectID: createdID, roots: [main, shared] })
          }).pipe(Effect.provide(layer))
          expect(removed.roots).toEqual([main, shared])
          expect(removed.defaultRoot).toBe(shared)
          expect(yield* Effect.promise(() => stat(third).then(() => true, () => false))).toBe(true)
        }),
      )
    }),
  )
})
