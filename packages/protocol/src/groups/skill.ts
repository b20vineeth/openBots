import { Skill } from "@openbots/schema/skill"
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
  description: Schema.String,
  instructions: Schema.String,
  revision: Schema.String,
}).annotate({ identifier: "Skill.UpdateInput" })

const DeleteInput = Schema.Struct({ path: Schema.String }).annotate({ identifier: "Skill.DeleteInput" })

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
          description: "Rewrite an editable SKILL.md when its revision still matches.",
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
  .annotateMerge(
    OpenApi.annotations({
      title: "skill",
      description: "Experimental skill routes.",
    }),
  )
