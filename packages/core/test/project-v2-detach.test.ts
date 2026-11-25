import { describe, expect } from "bun:test"
import { Effect } from "effect"
import { mkdir } from "node:fs/promises"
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

/** The session foreign keys require a legacy project row, so each fixture seeds one. */
const seedSession = Effect.fnUntraced(function* (input: {
  projectV2ID: ProjectV2.ID
  projectID: Project.ID
  directory: AbsolutePath
}) {
  const db = (yield* Database.Service).db
  yield* db
    .insert(ProjectTable)
    .values({ id: input.projectID, worktree: input.directory, sandboxes: [] })
    .onConflictDoNothing()
    .run()
    .pipe(Effect.orDie)
  const sessionID = SessionID.create()
  const slug = `slug-${sessionID}`
  yield* db
    .insert(SessionTable)
    .values({
      id: sessionID,
      project_id: input.projectID,
      project_v2_id: input.projectV2ID,
      directory: input.directory,
      slug,
      version: "test",
    })
    .run()
    .pipe(Effect.orDie)

  return { sessionID, slug }
})

const readSession = (id: string) =>
  Effect.gen(function* () {
    const db = (yield* Database.Service).db

    return yield* db
      .select({
        id: SessionTable.id,
        slug: SessionTable.slug,
        directory: SessionTable.directory,
        projectV2ID: SessionTable.project_v2_id,
      })
      .from(SessionTable)
      .where(eq(SessionTable.id, SessionID.make(id)))
      .get()
      .pipe(Effect.orDie)
  })

describe("ProjectV2 source folder removal (OB-DEF-001)", () => {
  it.effect("detaching keeps the conversation and moves it to the primary folder", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      yield* withTempDir((tmp) =>
        Effect.gen(function* () {
          const main = AbsolutePath.make(tmp.path)
          const extra = AbsolutePath.make(path.join(tmp.path, "extra"))
          const marker = path.join(extra, "kept.txt")
          yield* Effect.promise(() => mkdir(extra, { recursive: true }))
          yield* Effect.promise(() => Bun.write(marker, "kept"))

          const created = yield* projects.create({ name: "Detach", roots: [main, extra], defaultRoot: main })
          const seeded = yield* seedSession({
            projectV2ID: created.id,
            projectID: Project.ID.make("legacy-detach"),
            directory: AbsolutePath.make(path.join(extra, "nested")),
          })

          const updated = yield* projects.update({
            projectID: created.id,
            roots: [main],
            removeRoots: "detach",
          })

          expect(updated.roots).toEqual([main])
          expect(updated.defaultRoot).toBe(main)

          const session = yield* readSession(seeded.sessionID)
          // The conversation survives with its identity intact; only its working directory moved.
          expect(session?.id).toBe(seeded.sessionID)
          expect(session?.slug).toBe(seeded.slug)
          expect(session?.directory).toBe(main)
          expect(session?.projectV2ID).toBe(created.id)

          // The removed folder and its contents are never deleted.
          expect(yield* Effect.promise(() => Bun.file(marker).exists())).toBe(true)
        }),
      )
    }),
  )

  it.effect("reassigning moves the conversation to the folder the caller names", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      yield* withTempDir((tmp) =>
        Effect.gen(function* () {
          const main = AbsolutePath.make(tmp.path)
          const extra = AbsolutePath.make(path.join(tmp.path, "extra"))
          const other = AbsolutePath.make(path.join(tmp.path, "other"))
          yield* Effect.promise(() => mkdir(extra, { recursive: true }))
          yield* Effect.promise(() => mkdir(other, { recursive: true }))

          const created = yield* projects.create({
            name: "Reassign",
            roots: [main, extra, other],
            defaultRoot: main,
          })
          const seeded = yield* seedSession({
            projectV2ID: created.id,
            projectID: Project.ID.make("legacy-reassign"),
            directory: AbsolutePath.make(path.join(extra, "nested")),
          })

          yield* projects.update({
            projectID: created.id,
            roots: [main, other],
            removeRoots: "reassign",
            reassignTo: other,
          })

          const session = yield* readSession(seeded.sessionID)
          expect(session?.directory).toBe(other)
          expect(session?.projectV2ID).toBe(created.id)
        }),
      )
    }),
  )

  it.effect("reassigning without a target is refused and changes nothing", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      yield* withTempDir((tmp) =>
        Effect.gen(function* () {
          const main = AbsolutePath.make(tmp.path)
          const extra = AbsolutePath.make(path.join(tmp.path, "extra"))
          yield* Effect.promise(() => mkdir(extra, { recursive: true }))

          const created = yield* projects.create({ name: "No target", roots: [main, extra], defaultRoot: main })
          const seeded = yield* seedSession({
            projectV2ID: created.id,
            projectID: Project.ID.make("legacy-no-target"),
            directory: AbsolutePath.make(path.join(extra, "nested")),
          })

          const error = yield* projects
            .update({ projectID: created.id, roots: [main], removeRoots: "reassign" })
            .pipe(Effect.flip)

          expect(error._tag).toBe("ProjectV2.ValidationError")
          if (error._tag === "ProjectV2.ValidationError") expect(error.field).toBe("reassignTo")

          const unchanged = yield* projects.get(created.id)
          expect(unchanged.roots).toEqual([main, extra])
          expect((yield* readSession(seeded.sessionID))?.directory).toBe(path.join(extra, "nested"))
        }),
      )
    }),
  )

  it.effect("reassigning to a folder that is not configured is refused", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      yield* withTempDir((tmp) =>
        Effect.gen(function* () {
          const main = AbsolutePath.make(tmp.path)
          const extra = AbsolutePath.make(path.join(tmp.path, "extra"))
          const outside = AbsolutePath.make(path.join(tmp.path, "outside"))
          yield* Effect.promise(() => mkdir(extra, { recursive: true }))
          yield* Effect.promise(() => mkdir(outside, { recursive: true }))

          const created = yield* projects.create({ name: "Outside", roots: [main, extra], defaultRoot: main })
          yield* seedSession({
            projectV2ID: created.id,
            projectID: Project.ID.make("legacy-outside"),
            directory: AbsolutePath.make(path.join(extra, "nested")),
          })

          const error = yield* projects
            .update({ projectID: created.id, roots: [main], removeRoots: "reassign", reassignTo: outside })
            .pipe(Effect.flip)

          expect(error._tag).toBe("ProjectV2.ValidationError")
          expect((yield* projects.get(created.id)).roots).toEqual([main, extra])
        }),
      )
    }),
  )

  it.effect("the default policy still refuses the removal", () =>
    Effect.gen(function* () {
      const projects = yield* ProjectV2.Service
      yield* withTempDir((tmp) =>
        Effect.gen(function* () {
          const main = AbsolutePath.make(tmp.path)
          const extra = AbsolutePath.make(path.join(tmp.path, "extra"))
          yield* Effect.promise(() => mkdir(extra, { recursive: true }))

          const created = yield* projects.create({ name: "Default", roots: [main, extra], defaultRoot: main })
          yield* seedSession({
            projectV2ID: created.id,
            projectID: Project.ID.make("legacy-default"),
            directory: AbsolutePath.make(path.join(extra, "nested")),
          })

          const error = yield* projects.update({ projectID: created.id, roots: [main] }).pipe(Effect.flip)

          expect(error._tag).toBe("ProjectV2.ValidationError")
          if (error._tag === "ProjectV2.ValidationError") expect(error.field).toBe("roots")
        }),
      )
    }),
  )
})
