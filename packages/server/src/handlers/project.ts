import { Project } from "@openbots/core/project"
import { ProjectV2 } from "@openbots/core/project-v2"
import { Effect } from "effect"
import { HttpApiBuilder } from "effect/http-api"
import { Api } from "../api"
import { ProjectNotFoundError, ProjectV2NotFoundError, ProjectV2ValidationError } from "@openbots/protocol/errors"

export const ProjectHandler = HttpApiBuilder.group(Api, "server.project", (handlers) =>
  Effect.gen(function* () {
    const projectsV2 = yield* ProjectV2.Service
    const missingProjectV2 = (error: ProjectV2.NotFoundError) =>
      new ProjectV2NotFoundError({ projectID: error.projectID, message: `Project not found: ${error.projectID}` })
    const invalidProjectV2 = (error: ProjectV2.ValidationError) =>
      new ProjectV2ValidationError({ message: error.message, field: error.field })

    return handlers
    .handle("project.list", (ctx) => Project.Service.use((project) => project.list(ctx.query)))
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
    .handle("projectV2.list", (ctx) => projectsV2.list(ctx.query))
    .handle("projectV2.get", (ctx) => projectsV2.get(ctx.params.projectID).pipe(Effect.mapError(missingProjectV2)))
    .handle("projectV2.update", (ctx) =>
      projectsV2
        .update({ ...ctx.payload, projectID: ctx.params.projectID })
        .pipe(
          Effect.catchTag("ProjectV2.NotFoundError", missingProjectV2),
          Effect.catchTag("ProjectV2.ValidationError", invalidProjectV2),
        ),
    )
    .handle("projectV2.archive", (ctx) =>
      projectsV2.archive(ctx.params.projectID).pipe(Effect.mapError(missingProjectV2)),
    )
    .handle("projectV2.restore", (ctx) =>
      projectsV2.restore(ctx.params.projectID).pipe(Effect.mapError(missingProjectV2)),
    )
  }),
)
