import { Environment } from "@openbots/schema/environment"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { InvalidRequestError } from "../errors.js"

const ListQuery = Schema.Struct({
  search: Schema.optional(Schema.String),
  type: Schema.optional(Environment.VariableType),
  filter: Schema.optional(Environment.VariableFilter),
  projectID: Schema.optional(ProjectV2ID),
  profile: Schema.optional(Environment.Profile),
  page: Schema.optional(Schema.String),
  pageSize: Schema.optional(Schema.String),
})

export const EnvironmentGroup = HttpApiGroup.make("server.environment")
  .add(
    HttpApiEndpoint.get("environment.list", "/api/environment", {
      query: ListQuery,
      success: Schema.Struct({ data: Environment.Page }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.list",
        summary: "List environment variables",
        description: "List variable metadata, optionally filtered by key text, type, scope, or profile.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("environment.create", "/api/environment", {
      payload: Environment.CreateInput,
      success: Schema.Struct({ data: Environment.Entry }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.create",
        summary: "Create environment variable",
        description: "Store an environment variable. Secret types are encrypted before they reach the database.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.patch("environment.update", "/api/environment/:variableID", {
      params: { variableID: Environment.ID },
      payload: Environment.UpdatePayload,
      success: Schema.Struct({ data: Environment.Entry }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.update",
        summary: "Update environment variable",
        description: "Update metadata or replace a value. Omitting value preserves an existing secret.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("environment.remove", "/api/environment/:variableID", {
      params: { variableID: Environment.ID },
      success: HttpApiSchema.NoContent,
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.remove",
        summary: "Delete environment variable",
        description: "Delete a variable and its encrypted value.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("environment.export", "/api/environment/export", {
      payload: Environment.ExportInput,
      success: Schema.Struct({ data: Environment.ExportOutput }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.export",
        summary: "Export environment variables",
        description: "Export variable names and non-secret values. Secret values are redacted.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("environment.import", "/api/environment/import", {
      payload: Environment.ImportInput,
      success: Schema.Struct({ data: Environment.ImportOutput }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.import",
        summary: "Import environment variables",
        description: "Import .env or JSON variables. Values inferred as secrets are sealed through the same vault as manual entries.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("environment.reveal", "/api/environment/:variableID/reveal", {
      params: { variableID: Environment.ID },
      success: Schema.Struct({ data: Environment.RevealOutput }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.reveal",
        summary: "Reveal environment secret",
        description:
          "Explicitly reveal one secret for the authenticated local operator. This is separate from allowing an integration to use a credential.",
      }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "environment" }))
