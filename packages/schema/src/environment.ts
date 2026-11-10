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

/** A logical integration (kibana, jira, database); names are user-defined and not a fixed list. */
export const Integration = Schema.String.pipe(
  Schema.check(Schema.isPattern(/^[A-Za-z0-9][A-Za-z0-9_-]*$/)),
  Schema.check(Schema.isMaxLength(64)),
  Schema.annotate({ identifier: "Environment.Integration" }),
)
export type Integration = typeof Integration.Type

export const Entry = Schema.Struct({
  id: ID,
  key: Key,
  type: VariableType,
  description: optional(Schema.String),
  isSecret: Schema.Boolean,
  scope: Scope,
  projectID: optional(ProjectV2ID),
  profile: Profile,
  /** Empty means a legacy flat variable that is not bound to one integration. */
  integration: optional(Integration),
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
  integration: optional(Integration),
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
  integration: optional(Integration),
}).annotate({ identifier: "Environment.CreateInput" })
export interface CreateInput extends Schema.Schema.Type<typeof CreateInput> {}

export const UpdatePayload = Schema.Struct({
  type: optional(VariableType),
  value: optional(Schema.String),
  description: optional(Schema.NullOr(Schema.String)),
  scope: optional(Scope),
  projectID: optional(Schema.NullOr(ProjectV2ID)),
  profile: optional(Profile),
  integration: optional(Schema.NullOr(Integration)),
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
  integration: optional(Schema.NullOr(Integration)),
}).annotate({ identifier: "Environment.UpdateInput" })
export interface UpdateInput extends Schema.Schema.Type<typeof UpdateInput> {}

export const RevealOutput = Schema.Struct({ value: Schema.String }).annotate({
  identifier: "Environment.RevealOutput",
})
export interface RevealOutput extends Schema.Schema.Type<typeof RevealOutput> {}

export const ResolveInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  profile: optional(Profile),
  environment: optional(Profile),
  integration: optional(Integration),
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
  environment: optional(Profile),
  integration: optional(Integration),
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
  integration: optional(Integration),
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
  integration: optional(Integration),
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

/** Distinct environment and integration names available for filtering and default controls. */
export const OptionsInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
}).annotate({ identifier: "Environment.OptionsInput" })
export interface OptionsInput extends Schema.Schema.Type<typeof OptionsInput> {}

export const OptionsOutput = Schema.Struct({
  environments: Schema.Array(Profile),
  integrations: Schema.Array(Integration),
}).annotate({ identifier: "Environment.OptionsOutput" })
export interface OptionsOutput extends Schema.Schema.Type<typeof OptionsOutput> {}

/**
 * Defaults are scoped: a project default is one environment; an integration default overrides it
 * for one integration. Omitting a projectID reads or writes the global defaults.
 */
export const DefaultsInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  /** `null` clears the default; omitting it leaves the current value alone. */
  environment: optional(Schema.NullOr(Profile)),
  integrations: optional(Schema.Record(Schema.String, Schema.NullOr(Profile))),
}).annotate({ identifier: "Environment.DefaultsInput" })
export interface DefaultsInput extends Schema.Schema.Type<typeof DefaultsInput> {}

export const DefaultsOutput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  environment: optional(Profile),
  integrations: Schema.Array(
    Schema.Struct({ integration: Integration, environment: Profile }).annotate({
      identifier: "Environment.DefaultBinding",
    }),
  ),
}).annotate({ identifier: "Environment.DefaultsOutput" })
export interface DefaultsOutput extends Schema.Schema.Type<typeof DefaultsOutput> {}

export const EnvironmentOption = Schema.Struct({
  environment: Profile,
  variables: NonNegativeInt,
  integrations: Schema.Array(Integration),
}).annotate({ identifier: "Environment.Option" })
export interface EnvironmentOption extends Schema.Schema.Type<typeof EnvironmentOption> {}

export const ResolutionSource = Schema.Literals([
  "explicit",
  "integration-default",
  "project-default",
  "global-default",
  "unique",
  "none",
]).annotate({ identifier: "Environment.ResolutionSource" })
export type ResolutionSource = typeof ResolutionSource.Type

export const ResolutionStatus = Schema.Literals(["resolved", "ambiguous", "missing"]).annotate({
  identifier: "Environment.ResolutionStatus",
})
export type ResolutionStatus = typeof ResolutionStatus.Type

/** Metadata only: choosing an environment never exposes a secret. */
export const ResolutionInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  integration: Integration,
  environment: optional(Profile),
}).annotate({ identifier: "Environment.ResolutionInput" })
export interface ResolutionInput extends Schema.Schema.Type<typeof ResolutionInput> {}

export const ResolutionOutput = Schema.Struct({
  status: ResolutionStatus,
  source: ResolutionSource,
  environment: optional(Profile),
  candidates: Schema.Array(EnvironmentOption),
  /** Set when a configured default or explicit selection has no configuration. */
  message: optional(Schema.String),
}).annotate({ identifier: "Environment.ResolutionOutput" })
export interface ResolutionOutput extends Schema.Schema.Type<typeof ResolutionOutput> {}

export const GrantOperation = Schema.Literals(["use", "reveal"]).annotate({
  identifier: "Environment.GrantOperation",
})
export type GrantOperation = typeof GrantOperation.Type

export const GrantDecision = Schema.Literals(["deny", "ask", "allow"]).annotate({
  identifier: "Environment.GrantDecision",
})
export type GrantDecision = typeof GrantDecision.Type

export const GrantScope = Schema.Literals(["once", "session", "project"]).annotate({
  identifier: "Environment.GrantScope",
})
export type GrantScope = typeof GrantScope.Type

export const GrantInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  environment: Profile,
  integration: Integration,
  variableID: optional(ID),
  operation: GrantOperation,
  decision: GrantDecision,
  scope: GrantScope,
  executionID: optional(Schema.String),
  expiresAt: optional(NonNegativeInt),
}).annotate({ identifier: "Environment.GrantInput" })
export interface GrantInput extends Schema.Schema.Type<typeof GrantInput> {}

export const GrantEntry = Schema.Struct({
  id: Schema.String,
  projectID: optional(ProjectV2ID),
  environment: Profile,
  integration: Integration,
  variableID: optional(ID),
  operation: GrantOperation,
  decision: GrantDecision,
  scope: GrantScope,
  executionID: optional(Schema.String),
  expiresAt: optional(NonNegativeInt),
  time: Schema.Struct({ created: NonNegativeInt, updated: NonNegativeInt }),
}).annotate({ identifier: "Environment.GrantEntry" })
export interface GrantEntry extends Schema.Schema.Type<typeof GrantEntry> {}

export const GrantListInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
}).annotate({ identifier: "Environment.GrantListInput" })
export interface GrantListInput extends Schema.Schema.Type<typeof GrantListInput> {}

export const GrantAuthorizationInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  environment: Profile,
  integration: Integration,
  variableID: optional(ID),
  operation: GrantOperation,
  executionID: optional(Schema.String),
}).annotate({ identifier: "Environment.GrantAuthorizationInput" })
export interface GrantAuthorizationInput extends Schema.Schema.Type<typeof GrantAuthorizationInput> {}

export const GrantAuthorization = Schema.Struct({
  allowed: Schema.Boolean,
  decision: GrantDecision,
  grantID: optional(Schema.String),
}).annotate({ identifier: "Environment.GrantAuthorization" })
export interface GrantAuthorization extends Schema.Schema.Type<typeof GrantAuthorization> {}

/** Resolves one integration inside the environment chosen for the current execution. */
export const IntegrationResolveInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  integration: Integration,
  environment: optional(Profile),
  keys: Schema.Array(Key),
  executionID: optional(Schema.String),
}).annotate({ identifier: "Environment.IntegrationResolveInput" })
export interface IntegrationResolveInput extends Schema.Schema.Type<typeof IntegrationResolveInput> {}

export const IntegrationResolveOutput = Schema.Struct({
  environment: Profile,
  source: ResolutionSource,
  values: Schema.Record(Schema.String, Schema.String),
  missing: Schema.Array(Key),
}).annotate({ identifier: "Environment.IntegrationResolveOutput" })
export interface IntegrationResolveOutput extends Schema.Schema.Type<typeof IntegrationResolveOutput> {}

export const IntegrationRequirementsInput = Schema.Struct({
  projectID: optional(ProjectV2ID),
  integration: Integration,
  environment: optional(Profile),
  keys: Schema.Array(Key),
}).annotate({ identifier: "Environment.IntegrationRequirementsInput" })
export interface IntegrationRequirementsInput extends Schema.Schema.Type<typeof IntegrationRequirementsInput> {}

export const IntegrationRequirementsOutput = Schema.Struct({
  ok: Schema.Boolean,
  status: ResolutionStatus,
  environment: optional(Profile),
  missing: Schema.Array(Key),
  candidates: Schema.Array(EnvironmentOption),
  message: optional(Schema.String),
}).annotate({ identifier: "Environment.IntegrationRequirementsOutput" })
export interface IntegrationRequirementsOutput extends Schema.Schema.Type<typeof IntegrationRequirementsOutput> {}
