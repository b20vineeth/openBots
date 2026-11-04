import { Project } from "@openbots/core/project"
import { ProjectV2 } from "@openbots/core/project-v2"
import { ProjectApproval } from "@openbots/core/permission/approval"
import { PermissionAudit } from "@openbots/core/permission/audit"
import { Effect, Option, Schema } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { ServerAuth } from "../auth"
import {
  ConflictError,
  ProjectNotFoundError,
  ProjectV2NotFoundError,
  ProjectV2ValidationError,
} from "@openbots/protocol/errors"

export const ProjectHandler = HttpApiBuilder.group(Api, "server.project", (handlers) =>
  Effect.gen(function* () {
    const projectsV2 = yield* ProjectV2.Service
    const missingProjectV2 = (error: ProjectV2.NotFoundError) =>
      new ProjectV2NotFoundError({ projectID: error.projectID, message: `Project not found: ${error.projectID}` })
    const invalidProjectV2 = (error: ProjectV2.ValidationError) =>
      new ProjectV2ValidationError({ message: error.message, field: error.field })

    /** The verified caller of this request, read per request; absent only when no password is configured. */
    const caller = Effect.serviceOption(ServerAuth.RequestAuthorization).pipe(
      Effect.map((authorization) => Option.getOrUndefined(authorization)),
    )

    /** A scoped credential may only act on its own project, and refusal matches an unknown project. */
    const requireProject = (projectID: string) =>
      caller.pipe(
        Effect.flatMap((authorization) =>
          ServerAuth.allowsProject(authorization, projectID)
            ? Effect.void
            : Effect.fail(new ProjectV2NotFoundError({ projectID, message: `Project not found: ${projectID}` })),
        ),
      )

    /**
     * Source folders decide which directories a credential can reach, so a paired device may rename its
     * project but not re-point it. Without this the project scope would be advisory: a scoped caller could
     * attach any directory on the machine to its own project and then read it.
     */
    const requireOwnerForFolders = (payload: {
      readonly roots?: readonly string[] | undefined
      readonly defaultRoot?: string | null | undefined
    }) =>
      caller.pipe(
        Effect.flatMap((authorization) =>
          authorization === undefined ||
          authorization.principal.kind === "local-owner" ||
          (payload.roots === undefined && payload.defaultRoot === undefined)
            ? Effect.void
            : Effect.fail(
                new ProjectV2ValidationError({
                  message: "A paired device cannot change source folders",
                  field: "roots",
                }),
              ),
        ),
      )

    /** Projects a scoped credential is allowed to see; the owner sees every project. */
    const visible = (authorization: ServerAuth.AuthorizationContext | undefined, projects: readonly ProjectV2.Info[]) => {
      if (authorization === undefined || authorization.principal.kind === "local-owner") return [...projects]
      const allowed = authorization.principal.allowedProjectIds
      return projects.filter((project) => allowed.has(project.id))
    }

    const approvals = yield* ProjectApproval.Service
    const audit = yield* PermissionAudit.Service

    /**
     * The scope a policy and its audit rows belong to, so an unknown or out-of-scope project stays
     * indistinguishable from a missing one. A project addressed by its ProjectV2 ID keeps that ID as its
     * scope only when it has no source folder: one with folders is enforced under the directory project
     * its conversations resolve to, which is where its stored policy already lives. Any other ID is a
     * directory project addressed directly, as before.
     */
    const requireProjectScope = (projectID: string) =>
      Effect.gen(function* () {
        const authorization = yield* caller
        // Only a ProjectV2 ID can name a ProjectV2 project; a directory project ID is not one.
        const scoped = Schema.is(ProjectV2.ID)(projectID)
          ? yield* projectsV2.get(projectID).pipe(Effect.option)
          : Option.none<ProjectV2.Info>()
        if (Option.isSome(scoped)) {
          if (!ServerAuth.allowsProject(authorization, projectID))
            return yield* new ProjectNotFoundError({ projectID, message: `Project not found: ${projectID}` })
          if (scoped.value.roots.length === 0) return Project.ID.make(projectID)
          const resolved = yield* Project.Service.use((project) =>
            project.resolve(scoped.value.defaultRoot ?? scoped.value.roots[0]!, { persist: false }),
          )
          return resolved.id
        }
        const visible = yield* Project.Service.use((project) => project.list({ archived: true }))
        const allowed =
          visible.some((project) => project.id === projectID) &&
          (authorization === undefined || ServerAuth.allowsProject(authorization, projectID))
        if (!allowed)
          return yield* new ProjectNotFoundError({ projectID, message: `Project not found: ${projectID}` })
        return Project.ID.make(projectID)
      })

    return handlers
      .handle("project.list", (ctx) => Project.Service.use((project) => project.list(ctx.query)))
      .handle("project.approval.get", (ctx) =>
        Effect.gen(function* () {
          const projectID = yield* requireProjectScope(ctx.params.projectID)
          return yield* approvals.get(projectID)
        }),
      )
      .handle("project.approval.update", (ctx) =>
        Effect.gen(function* () {
          const projectID = yield* requireProjectScope(ctx.params.projectID)
          const authorization = yield* caller
          // Approval policy is a security control, so changing it is an owner decision even when a
          // paired device is scoped to this project. Refusal matches an unknown project so it does
          // not confirm that the project exists.
          if (authorization !== undefined && authorization.principal.kind !== "local-owner") {
            yield* Effect.logWarning("project approval policy change refused", {
              projectID: ctx.params.projectID,
              caller: authorization.principal.kind,
            })
            return yield* new ProjectNotFoundError({
              projectID: ctx.params.projectID,
              message: `Project not found: ${ctx.params.projectID}`,
            })
          }
          const policy = yield* approvals
            .set({
              projectID,
              settings: { mode: ctx.payload.mode, categories: ctx.payload.categories },
              ...(ctx.payload.expectedRevision === undefined
                ? {}
                : { expectedRevision: ctx.payload.expectedRevision }),
            })
            .pipe(
              Effect.catchTag("ProjectApproval.ConflictError", (error) =>
                Effect.gen(function* () {
                  yield* Effect.logWarning("project approval policy changed before this save", {
                    projectID: error.projectID,
                    expected: error.expected,
                    actual: error.actual,
                  })
                  return yield* new ConflictError({
                    message: "Project permission settings changed before this save.",
                    resource: error.projectID,
                  })
                }),
              ),
            )
          yield* Effect.logInfo("project approval policy updated", {
            projectID: ctx.params.projectID,
            revision: policy.revision,
            mode: policy.mode,
            caller: authorization?.principal.kind ?? "local",
          })
          return policy
        }),
      )
      .handle("project.audit.list", (ctx) =>
        Effect.gen(function* () {
          const projectID = yield* requireProjectScope(ctx.params.projectID)
          return yield* audit.list({
            projectID,
            limit: ctx.query.limit,
            // Paging resumes after the last row shown. A missing ID can only come from a malformed
            // cursor, and an empty ID sorts before every real record, so it pages past that
            // timestamp instead of repeating it.
            ...(ctx.query.before === undefined
              ? {}
              : { cursor: { time: ctx.query.before, id: PermissionAudit.ID.make(ctx.query.beforeID ?? "") } }),
          })
        }),
      )
      .handle("project.update", (ctx) =>
        Project.Service.use((project) =>
          project.update({ ...ctx.payload, projectID: ctx.params.projectID }).pipe(
            Effect.mapError(
              () =>
                new ProjectNotFoundError({
                  projectID: ctx.params.projectID,
                  message: `Project not found: ${ctx.params.projectID}`,
                }),
            ),
          ),
        ),
      )
      .handle("projectV2.create", (ctx) => projectsV2.create(ctx.payload).pipe(Effect.mapError(invalidProjectV2)))
      .handle("projectV2.list", (ctx) =>
        projectsV2.list(ctx.query).pipe(
          Effect.flatMap((projects) => caller.pipe(Effect.map((authorization) => visible(authorization, projects)))),
        ),
      )
      .handle("projectV2.get", (ctx) =>
        requireProject(ctx.params.projectID).pipe(
          Effect.andThen(projectsV2.get(ctx.params.projectID)),
          Effect.mapError((error) =>
            error instanceof ProjectV2NotFoundError ? error : missingProjectV2(error as ProjectV2.NotFoundError),
          ),
        ),
      )
      .handle("projectV2.update", (ctx) =>
        requireProject(ctx.params.projectID).pipe(
          Effect.andThen(requireOwnerForFolders(ctx.payload)),
          Effect.andThen(projectsV2.update({ ...ctx.payload, projectID: ctx.params.projectID })),
          Effect.catchTag("ProjectV2.NotFoundError", missingProjectV2),
          Effect.catchTag("ProjectV2.ValidationError", invalidProjectV2),
        ),
      )
      .handle("projectV2.archive", (ctx) =>
        requireProject(ctx.params.projectID).pipe(
          Effect.andThen(projectsV2.archive(ctx.params.projectID)),
          Effect.mapError((error) =>
            error instanceof ProjectV2NotFoundError ? error : missingProjectV2(error as ProjectV2.NotFoundError),
          ),
        ),
      )
      .handle("projectV2.restore", (ctx) =>
        requireProject(ctx.params.projectID).pipe(
          Effect.andThen(projectsV2.restore(ctx.params.projectID)),
          Effect.mapError((error) =>
            error instanceof ProjectV2NotFoundError ? error : missingProjectV2(error as ProjectV2.NotFoundError),
          ),
        ),
      )
  }),
)
