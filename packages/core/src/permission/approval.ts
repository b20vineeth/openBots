export * as ProjectApproval from "./approval.js"

import { eq } from "drizzle-orm"
import { Context, Effect, Layer, Option, Schema } from "effect"
import type { Project } from "@openbots/schema/project"
import { Permission } from "@openbots/schema/permission"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Database } from "../database/database.js"
import { ProjectApprovalTable } from "./approval.sql.js"

export const Settings = Permission.ApprovalSettings
export type Settings = Permission.ApprovalSettings

export const Categories = Permission.ApprovalCategories
export type Categories = Permission.ApprovalCategories

/** Every project without a stored policy asks before critical actions. */
export const defaultSettings = (): Settings => ({ mode: "ask", categories: {} })

export interface Interface {
  readonly get: (projectID: Project.ID) => Effect.Effect<Settings>
  readonly set: (input: { readonly projectID: Project.ID; readonly settings: Settings }) => Effect.Effect<void>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/ProjectApproval") {}

// The stored JSON is a trust boundary: an older build, a hand-edited database, or a partial write can
// contain values this build does not understand, and any of them must fall back to asking.
const decode = Schema.decodeUnknownOption(Permission.ApprovalSettings)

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
      if (!row) return defaultSettings()
      return Option.match(decode({ mode: row.mode, categories: row.categories ?? {} }), {
        onNone: defaultSettings,
        onSome: (settings) => settings,
      })
    })

    const set = Effect.fn("ProjectApproval.set")(function* (input: {
      readonly projectID: Project.ID
      readonly settings: Settings
    }) {
      yield* db
        .insert(ProjectApprovalTable)
        .values({ project_id: input.projectID, mode: input.settings.mode, categories: input.settings.categories })
        .onConflictDoUpdate({
          target: ProjectApprovalTable.project_id,
          set: { mode: input.settings.mode, categories: input.settings.categories },
        })
        .run()
        .pipe(Effect.orDie)
    })

    return Service.of({ get, set })
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [Database.node] })
