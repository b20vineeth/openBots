export * as Environment from "./environment.js"

import { Schema } from "effect"
import { ascending } from "./identifier.js"
import { ProjectV2ID } from "./project-v2-id.js"
import { NonNegativeInt, optional, statics } from "./schema.js"

export const ID = Schema.String.pipe(
  Schema.annotate({ identifier: "Environment.VariableID" }),
  statics((schema) => ({ create: () => schema.make("envv_" + ascending()) })),
)
export type ID = typeof ID.Type

export const VariableType = Schema.Literals(["text", "password", "api_key", "token", "secret", "json", "boolean", "number"]).annotate({
  identifier: "Environment.VariableType",
})
export type VariableType = typeof VariableType.Type

export const Scope = Schema.Literals(["global", "project"]).annotate({ identifier: "Environment.Scope" })
export type Scope = typeof Scope.Type

export const VariableFilter = Schema.Literals(["all", "secret", "nonsecret", "global", "project"]).annotate({
  identifier: "Environment.VariableFilter",
})
export type VariableFilter = typeof VariableFilter.Type

export const Key = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z_][A-Za-z0-9_]*$/)),
  Schema.check(Schema.isMaxLength(128)),
  Schema.annotate({ identifier: "Environment.Key" }),
)
export type Key = typeof Key.Type

export const Profile = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)),
  Schema.check(Schema.isMaxLength(64)),
  Schema.annotate({ identifier: "Environment.Profile" }),
)
export type Profile = typeof Profile.Type

export const Entry = Schema.Struct({
  id: ID,
  key: Key,
  type: VariableType,
  description: optional(Schema.String),
  isSecret: Schema.Boolean,
  scope: Scope,
  projectID: optional(ProjectV2ID),
  profile: Profile,
  /** Present for ordinary values. A secret is never returned here. */
  value: Schema.NullOr(Schema.String),
  hasValue: Schema.Boolean,
  time: Schema.Struct({ created: NonNegativeInt, updated: NonNegativeInt }),
}).annotate({ identifier: "Environment.Entry" })
export interface Entry extends Schema.Schema.Type<typeof Entry> {}

export const Page = Schema.Struct({
  items: Schema.Array(Entry),
  total: NonNegativeInt,
  page: NonNegativeInt,
  pageSize: NonNegativeInt,
}).annotate({ identifier: "Environment.Page" })
export interface Page extends Schema.Schema.Type<typeof Page> {}

export const ListInput = Schema.Struct({
  search: optional(Schema.String),
  type: optional(VariableType),
  filter: optional(VariableFilter),
  projectID: optional(ProjectV2ID),
  profile: optional(Profile),
  page: optional(NonNegativeInt),
  pageSize: optional(NonNegativeInt),
}).annotate({ identifier: "Environment.ListInput" })
export interface ListInput extends Schema.Schema.Type<typeof ListInput> {}

export const CreateInput = Schema.Struct({
  id: optional(ID),
  key: Key,
  type: VariableType,
  value: Schema.String,
  description: optional(Schema.String),
  scope: optional(Scope),
  projectID: optional(ProjectV2ID),
  profile: optional(Profile),
}).annotate({ identifier: "Environment.CreateInput" })
export interface CreateInput extends Schema.Schema.Type<typeof CreateInput> {}

export const UpdatePayload = Schema.Struct({
  type: optional(VariableType),
  value: optional(Schema.String),
  description: optional(Schema.NullOr(Schema.String)),
  scope: optional(Scope),
  projectID: optional(Schema.NullOr(ProjectV2ID)),
  profile: optional(Profile),
}).annotate({ identifier: "Environment.UpdatePayload" })
export interface UpdatePayload extends Schema.Schema.Type<typeof UpdatePayload> {}

export const UpdateInput = Schema.Struct({
  variableID: ID,
  type: optional(VariableType),
  value: optional(Schema.String),
  description: optional(Schema.NullOr(Schema.String)),
  scope: optional(Scope),
  projectID: optional(Schema.NullOr(ProjectV2ID)),
  profile: optional(Profile),
}).annotate({ identifier: "Environment.UpdateInput" })
export interface UpdateInput extends Schema.Schema.Type<typeof UpdateInput> {}

export const RevealOutput = Schema.Struct({ value: Schema.String }).annotate({
  identifier: "Environment.RevealOutput",
})
export interface RevealOutput extends Schema.Schema.Type<typeof RevealOutput> {}

export const ResolveInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  profile: optional(Profile),
  keys: Schema.Array(Key),
}).annotate({ identifier: "Environment.ResolveInput" })
export interface ResolveInput extends Schema.Schema.Type<typeof ResolveInput> {}

export const ResolveOutput = Schema.Struct({
  values: Schema.Record(Schema.String, Schema.String),
  missing: Schema.Array(Key),
}).annotate({ identifier: "Environment.ResolveOutput" })
export interface ResolveOutput extends Schema.Schema.Type<typeof ResolveOutput> {}

/** Metadata-only requirement check. It never carries a secret value. */
export const RequirementsInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  profile: optional(Profile),
  required: Schema.Array(Key),
  optional: Schema.Array(Key),
}).annotate({ identifier: "Environment.RequirementsInput" })
export interface RequirementsInput extends Schema.Schema.Type<typeof RequirementsInput> {}

export const RequirementsOutput = Schema.Struct({
  ok: Schema.Boolean,
  missing: Schema.Array(Key),
  found: Schema.Array(Key),
}).annotate({ identifier: "Environment.RequirementsOutput" })
export interface RequirementsOutput extends Schema.Schema.Type<typeof RequirementsOutput> {}

/** A portable copy: secret values are always `null`, so an export never undoes encryption. */
export const ExportInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  profile: optional(Profile),
}).annotate({ identifier: "Environment.ExportInput" })
export interface ExportInput extends Schema.Schema.Type<typeof ExportInput> {}

export const ExportVariable = Schema.Struct({
  key: Key,
  type: VariableType,
  description: optional(Schema.String),
  isSecret: Schema.Boolean,
  scope: Scope,
  projectID: optional(ProjectV2ID),
  profile: Profile,
  value: Schema.NullOr(Schema.String),
}).annotate({ identifier: "Environment.ExportVariable" })
export interface ExportVariable extends Schema.Schema.Type<typeof ExportVariable> {}

export const ExportOutput = Schema.Struct({
  version: Schema.Literal(1),
  variables: Schema.Array(ExportVariable),
}).annotate({ identifier: "Environment.ExportOutput" })
export interface ExportOutput extends Schema.Schema.Type<typeof ExportOutput> {}

export const ImportFormat = Schema.Literals(["dotenv", "json"]).annotate({ identifier: "Environment.ImportFormat" })
export type ImportFormat = typeof ImportFormat.Type

export const ImportInput = Schema.Struct({
  content: Schema.String,
  format: ImportFormat,
  scope: optional(Scope),
  projectID: optional(ProjectV2ID),
  profile: optional(Profile),
  /** Replace an existing value in the same scope instead of reporting it as skipped. */
  overwrite: optional(Schema.Boolean),
}).annotate({ identifier: "Environment.ImportInput" })
export interface ImportInput extends Schema.Schema.Type<typeof ImportInput> {}

export const ImportAction = Schema.Literals(["created", "updated", "skipped", "failed"]).annotate({
  identifier: "Environment.ImportAction",
})
export type ImportAction = typeof ImportAction.Type

export const ImportResult = Schema.Struct({
  key: Schema.String,
  action: ImportAction,
  message: optional(Schema.String),
}).annotate({ identifier: "Environment.ImportResult" })
export interface ImportResult extends Schema.Schema.Type<typeof ImportResult> {}

export const ImportOutput = Schema.Struct({
  results: Schema.Array(ImportResult),
  created: NonNegativeInt,
  updated: NonNegativeInt,
  skipped: NonNegativeInt,
  failed: NonNegativeInt,
}).annotate({ identifier: "Environment.ImportOutput" })
export interface ImportOutput extends Schema.Schema.Type<typeof ImportOutput> {}
