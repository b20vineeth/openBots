export * as ProjectV2 from "./project-v2.js"

import { Context, Effect, Layer, Schema } from "effect"
import { and, asc, desc, eq, inArray, isNotNull, isNull, sql } from "drizzle-orm"
import path from "path"
import { AbsolutePath } from "./schema.js"
import { Bus } from "./bus.js"
import { Database } from "./database/database.js"
import { FSUtil } from "@openbots/util/fs-util"
import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { ProjectV2Schema } from "./project-v2/schema.js"
import { ProjectV2Table } from "./project-v2/sql.js"
import { SessionTable } from "./session/sql.js"
import { containsDirectory, sameDirectory } from "@openbots/util/path"

export const ID = ProjectV2Schema.ID
export type ID = ProjectV2Schema.ID

export const Name = ProjectV2Schema.Name
export type Name = ProjectV2Schema.Name

export const Info = ProjectV2Schema.Info
export interface Info extends Schema.Schema.Type<typeof Info> {}

export const CreateInput = ProjectV2Schema.CreateInput
export type CreateInput = ProjectV2Schema.CreateInput

export const UpdateInput = ProjectV2Schema.UpdateInput
export type UpdateInput = ProjectV2Schema.UpdateInput

export const ListInput = ProjectV2Schema.ListInput
export type ListInput = ProjectV2Schema.ListInput

export const Preferences = ProjectV2Schema.Preferences
export type Preferences = ProjectV2Schema.Preferences

export const Event = ProjectV2Schema.Event

export class NotFoundError extends Schema.TaggedError<NotFoundError>()(
  "ProjectV2.NotFoundError",
  { projectID: ID },
) {}

export class ValidationError extends Schema.TaggedError<ValidationError>()(
  "ProjectV2.ValidationError",
  { message: Schema.String, field: Schema.optional(Schema.String) },
) {}

export type Error = NotFoundError | ValidationError

/** `target` is `root` or inside it; equivalent path spellings name the same directory. */
const inside = (root: AbsolutePath, target: AbsolutePath) => {
  const relative = path.relative(root, target)
  return relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative))
}

/**
 * The directory a conversation in this project may use.
 *
 * An explicit request is only honored inside the project's authorized folders. Without one the primary
 * folder answers, and a single-folder project is unambiguous by construction. A project with several
 * folders and no primary has no safe default, so the caller must choose instead of the server picking
 * an arbitrary folder.
 */
export const locationFor = (
  project: Pick<Info, "roots" | "defaultRoot">,
  requested?: AbsolutePath,
): Effect.Effect<AbsolutePath, ValidationError> =>
  Effect.gen(function* () {
    const roots = project.roots
    if (roots.length === 0)
      return yield* new ValidationError({
        message: "This project has no source folder. Add a folder before starting a conversation.",
        field: requested === undefined ? "projectV2ID" : "location",
      })
    if (requested !== undefined) {
      if (!roots.some((root) => inside(root, requested)))
        return yield* new ValidationError({
          message: `Location '${requested}' is outside this project's source folders`,
          field: "location",
        })
      return requested
    }
    const primary = project.defaultRoot
    if (primary !== null && roots.some((root) => sameDirectory(root, primary))) return primary
    const only = roots.length === 1 ? roots[0] : undefined
    if (only !== undefined) return only
    return yield* new ValidationError({
      message: `This project has ${roots.length} source folders and no primary folder. Choose the folder this conversation should use.`,
      field: "location",
    })
  })

export interface Interface {
  readonly create: (input: CreateInput) => Effect.Effect<Info, ValidationError>
  readonly get: (projectID: ID) => Effect.Effect<Info, NotFoundError>
  readonly list: (input?: ListInput) => Effect.Effect<ReadonlyArray<Info>>
  readonly update: (input: UpdateInput) => Effect.Effect<Info, NotFoundError | ValidationError>
  readonly archive: (projectID: ID) => Effect.Effect<Info, NotFoundError>
  readonly restore: (projectID: ID) => Effect.Effect<Info, NotFoundError>
  readonly activate: (projectID: ID) => Effect.Effect<void>
  readonly resolveRoot: (input: string) => Effect.Effect<AbsolutePath, ValidationError>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/ProjectV2") {}

export function fromRow(row: typeof ProjectV2Table.$inferSelect): Info {
  return {
    id: row.id,
    name: row.name,
    description: row.description ?? undefined,
    instructions: row.instructions ?? undefined,
    icon: row.icon ?? undefined,
    color: row.color ?? undefined,
    roots: row.roots,
    defaultRoot: row.default_root ?? null,
    preferences: row.preferences ?? undefined,
    isPinned: row.is_pinned,
    time: {
      created: row.time_created,
      updated: row.time_updated,
      active: row.time_active,
      archived: row.time_archived ?? undefined,
    },
  }
}

export const layer = Layer.effect(
  Service,
  Effect.gen(function* () {
    const fs = yield* FSUtil.Service
    const bus = yield* Bus.Service
    const db = (yield* Database.Service).db

    const resolveRoot = (rawPath: string): Effect.Effect<AbsolutePath, ValidationError> =>
      Effect.gen(function* () {
        if (!rawPath || typeof rawPath !== "string") {
          return yield* new ValidationError({ message: "Workspace root must be a non-empty string path", field: "roots" })
        }
        const trimmed = rawPath.trim()
        const isPosixAbsolute = path.posix.isAbsolute(trimmed)
        const isWinAbsolute = path.win32.isAbsolute(trimmed)
        if (!isPosixAbsolute && !isWinAbsolute) {
          return yield* new ValidationError({
            message: `Workspace root must be an absolute path: ${trimmed}`,
            field: "roots",
          })
        }

        // Canonicalizing a folder on an unreachable network share can block for minutes on Windows,
        // which would leave the client waiting on a write the server has already accepted. The
        // lexical absolute path is just as valid an association (the folder may come back), so
        // canonicalization is bounded and never fails the write.
        const resolved = yield* fs.resolve(trimmed).pipe(
          Effect.timeout("5 seconds"),
          Effect.orElseSucceed(() => path.resolve(trimmed)),
        )

        return AbsolutePath.make(resolved)
      })

    const validateRootsAndDefault = (
      rootsInput: readonly string[] | undefined,
      defaultRootInput: string | null | undefined,
    ): Effect.Effect<{ canonicalRoots: AbsolutePath[]; canonicalDefault: AbsolutePath | null }, ValidationError> =>
      Effect.gen(function* () {
        const canonicalRoots: AbsolutePath[] = []
        if (rootsInput) {
          for (const root of rootsInput) {
            const canonical = yield* resolveRoot(root)
            // Naming one folder twice is a client mistake worth reporting: a project's
            // folder list is an association set, and silently dropping an entry hides it.
            if (canonicalRoots.some((existing) => sameDirectory(existing, canonical)))
              return yield* new ValidationError({
                message: `Duplicate source folder: ${canonical}`,
                field: "roots",
              })
            canonicalRoots.push(canonical)
          }
        }

        let canonicalDefault: AbsolutePath | null = null
        if (defaultRootInput !== undefined && defaultRootInput !== null) {
          const canonical = yield* resolveRoot(defaultRootInput)
          const match = canonicalRoots.find((r) => sameDirectory(r, canonical))
          if (!match) {
            return yield* new ValidationError({
              message: `Default root '${defaultRootInput}' must be one of the configured project roots`,
              field: "defaultRoot",
            })
          }
          canonicalDefault = match
        }

        return { canonicalRoots, canonicalDefault }
      })

    const create = (input: CreateInput): Effect.Effect<Info, ValidationError> =>
      Effect.gen(function* () {
        const name = input.name.trim()
        if (!name) {
          return yield* new ValidationError({ message: "Project name cannot be empty", field: "name" })
        }

        const { canonicalRoots, canonicalDefault } = yield* validateRootsAndDefault(input.roots, input.defaultRoot)

        // Opening a folder a removed project still covers brings that project back, so its saved
        // conversations return instead of a duplicate project appearing for the same workspace.
        const archived = yield* db
          .select()
          .from(ProjectV2Table)
          .where(isNotNull(ProjectV2Table.time_archived))
          .all()
          .pipe(Effect.orDie)
        const reopen = archived.find((row) =>
          fromRow(row).roots.some((root) => canonicalRoots.some((next) => sameDirectory(root, next))),
        )
        if (reopen) return yield* restore(reopen.id).pipe(Effect.orDie)

        // A single-folder project has exactly one directory its conversations can run in, so that folder
        // is stored as the primary root. Several folders keep only a primary the caller chose.
        const primaryRoot = canonicalDefault ?? (canonicalRoots.length === 1 ? (canonicalRoots[0] ?? null) : null)

        const id = input.id ?? ID.create()
        const now = Date.now()

        const row = yield* db
          .insert(ProjectV2Table)
          .values({
            id,
            name,
            description: input.description ?? null,
            instructions: input.instructions ?? null,
            icon: input.icon ?? null,
            color: input.color ?? null,
            roots: canonicalRoots,
            default_root: primaryRoot,
            preferences: input.preferences ?? null,
            is_pinned: input.isPinned ?? false,
            time_created: now,
            time_updated: now,
            time_active: now,
            time_archived: null,
          })
          .returning()
          .get()
          .pipe(Effect.orDie)

        const info = fromRow(row)
        yield* bus.publish(Event.Created, info)
        return info
      })

    const get = (projectID: ID): Effect.Effect<Info, NotFoundError> =>
      Effect.gen(function* () {
        const row = yield* db
          .select()
          .from(ProjectV2Table)
          .where(eq(ProjectV2Table.id, projectID))
          .get()
          .pipe(Effect.orDie)

        if (!row) return yield* new NotFoundError({ projectID })
        return fromRow(row)
      })

    const list = (input?: ListInput): Effect.Effect<ReadonlyArray<Info>> =>
      Effect.gen(function* () {
        const rows = yield* db
          .select()
          .from(ProjectV2Table)
          .where(input?.archived ? undefined : isNull(ProjectV2Table.time_archived))
          .orderBy(desc(ProjectV2Table.is_pinned), desc(ProjectV2Table.time_active), asc(ProjectV2Table.id))
          .all()
          .pipe(Effect.orDie)

        return rows.map(fromRow)
      })

    const update = (input: UpdateInput): Effect.Effect<Info, NotFoundError | ValidationError> =>
      Effect.gen(function* () {
        const existing = yield* get(input.projectID)

        const nextName = input.name !== undefined ? input.name.trim() : existing.name
        if (!nextName) {
          return yield* new ValidationError({ message: "Project name cannot be empty", field: "name" })
        }

        let nextRoots = [...existing.roots]
        // A stored primary its own roots no longer contain is legacy state. Treat it as absent so a later
        // edit can repair it instead of failing every write against an unreachable reference.
        const storedPrimary = existing.defaultRoot
        let nextDefault =
          storedPrimary !== null && existing.roots.some((root) => sameDirectory(root, storedPrimary))
            ? storedPrimary
            : null

        if (input.roots !== undefined) {
          const resolved = yield* validateRootsAndDefault(
            input.roots,
            input.defaultRoot !== undefined ? input.defaultRoot : nextDefault,
          )
          nextRoots = resolved.canonicalRoots
          nextDefault = resolved.canonicalDefault
        } else if (input.defaultRoot !== undefined) {
          if (input.defaultRoot === null) {
            nextDefault = null
          } else {
            const canonical = yield* resolveRoot(input.defaultRoot)
            const match = nextRoots.find((r) => sameDirectory(r, canonical))
            if (!match) {
              return yield* new ValidationError({
                message: `Default root '${input.defaultRoot}' must be one of the configured project roots`,
                field: "defaultRoot",
              })
            }
            nextDefault = match
          }
        }

        // A removed root would leave its conversations in the project while their working directory is
        // outside every configured root, so the removal is a decision the caller has to make explicitly:
        // refuse it (the default), keep the conversations and move them to the project's primary folder,
        // or move them to a folder the caller names. Only the conversation's working directory changes;
        // its messages, attachments, checkpoints and the folder on disk are untouched.
        const removed = existing.roots.filter((root) => !nextRoots.some((next) => sameDirectory(next, root)))
        if (removed.length > 0) {
          const sessions = yield* db
            .select({ id: SessionTable.id, directory: SessionTable.directory })
            .from(SessionTable)
            .where(eq(SessionTable.project_v2_id, input.projectID))
            .all()
            .pipe(Effect.orDie)
          const affected = sessions.filter((row) =>
            removed.some((root) => containsDirectory(root, row.directory)),
          )
          if (affected.length > 0) {
            const policy = input.removeRoots ?? "block"
            if (policy === "block")
              return yield* new ValidationError({
                message: `Cannot remove source folder '${removed[0]}': ${affected.length} conversation(s) still use it`,
                field: "roots",
              })
            // A reassignment must name a folder that stays configured; a detach falls back to the
            // project's primary folder, which is the only one an existing conversation may move to
            // without the caller choosing.
            const reassignTo = input.reassignTo
            const reassigned =
              policy === "reassign" && reassignTo !== undefined
                ? nextRoots.find((root) => sameDirectory(root, reassignTo))
                : undefined
            const target = policy === "reassign" ? reassigned : (nextDefault ?? nextRoots[0])
            if (!target)
              return yield* new ValidationError({
                message:
                  policy === "reassign"
                    ? "Choose a remaining source folder to move these conversations to"
                    : "Add another source folder before removing the one these conversations use",
                field: policy === "reassign" ? "reassignTo" : "roots",
              })
            yield* db
              .update(SessionTable)
              .set({ directory: target })
              .where(
                and(
                  eq(SessionTable.project_v2_id, input.projectID),
                  inArray(
                    SessionTable.id,
                    affected.map((row) => row.id),
                  ),
                ),
              )
              .run()
              .pipe(Effect.orDie)
          }
        }

        // One folder always identifies its own primary, so an edit that leaves a single folder stores it
        // rather than leaving implicit conversation creation ambiguous.
        const primaryRoot = nextDefault ?? (nextRoots.length === 1 ? (nextRoots[0] ?? null) : null)

        const now = Date.now()
        const row = yield* db
          .update(ProjectV2Table)
          .set({
            name: nextName,
            description: input.description !== undefined ? input.description : (existing.description ?? null),
            instructions: input.instructions !== undefined ? input.instructions : (existing.instructions ?? null),
            icon: input.icon !== undefined ? input.icon : (existing.icon ?? null),
            color: input.color !== undefined ? input.color : (existing.color ?? null),
            roots: nextRoots,
            default_root: primaryRoot,
            preferences: input.preferences !== undefined ? input.preferences : (existing.preferences ?? null),
            is_pinned: input.isPinned !== undefined ? input.isPinned : existing.isPinned,
            time_updated: now,
            time_active: now,
          })
          .where(eq(ProjectV2Table.id, input.projectID))
          .returning()
          .get()
          .pipe(Effect.orDie)

        if (!row) return yield* new NotFoundError({ projectID: input.projectID })
        const info = fromRow(row)
        yield* bus.publish(Event.Updated, info)
        return info
      })

    const archive = (projectID: ID): Effect.Effect<Info, NotFoundError> =>
      Effect.gen(function* () {
        const existing = yield* get(projectID)
        if (existing.time.archived !== undefined) return existing

        const now = Date.now()
        const row = yield* db
          .update(ProjectV2Table)
          .set({
            time_archived: now,
            time_updated: now,
          })
          .where(eq(ProjectV2Table.id, projectID))
          .returning()
          .get()
          .pipe(Effect.orDie)

        if (!row) return yield* new NotFoundError({ projectID })
        const info = fromRow(row)
        yield* bus.publish(Event.Archived, info)
        return info
      })

    const restore = (projectID: ID): Effect.Effect<Info, NotFoundError> =>
      Effect.gen(function* () {
        const existing = yield* get(projectID)
        if (existing.time.archived === undefined) return existing

        const now = Date.now()
        const row = yield* db
          .update(ProjectV2Table)
          .set({
            time_archived: null,
            time_updated: now,
          })
          .where(eq(ProjectV2Table.id, projectID))
          .returning()
          .get()
          .pipe(Effect.orDie)

        if (!row) return yield* new NotFoundError({ projectID })
        const info = fromRow(row)
        yield* bus.publish(Event.Restored, info)
        return info
      })

    const activate = (projectID: ID): Effect.Effect<void> =>
      Effect.gen(function* () {
        const now = Date.now()
        yield* db
          .update(ProjectV2Table)
          .set({
            time_active: now,
            time_updated: sql`${ProjectV2Table.time_updated}`,
          })
          .where(eq(ProjectV2Table.id, projectID))
          .run()
          .pipe(Effect.orDie)
      })

    return Service.of({
      create,
      get,
      list,
      update,
      archive,
      restore,
      activate,
      resolveRoot,
    })
  }),
)

/**
 * Whether a project is only archived, for callers that run on the execution hot path and already hold a
 * database handle: no service graph is added just to read the registration flag.
 */
export const archivedState = (db: Database.Interface["db"], projectID: ID): Effect.Effect<boolean> =>
  db
    .select({ archived: ProjectV2Table.time_archived })
    .from(ProjectV2Table)
    .where(eq(ProjectV2Table.id, projectID))
    .get()
    .pipe(
      Effect.orDie,
      Effect.map((row) => row !== undefined && row.archived !== null),
    )

export const node = makeGlobalNode({
  service: Service,
  layer,
  deps: [Bus.node, Database.node, FSUtil.node],
})
