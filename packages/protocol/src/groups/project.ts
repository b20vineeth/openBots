import { Project } from "@openbots/schema/project"
import { ProjectV2 } from "@openbots/schema/project-v2"
import { Schema, SchemaGetter, Struct } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { ProjectNotFoundError, ProjectV2NotFoundError, ProjectV2ValidationError } from "../errors.js"

const root = "/api/project"
const UpdatePayload = Schema.Struct(Struct.omit(Project.UpdateInput.fields, ["projectID"]))
const ProjectV2UpdatePayload = Schema.Struct(Struct.omit(ProjectV2.UpdateInput.fields, ["projectID"]))
const BooleanFromString = Schema.Literals(["true", "false"]).pipe(
  Schema.decodeTo(Schema.Boolean, {
    decode: SchemaGetter.transform((value) => value === "true"),
    encode: SchemaGetter.transform((value): "true" | "false" => (value ? "true" : "false")),
  }),
)

export const ProjectGroup = HttpApiGroup.make("server.project")
  .add(
    HttpApiEndpoint.get("project.list", root, {
      query: Schema.Struct({ archived: BooleanFromString.pipe(Schema.optional) }),
      success: Schema.Array(Project.Info),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "project.list",
        summary: "List projects",
        description: "List known projects. Archived projects are excluded unless archived=true.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("projectV2.create", "/api/project-v2", {
      payload: ProjectV2.CreateInput,
      success: ProjectV2.Info,
      error: ProjectV2ValidationError,
    }),
  )
  .add(
    HttpApiEndpoint.get("projectV2.list", "/api/project-v2", {
      query: Schema.Struct({ archived: BooleanFromString.pipe(Schema.optional) }),
      success: Schema.Array(ProjectV2.Info),
    }),
  )
  .add(
    HttpApiEndpoint.get("projectV2.get", "/api/project-v2/:projectID", {
      params: { projectID: ProjectV2.ID },
      success: ProjectV2.Info,
      error: ProjectV2NotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.patch("projectV2.update", "/api/project-v2/:projectID", {
      params: { projectID: ProjectV2.ID },
      payload: ProjectV2UpdatePayload,
      success: ProjectV2.Info,
      error: [ProjectV2NotFoundError, ProjectV2ValidationError],
    }),
  )
  .add(
    HttpApiEndpoint.post("projectV2.archive", "/api/project-v2/:projectID/archive", {
      params: { projectID: ProjectV2.ID },
      success: ProjectV2.Info,
      error: ProjectV2NotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.post("projectV2.restore", "/api/project-v2/:projectID/restore", {
      params: { projectID: ProjectV2.ID },
      success: ProjectV2.Info,
      error: ProjectV2NotFoundError,
    }),
  )
  .add(
    HttpApiEndpoint.patch("project.update", `${root}/:projectID`, {
      params: { projectID: Project.ID },
      payload: UpdatePayload,
      success: Project.Info,
      error: ProjectNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "project.update",
        summary: "Update project",
        description: "Update the project canonical directory, display metadata, and workspace commands.",
      }),
    ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "project",
      description: "Project routes.",
    }),
  )
