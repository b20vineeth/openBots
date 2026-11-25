import { ExtensionApproval } from "@openbots/schema/extension-approval"
import { Location } from "@openbots/schema/location"
import { Plugin } from "@openbots/schema/plugin"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ConflictError, ForbiddenError, InvalidRequestError, ServiceUnavailableError } from "../errors.js"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

export const PluginGroup = HttpApiGroup.make("server.plugin")
  .add(
    HttpApiEndpoint.get("plugin.list", "/api/plugin", {
      query: LocationQuery,
      success: Location.response(Schema.Array(Plugin.Info)),
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "plugin.list",
          summary: "List plugins",
          description: "Retrieve enabled server plugins and their current status.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("plugin.check", "/api/plugin/check", {
      query: LocationQuery,
      payload: Schema.Struct({ target: Schema.String.pipe(Schema.optional) }),
      success: Location.response(Schema.Array(Plugin.Info)),
      error: InvalidRequestError,
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "plugin.check",
          summary: "Check plugin updates",
          description: "Check one or all package plugins for available updates.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("plugin.update", "/api/plugin/update", {
      query: LocationQuery,
      payload: Plugin.UpdateInput,
      success: HttpApiSchema.NoContent,
      error: [InvalidRequestError, ConflictError, ForbiddenError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "plugin.update",
          summary: "Update plugins",
          description:
            "Update package plugins concurrently and notify active locations to reload them. Responds once every update has finished; fails when any update fails.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("plugin.preview", "/api/plugin/preview", {
      query: LocationQuery,
      payload: Plugin.PreviewInput,
      success: Location.response(Plugin.Preview),
      error: [InvalidRequestError, ConflictError, ForbiddenError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "plugin.preview",
          summary: "Validate a plugin source",
          description: "Inspect a package or local plugin folder without installing it or running its scripts.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("plugin.approval", "/api/plugin/approval", {
      query: LocationQuery,
      payload: Plugin.ApprovalInput,
      success: Location.response(ExtensionApproval.View),
      error: [InvalidRequestError, ConflictError, ForbiddenError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "plugin.approval",
          summary: "Request approval for a plugin operation",
          description:
            "Ask the backend to record what the operation would do. The approval is answered through `/api/extension/approval/:id/decide`, and installation spends it once.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("plugin.install", "/api/plugin/install", {
      query: LocationQuery,
      payload: Plugin.InstallInput,
      success: HttpApiSchema.NoContent,
      error: [InvalidRequestError, ConflictError, ForbiddenError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "plugin.install",
          summary: "Install a plugin",
          description:
            "Install an npm or Git package, or configure an absolute local plugin folder. Package scripts never run during installation.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("plugin.remove", "/api/plugin/remove", {
      query: LocationQuery,
      payload: Plugin.TargetInput,
      success: HttpApiSchema.NoContent,
      error: [InvalidRequestError, ConflictError, ForbiddenError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "plugin.remove",
          summary: "Uninstall a plugin",
          description: "Remove a plugin from the global configuration. Built-in plugins are protected.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("plugin.enabled", "/api/plugin/enabled", {
      query: LocationQuery,
      payload: Plugin.EnabledInput,
      success: HttpApiSchema.NoContent,
      error: [InvalidRequestError, ConflictError, ForbiddenError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "plugin.enabled",
          summary: "Enable or disable a plugin",
          description: "Enable or disable a plugin without removing its package or folder.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("plugin.configure", "/api/plugin/configure", {
      query: LocationQuery,
      payload: Plugin.ConfigureInput,
      success: HttpApiSchema.NoContent,
      error: [InvalidRequestError, ConflictError, ForbiddenError, ServiceUnavailableError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "plugin.configure",
          summary: "Configure a plugin",
          description: "Save plugin options in the global configuration. Secret-looking keys are rejected in favour of OB-ENV.",
        }),
      ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "plugin",
      description: "Experimental plugin routes.",
    }),
  )
