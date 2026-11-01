import { Project } from "@openbots/schema/project"
import { ProjectV2 } from "@openbots/schema/project-v2"
import { Permission } from "@openbots/schema/permission"
import { PermissionAudit } from "@openbots/schema/permission-audit"
import { Schema, SchemaGetter, Struct } from "effect"
import { HttpApiEndpoint, HttpApiGroup, OpenApi } from "effect/http-api"
import { ConflictError, ProjectNotFoundError, ProjectV2NotFoundError, ProjectV2ValidationError } from "../errors.js"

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
    HttpApiEndpoint.get("project.approval.get", `${root}/:projectID/approval`, {
      params: { projectID: Project.ID },
      success: Permission.ApprovalPolicy,
      error: ProjectNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "project.approval.get",
        summary: "Read project approval settings",
        description:
          "Read how AI agents ask for critical actions in this project, with the revision of the stored policy.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.put("project.approval.update", `${root}/:projectID/approval`, {
      params: { projectID: Project.ID },
      payload: Permission.ApprovalUpdate,
      success: Permission.ApprovalPolicy,
      error: [ProjectNotFoundError, ConflictError],
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "project.approval.update",
        summary: "Update project approval settings",
        description:
          "Choose whether AI agents ask, are allowed, or are denied critical actions in this project. Only the owner may change this policy, and a save that names a stale expectedRevision is refused with a conflict.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("project.audit.list", `${root}/:projectID/permission/audit`, {
      params: { projectID: Project.ID },
      query: Schema.Struct({
        limit: Schema.Number.pipe(Schema.optional),
        /** The record to page past: its decision time and its ID, both from the last row shown. */
        before: Schema.Number.pipe(Schema.optional),
        beforeID: Schema.String.pipe(Schema.optional),
      }),
      success: Schema.Array(PermissionAudit.Info),
      error: ProjectNotFoundError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "project.audit.list",
        summary: "List project permission activity",
        description:
          "Read this project's recorded permission decisions and their execution outcomes, newest first.",
      }),
    ),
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
