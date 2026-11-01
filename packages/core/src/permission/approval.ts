export * as ProjectApproval from "./approval.js"

import { and, eq } from "drizzle-orm"
import { Context, Effect, Layer, Option, Schema } from "effect"
import type { Project } from "@openbots/schema/project"
import { Permission } from "@openbots/schema/permission"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Database } from "../database/database.js"
import { ProjectApprovalTable } from "./approval.sql.js"

export const Settings = Permission.ApprovalSettings
export type Settings = Permission.ApprovalSettings

export const Policy = Permission.ApprovalPolicy
export type Policy = Permission.ApprovalPolicy

export const Categories = Permission.ApprovalCategories
export type Categories = Permission.ApprovalCategories

/** Every project without a stored policy asks before critical actions, at this revision. */
export const defaultPolicy = (): Policy => ({ ...Permission.ApprovalDefault, revision: Permission.ApprovalDefaultRevision })

/**
 * The project changed its policy between the caller reading it and writing it. The write is refused
 * rather than applied on top of a policy the caller never saw.
 */
export class ConflictError extends Schema.TaggedError<ConflictError>()("ProjectApproval.ConflictError", {
  projectID: Schema.String,
  expected: Schema.Int,
  actual: Schema.Int,
}) {}

export interface Interface {
  readonly get: (projectID: Project.ID) => Effect.Effect<Policy>
  readonly set: (input: {
    readonly projectID: Project.ID
    readonly settings: Settings
    /** The revision the caller based its edit on; omitted writes unconditionally. */
    readonly expectedRevision?: number
  }) => Effect.Effect<Policy, ConflictError>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/ProjectApproval") {}

// The stored JSON is a trust boundary: an older build, a hand-edited database, or a partial write can
// contain values this build does not understand, and any of them must fall back to asking.
const decode = Schema.decodeUnknownOption(Permission.ApprovalSettings)

/** Categories answer "ask" when unset, so an explicit ask and an absent entry are the same policy. */
const answer = (categories: Categories, category: Permission.CriticalCategory) => categories[category] ?? "ask"

const equal = (left: Settings, right: Settings) =>
  left.mode === right.mode &&
  Permission.CriticalCategories.every(
    (category) => answer(left.categories ?? {}, category) === answer(right.categories ?? {}, category),
  )

const policy = (row: typeof ProjectApprovalTable.$inferSelect): Policy => ({
  mode: row.mode,
  categories: row.categories ?? {},
  revision: row.revision,
})

const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const db = (yield* Database.Service).db

    const get = Effect.fn("ProjectApproval.get")(function* (projectID: Project.ID) {
      const row = yield* db
        .select()
        .from(ProjectApprovalTable)
        .where(eq(ProjectApprovalTable.project_id, projectID))
        .get()
        .pipe(Effect.orDie)
      if (!row) return defaultPolicy()
      const stored = decode({ mode: row.mode, categories: row.categories ?? {} })
      // A stored policy this build cannot read asks before critical actions; the revision is still
      // reported, so a settings page that saves the safe defaults it was shown replaces exactly the
      // record it read.
      if (Option.isNone(stored)) {
        yield* Effect.logWarning("project approval policy could not be read; asking instead", {
          projectID,
          revision: row.revision,
        })
        return { ...Permission.ApprovalDefault, revision: row.revision }
      }
      return { ...stored.value, revision: row.revision }
    })

    /**
     * Writes the policy when it still is the one the caller read. The comparison and the write are
     * one statement, so two settings pages saving the same project cannot both think they won.
     */
    const set = Effect.fn("ProjectApproval.set")(function* (input: {
      readonly projectID: Project.ID
      readonly settings: Settings
      readonly expectedRevision?: number
    }) {
      const current = yield* get(input.projectID)
      const expected = input.expectedRevision ?? current.revision
      if (expected !== current.revision)
        return yield* new ConflictError({
          projectID: input.projectID,
          expected,
          actual: current.revision,
        })
      // Nothing to store: an unchanged policy keeps its revision, so a no-op save cannot invalidate
      // decisions that were made under it.
      if (equal(current, input.settings)) return current

      const next = current.revision + 1
      const updated = yield* db
        .update(ProjectApprovalTable)
        .set({
          mode: input.settings.mode,
          categories: input.settings.categories,
          revision: next,
          time_updated: Date.now(),
        })
        .where(
          and(
            eq(ProjectApprovalTable.project_id, input.projectID),
            eq(ProjectApprovalTable.revision, current.revision),
          ),
        )
        .returning()
        .get()
        .pipe(Effect.orDie)
      if (updated) return policy(updated)

      // A first policy for this project has no row to compare against; the insert is still guarded so
      // a concurrent first write cannot be overwritten.
      const inserted = yield* db
        .insert(ProjectApprovalTable)
        .values({
          project_id: input.projectID,
          mode: input.settings.mode,
          categories: input.settings.categories,
          revision: next,
        })
        .onConflictDoNothing()
        .returning()
        .get()
        .pipe(Effect.orDie)
      if (inserted) return policy(inserted)

      const latest = yield* get(input.projectID)
      return yield* new ConflictError({ projectID: input.projectID, expected, actual: latest.revision })
    })

    return Service.of({ get, set })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node] })
