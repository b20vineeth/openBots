export * as PermissionSaved from "./saved.js"

import { eq } from "drizzle-orm"
import { Cause, Context, DateTime, Effect, Layer, Schema } from "effect"
import { isSqlError } from "effect/sql/SqlError"
import type { EffectDrizzleQueryError } from "drizzle-orm/effect-core/errors"
import type { Project } from "@openbots/schema/project"
import { Database } from "../database/database.js"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { PermissionTable } from "./sql.js"
import { PermissionSaved } from "@openbots/schema/permission-saved"

export const ID = PermissionSaved.ID
export type ID = typeof ID.Type

export const Info = PermissionSaved.Info
export type Info = typeof Info.Type

export interface ListInput {
  readonly projectID?: Project.ID
}

export interface AddInput {
  readonly projectID: Project.ID
  readonly action: string
  readonly resources: readonly string[]
}

export interface UpdateInput {
  readonly id: ID
  readonly action?: string
  readonly resource?: string
}

export class NotFoundError extends Schema.TaggedError<NotFoundError>()("PermissionSaved.NotFoundError", {
  id: ID,
}) {}

export class ConflictError extends Schema.TaggedError<ConflictError>()("PermissionSaved.ConflictError", {
  id: ID,
  action: Schema.String,
  resource: Schema.String,
}) {}

export interface Interface {
  readonly list: (input?: ListInput) => Effect.Effect<ReadonlyArray<Info>>
  readonly add: (input: AddInput) => Effect.Effect<void>
  readonly update: (input: UpdateInput) => Effect.Effect<Info, NotFoundError | ConflictError>
  readonly remove: (id: ID) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/PermissionSaved") {}

/**
 * Stored answers are read on every permission evaluation, so the rows are kept per project until a
 * write through this service invalidates them. Nothing else writes this table, so an invalidation
 * cannot be missed; a second process editing the database directly is the documented limit of the
 * whole stored-policy model.
 */
const cachedProjects = 64
const cachedEntries = 2048

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db
    const cache = new Map<Project.ID, ReadonlyArray<Info>>()

    const read = (projectID?: Project.ID) =>
      Effect.gen(function* () {
        const rows = yield* db
          .select()
          .from(PermissionTable)
          .where(projectID ? eq(PermissionTable.project_id, projectID) : undefined)
          .all()
          .pipe(Effect.orDie)
        return rows.map(info)
      })

    const list = Effect.fnUntraced(function* (input?: ListInput) {
      const projectID = input?.projectID
      // A listing across projects is not an evaluation input, so it is never cached.
      if (!projectID) return yield* read()
      const cached = cache.get(projectID)
      if (cached) return cached
      const items = yield* read(projectID)
      // A project with an unusually large set keeps reading from the database rather than doubling it
      // in memory, and the oldest project is evicted so a long session cannot grow this without bound.
      if (items.length <= cachedEntries) {
        if (cache.size >= cachedProjects) cache.delete(cache.keys().next().value!)
        const snapshot = Object.freeze(items)
        cache.set(projectID, snapshot)
        return snapshot
      }
      return items
    })

    const add = Effect.fn("PermissionSaved.add")(function* (input: AddInput) {
      if (!input.resources.length) return
      cache.delete(input.projectID)
      yield* db
        .insert(PermissionTable)
        .values(
          input.resources.map((resource) => ({
            id: ID.create(),
            project_id: input.projectID,
            action: input.action,
            resource,
          })),
        )
        .onConflictDoNothing()
        .run()
        .pipe(Effect.orDie)
    })

    const update = Effect.fn("PermissionSaved.update")(function* (input: UpdateInput) {
      const current = yield* db
        .select()
        .from(PermissionTable)
        .where(eq(PermissionTable.id, input.id))
        .get()
        .pipe(Effect.orDie)
      if (!current) return yield* new NotFoundError({ id: input.id })
      cache.delete(current.project_id)
      const action = input.action ?? current.action
      const resource = input.resource ?? current.resource
      // The unique index rejects an edit that duplicates another saved permission in the project.
      const updated = yield* db
        .update(PermissionTable)
        .set({ action, resource })
        .where(eq(PermissionTable.id, input.id))
        .returning()
        .get()
        .pipe(
          Effect.catchIf(isUniqueViolation, () => new ConflictError({ id: input.id, action, resource })),
          Effect.catchTag("EffectDrizzleQueryError", (error) => Effect.die(error)),
        )
      if (!updated) return yield* new NotFoundError({ id: input.id })
      return info(updated)
    })

    const remove = Effect.fn("PermissionSaved.remove")(function* (id: ID) {
      const row = yield* db
        .select({ projectID: PermissionTable.project_id })
        .from(PermissionTable)
        .where(eq(PermissionTable.id, id))
        .get()
        .pipe(Effect.orDie)
      if (row) cache.delete(row.projectID)
      yield* db.delete(PermissionTable).where(eq(PermissionTable.id, id)).run().pipe(Effect.orDie)
    })

    return Service.of({ list, add, update, remove })
  }),
)

// Durable Object SQLite throws a plain Error without SQLite codes, so its unique violation is only in the message.
const isUniqueViolation = (error: EffectDrizzleQueryError) => {
  const sql = Cause.isCause(error.cause) ? Cause.squash(error.cause) : error.cause
  if (!isSqlError(sql)) return false
  return (
    sql.reason._tag === "UniqueViolation" ||
    (sql.reason.cause instanceof Error && sql.reason.cause.message.includes("SQLITE_CONSTRAINT_UNIQUE"))
  )
}

const info = (row: typeof PermissionTable.$inferSelect): Info => ({
  id: row.id,
  projectID: row.project_id,
  action: row.action,
  resource: row.resource,
  time: {
    created: DateTime.makeUnsafe(row.time_created),
    updated: DateTime.makeUnsafe(row.time_updated),
  },
})

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node] })
