import { ExtensionApproval } from "@openbots/schema/extension-approval"
import { Skill } from "@openbots/schema/skill"
import { ReferenceType } from "@openbots/schema/skill-managed"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { ConflictError, FileNotFoundError, ForbiddenError, InvalidRequestError } from "../errors.js"
import { Location } from "@openbots/schema/location"
import { LocationQuery, locationQueryOpenApi } from "./location.js"

const ReadInput = Schema.Struct({ path: Schema.String }).annotate({ identifier: "Skill.ReadInput" })
const Content = Schema.Struct({
  content: Schema.String,
  revision: Schema.String,
}).annotate({ identifier: "Skill.Content" })

const CreateInput = Schema.Struct({
  scope: Schema.Literals(["global", "project"]),
  name: Schema.String,
  description: Schema.String,
  instructions: Schema.String,
}).annotate({ identifier: "Skill.CreateInput" })

const UpdateInput = Schema.Struct({
  path: Schema.String,
  name: Schema.optional(Schema.String),
  description: Schema.String,
  instructions: Schema.String,
  revision: Schema.String,
}).annotate({ identifier: "Skill.UpdateInput" })

const DeleteInput = Schema.Struct({ path: Schema.String }).annotate({ identifier: "Skill.DeleteInput" })

const ExportInput = Schema.Struct({
  path: Schema.String,
  destination: Schema.String,
}).annotate({ identifier: "Skill.ExportInput" })

const ExportResult = Schema.Struct({
  name: Schema.String,
  location: Schema.String,
  files: Schema.Number,
}).annotate({ identifier: "Skill.ExportResult" })

const ImportSource = Schema.Union([
  Schema.Struct({ type: Schema.Literal("file"), path: Schema.String }),
  Schema.Struct({ type: Schema.Literal("folder"), path: Schema.String }),
  Schema.Struct({ type: Schema.Literal("zip"), path: Schema.String }),
  Schema.Struct({
    type: Schema.Literal("git"),
    url: Schema.String,
    subdirectory: Schema.optional(Schema.String),
    reference: Schema.optional(Schema.Struct({ type: ReferenceType, value: Schema.String })),
  }),
]).annotate({ identifier: "Skill.ImportSource" })

const ImportInstalled = Schema.Struct({
  description: Schema.optional(Schema.String),
  content: Schema.String,
  files: Schema.Array(Schema.String),
}).annotate({ identifier: "Skill.ImportInstalled" })

const ImportConflict = Schema.Struct({
  kind: Schema.Literals(["builtin", "global", "project", "external"]),
  location: Schema.String,
  replaceable: Schema.Boolean,
  installed: Schema.optional(ImportInstalled),
}).annotate({ identifier: "Skill.ImportConflict" })

const ImportSkill = Schema.Struct({
  name: Schema.String,
  description: Schema.optional(Schema.String),
  directory: Schema.String,
  files: Schema.Array(Schema.String),
  content: Schema.String,
  errors: Schema.Array(Schema.String),
  warnings: Schema.Array(Schema.String),
  references: Schema.Array(Schema.String),
  conflict: Schema.optional(ImportConflict),
}).annotate({ identifier: "Skill.ImportSkill" })

const ImportPreview = Schema.Struct({
  source: Schema.Struct({
    type: Schema.Literals(["file", "folder", "zip", "git"]),
    location: Schema.String,
    commit: Schema.optional(Schema.String),
  }),
  skills: Schema.Array(ImportSkill),
  warnings: Schema.Array(Schema.String),
}).annotate({ identifier: "Skill.ImportPreview" })

const ImportPreviewInput = Schema.Struct({
  source: ImportSource,
  scope: Schema.Literals(["global", "project"]),
}).annotate({ identifier: "Skill.ImportPreviewInput" })

const ImportInstallInput = Schema.Struct({
  source: ImportSource,
  scope: Schema.Literals(["global", "project"]),
  names: Schema.Array(Schema.String),
  replace: Schema.Array(Schema.String),
  /** The server-issued approval for this exact source, revision, scope and selection. */
  approval: Schema.String,
}).annotate({ identifier: "Skill.ImportInstallInput" })

const ImportApprovalInput = Schema.Struct({
  source: ImportSource,
  scope: Schema.Literals(["global", "project"]),
  names: Schema.Array(Schema.String),
}).annotate({ identifier: "Skill.ImportApprovalInput" })

const ImportInstalledSkill = Schema.Struct({ name: Schema.String, location: Schema.String }).annotate({
  identifier: "Skill.ImportInstalledSkill",
})

export const SkillGroup = HttpApiGroup.make("server.skill")
  .add(
    HttpApiEndpoint.get("skill.list", "/api/skill", {
      query: LocationQuery,
      success: Location.response(Schema.Array(Skill.Info)),
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.list",
          summary: "List skills",
          description: "Retrieve currently registered skills.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.read", "/api/skill/read", {
      query: LocationQuery,
      payload: ReadInput,
      success: Content,
      error: [InvalidRequestError, ConflictError, ForbiddenError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.read",
          summary: "Read skill",
          description: "Read a SKILL.md and its revision before editing.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.create", "/api/skill/create", {
      query: LocationQuery,
      payload: CreateInput,
      success: HttpApiSchema.NoContent,
      error: [InvalidRequestError, ConflictError, ForbiddenError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.create",
          summary: "Create skill",
          description: "Create a global or project skill in the OpenBots skill directory.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.update", "/api/skill/update", {
      query: LocationQuery,
      payload: UpdateInput,
      success: HttpApiSchema.NoContent,
      error: [InvalidRequestError, ConflictError, ForbiddenError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.update",
          summary: "Update skill",
          description: "Rewrite an editable SKILL.md when its revision still matches, moving its folder when the name changes.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.delete", "/api/skill/delete", {
      query: LocationQuery,
      payload: DeleteInput,
      success: HttpApiSchema.NoContent,
      error: [InvalidRequestError, ConflictError, ForbiddenError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.delete",
          summary: "Delete skill",
          description: "Delete an editable user-managed skill directory.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.export", "/api/skill/export", {
      query: LocationQuery,
      payload: ExportInput,
      success: ExportResult,
      error: [InvalidRequestError, ConflictError, ForbiddenError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.export",
          summary: "Export a skill",
          description:
            "Copy a discovered skill folder into a user-chosen destination so it can be imported again.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.importPreview", "/api/skill/import/preview", {
      query: LocationQuery,
      payload: ImportPreviewInput,
      success: ImportPreview,
      error: [InvalidRequestError, ConflictError, ForbiddenError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.importPreview",
          summary: "Preview a skill import",
          description: "Validate a local file, folder, ZIP archive, or Git source without installing it.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.importApproval", "/api/skill/import/approval", {
      query: LocationQuery,
      payload: ImportApprovalInput,
      success: Location.response(ExtensionApproval.View),
      error: [InvalidRequestError, ConflictError, ForbiddenError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.importApproval",
          summary: "Request approval for a skill import",
          description:
            "Inspect the source in the backend and record the source, revision, scope and selected skills an import would install.",
        }),
      ),
  )
  .add(
    HttpApiEndpoint.post("skill.importInstall", "/api/skill/import/install", {
      query: LocationQuery,
      payload: ImportInstallInput,
      success: Schema.Array(ImportInstalledSkill),
      error: [InvalidRequestError, ConflictError, ForbiddenError, FileNotFoundError],
    })
      .annotateMerge(locationQueryOpenApi)
      .annotateMerge(
        OpenApi.annotations({
          identifier: "skill.importInstall",
          summary: "Install a skill import",
          description: "Install selected skills into the global or project skill directory.",
        }),
      ),
  )
  .annotateMerge(
    OpenApi.annotations({
      title: "skill",
      description: "Experimental skill routes.",
    }),
  )
