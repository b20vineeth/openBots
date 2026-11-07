export * as Knowledge from "./knowledge.js"

import { Schema } from "effect"
import { NonNegativeInt, optional, statics } from "./schema.js"
import { ascending } from "./identifier.js"
import { Credential } from "./credential.js"
import { ProjectV2ID } from "./project-v2-id.js"

/**
 * A saved note. Notes are user data, never instructions: retrieval must treat their content as
 * untrusted text, and a note may only point at a credential, never hold its value.
 */
export const ID = Schema.String.pipe(
  Schema.brand("Knowledge.ID"),
  Schema.annotate({ identifier: "Knowledge.ID" }),
  statics((schema) => ({ create: () => schema.make("kn_" + ascending()) })),
)
export type ID = typeof ID.Type

export const ContentType = Schema.Literals([
  "text",
  "markdown",
  "code",
  "url",
  "technical",
  "instruction",
  "troubleshooting",
  "api",
  "credential-reference",
]).annotate({ identifier: "Knowledge.ContentType" })
export type ContentType = typeof ContentType.Type

export const Scope = Schema.Literals(["global", "project"]).annotate({ identifier: "Knowledge.Scope" })
export type Scope = typeof Scope.Type

export const Source = Schema.Literals(["manual", "chat", "selection", "import"]).annotate({
  identifier: "Knowledge.Source",
})
export type Source = typeof Source.Type

export const Sensitivity = Schema.Literals(["normal", "sensitive"]).annotate({
  identifier: "Knowledge.Sensitivity",
})
export type Sensitivity = typeof Sensitivity.Type

export const Title = Schema.Trim.pipe(
  Schema.check(Schema.isNonEmpty()),
  Schema.annotate({ identifier: "Knowledge.Title" }),
)
export type Title = typeof Title.Type

export const Entry = Schema.Struct({
  id: ID,
  title: Schema.String,
  content: Schema.String,
  contentType: ContentType,
  category: optional(Schema.String),
  tags: Schema.Array(Schema.String),
  scope: Scope,
  /** Present exactly when scope is "project". */
  projectID: optional(ProjectV2ID),
  source: Source,
  /** Where it came from, such as the message it was selected from. */
  sourceReference: optional(Schema.String),
  sensitivity: Sensitivity,
  /**
   * A note about a credential stores the credential's ID and a description of where it is used.
   * The secret itself never enters note content, so exports and previews cannot leak it.
   */
  credentialID: optional(Credential.ID),
  expiresAt: optional(NonNegativeInt),
  archived: Schema.Boolean,
  version: NonNegativeInt,
  time: Schema.Struct({ created: NonNegativeInt, updated: NonNegativeInt }),
}).annotate({ identifier: "Knowledge.Entry" })
export interface Entry extends Schema.Schema.Type<typeof Entry> {}

export const Document = Schema.Struct({
  version: Schema.Literal(1),
  entries: Schema.Array(Entry),
}).annotate({ identifier: "Knowledge.Document" })
export interface Document extends Schema.Schema.Type<typeof Document> {}

export const CreateInput = Schema.Struct({
  title: Title,
  content: Schema.String,
  contentType: optional(ContentType),
  category: optional(Schema.String),
  tags: optional(Schema.Array(Schema.String)),
  scope: optional(Scope),
  projectID: optional(ProjectV2ID),
  source: optional(Source),
  sourceReference: optional(Schema.String),
  sensitivity: optional(Sensitivity),
  credentialID: optional(Credential.ID),
  expiresAt: optional(NonNegativeInt),
}).annotate({ identifier: "Knowledge.CreateInput" })
export interface CreateInput extends Schema.Schema.Type<typeof CreateInput> {}

export const UpdateInput = Schema.Struct({
  id: ID,
  /** The project the caller acts in; a project note from another project must not change. */
  projectID: optional(ProjectV2ID),
  title: optional(Title),
  content: optional(Schema.String),
  contentType: optional(ContentType),
  category: optional(Schema.NullOr(Schema.String)),
  tags: optional(Schema.Array(Schema.String)),
  sensitivity: optional(Sensitivity),
  credentialID: optional(Schema.NullOr(Credential.ID)),
  expiresAt: optional(Schema.NullOr(NonNegativeInt)),
}).annotate({ identifier: "Knowledge.UpdateInput" })
export interface UpdateInput extends Schema.Schema.Type<typeof UpdateInput> {}

/** A portable note: no ID, no project association, no credential reference. */
export const Portable = Schema.Struct({
  title: Schema.String,
  content: Schema.String,
  contentType: ContentType,
  category: optional(Schema.String),
  tags: Schema.Array(Schema.String),
}).annotate({ identifier: "Knowledge.Portable" })
export interface Portable extends Schema.Schema.Type<typeof Portable> {}

export const ExportFile = Schema.Struct({
  kind: Schema.Literal("openbots.knowledge"),
  version: Schema.Literal(1),
  exportedAt: NonNegativeInt,
  entries: Schema.Array(Portable),
}).annotate({ identifier: "Knowledge.ExportFile" })
export interface ExportFile extends Schema.Schema.Type<typeof ExportFile> {}
