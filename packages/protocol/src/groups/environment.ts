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
  integration: Schema.optional(Environment.Integration),
  page: Schema.optional(Schema.String),
  pageSize: Schema.optional(Schema.String),
})

const ProjectQuery = Schema.Struct({
  projectID: Schema.optional(ProjectV2ID),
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
    HttpApiEndpoint.get("environment.get", "/api/environment/:variableID", {
      params: { variableID: Environment.ID },
      success: Schema.Struct({ data: Environment.Entry }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.get",
        summary: "Get environment variable",
        description: "Read one variable's metadata by ID. A secret value is never returned.",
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
    HttpApiEndpoint.get("environment.options", "/api/environment/options", {
      query: ProjectQuery,
      success: Schema.Struct({ data: Environment.OptionsOutput }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.options",
        summary: "List environment names",
        description: "List the distinct environment and integration names visible to the requested project.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("environment.defaults", "/api/environment/defaults", {
      query: ProjectQuery,
      success: Schema.Struct({ data: Environment.DefaultsOutput }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.defaults",
        summary: "Read environment defaults",
        description: "Read the project and integration defaults, or the global defaults when no project is named.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.put("environment.setDefaults", "/api/environment/defaults", {
      payload: Environment.DefaultsInput,
      success: Schema.Struct({ data: Environment.DefaultsOutput }),
      error: InvalidRequestError,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "environment.setDefaults",
        summary: "Write environment defaults",
        description:
          "Set or clear the project default and integration-specific defaults. A default never grants access to its secrets.",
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
