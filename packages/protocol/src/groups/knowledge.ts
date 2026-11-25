import { Knowledge } from "@openbots/schema/knowledge"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import { Schema } from "effect"
import { HttpApiEndpoint, HttpApiGroup, HttpApiSchema, OpenApi } from "effect/http-api"
import { InvalidRequestError } from "../errors.js"

const ListQuery = Schema.Struct({
  projectID: Schema.optional(ProjectV2ID),
  search: Schema.optional(Schema.String),
})

const ProjectQuery = Schema.Struct({
  projectID: Schema.optional(ProjectV2ID),
})

const SearchQuery = Schema.Struct({
  q: Schema.String,
  projectID: Schema.optional(ProjectV2ID),
  limit: Schema.optional(Schema.String),
})

const errors = [InvalidRequestError] as const

export const KnowledgeGroup = HttpApiGroup.make("server.knowledge")
  .add(
    HttpApiEndpoint.get("knowledge.list", "/api/knowledge", {
      query: ListQuery,
      success: Schema.Struct({ data: Schema.Array(Knowledge.Entry) }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "knowledge.list",
        summary: "List notes",
        description:
          "Global notes plus the selected project's notes. Knowledge Base is separate from OB-ENV and never stores secrets.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("knowledge.create", "/api/knowledge", {
      payload: Knowledge.CreateInput,
      success: Schema.Struct({ data: Knowledge.Entry }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "knowledge.create",
        summary: "Create note",
        description: "Save a note. Content that looks like a credential is refused and pointed at OB-ENV.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.patch("knowledge.update", "/api/knowledge/:entryID", {
      params: { entryID: Schema.String },
      payload: Knowledge.UpdateInput,
      success: Schema.Struct({ data: Knowledge.Entry }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "knowledge.update",
        summary: "Update note",
        description: "Edit a note the caller may change; a note from another project is refused.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("knowledge.remove", "/api/knowledge/:entryID", {
      params: { entryID: Schema.String },
      query: ProjectQuery,
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({ identifier: "knowledge.remove", summary: "Delete note" }),
    ),
  )
  .add(
    HttpApiEndpoint.get("knowledge.search", "/api/knowledge/search", {
      query: SearchQuery,
      success: Schema.Struct({ data: Schema.Array(Knowledge.SearchHit) }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "knowledge.search",
        summary: "Search knowledge",
        description: "Ranked notes and indexed document passages, each naming the source it came from.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.get("knowledge.stats", "/api/knowledge/stats", {
      query: ProjectQuery,
      success: Schema.Struct({ data: Knowledge.Stats }),
    }).annotateMerge(
      OpenApi.annotations({ identifier: "knowledge.stats", summary: "Knowledge totals" }),
    ),
  )
  .add(
    HttpApiEndpoint.get("knowledge.files", "/api/knowledge/files", {
      query: ProjectQuery,
      success: Schema.Struct({ data: Schema.Array(Knowledge.File) }),
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "knowledge.files",
        summary: "List documents",
        description: "Uploaded documents with their extraction and indexing state.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("knowledge.upload", "/api/knowledge/files", {
      payload: Knowledge.UploadInput,
      success: Schema.Struct({ data: Knowledge.File }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "knowledge.upload",
        summary: "Upload document",
        description:
          "Upload a PDF, DOCX, Excel, CSV, TXT, or Markdown file as base64. Text is extracted and chunked; a file that cannot be read is stored with a failed index state and a message. Uploading bytes already saved in the same scope is refused.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.post("knowledge.reindex", "/api/knowledge/files/:fileID/reindex", {
      params: { fileID: Schema.String },
      query: ProjectQuery,
      success: Schema.Struct({ data: Knowledge.File }),
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({
        identifier: "knowledge.reindex",
        summary: "Reindex document",
        description: "Rebuild a document's chunks from its stored text.",
      }),
    ),
  )
  .add(
    HttpApiEndpoint.delete("knowledge.removeFile", "/api/knowledge/files/:fileID", {
      params: { fileID: Schema.String },
      query: ProjectQuery,
      success: HttpApiSchema.NoContent,
      error: errors,
    }).annotateMerge(
      OpenApi.annotations({ identifier: "knowledge.removeFile", summary: "Delete document" }),
    ),
  )
  .annotateMerge(OpenApi.annotations({ title: "knowledge" }))
