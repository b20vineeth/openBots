export * as PluginMarketplace from "./plugin-marketplace.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

export const Source = Schema.Literals(["npm", "git", "local"]).annotate({
  identifier: "PluginMarketplace.Source",
})
export type Source = typeof Source.Type

export const Compatibility = Schema.Literals(["compatible", "limitations", "unsupported", "invalid", "configuration", "needs-review"]).annotate({
  identifier: "PluginMarketplace.Compatibility",
})
export type Compatibility = typeof Compatibility.Type

export const Entry = Schema.Struct({
  /** `source:sourceId`, unique across registries. */
  id: Schema.String,
  sourceId: Schema.String,
  source: Source,
  sourceName: Schema.String,
  name: Schema.String,
  packageName: optional(Schema.String),
  description: optional(Schema.String),
  publisher: optional(Schema.String),
  version: optional(Schema.String),
  repository: optional(Schema.String),
  /** The server entry point a plugin package would export, as declared in its manifest. */
  entrypoint: optional(Schema.String),
  compatibility: Compatibility,
  compatibilityDetail: optional(Schema.String),
  dependencies: Schema.Array(Schema.String),
  /** Other sources that list the same package and version. */
  alsoAvailableFrom: Schema.Array(Schema.String),
  warnings: Schema.Array(Schema.String),
}).annotate({ identifier: "PluginMarketplace.Entry" })
export type Entry = typeof Entry.Type

export const Capabilities = Schema.Struct({
  search: Schema.Boolean,
  detail: Schema.Boolean,
  versions: Schema.Boolean,
}).annotate({ identifier: "PluginMarketplace.Capabilities" })
export type Capabilities = typeof Capabilities.Type

export const SourceInfo = Schema.Struct({
  id: Source,
  name: Schema.String,
  capabilities: Capabilities,
  enabled: Schema.Boolean,
}).annotate({ identifier: "PluginMarketplace.SourceInfo" })
export type SourceInfo = typeof SourceInfo.Type

export const ErrorCode = Schema.Literals([
  "UNAVAILABLE",
  "AUTHENTICATION_REQUIRED",
  "RATE_LIMITED",
  "INVALID_METADATA",
  "UNSUPPORTED",
]).annotate({ identifier: "PluginMarketplace.ErrorCode" })
export type ErrorCode = typeof ErrorCode.Type

export const Failure = Schema.Struct({
  source: Source,
  code: ErrorCode,
  message: Schema.String,
}).annotate({ identifier: "PluginMarketplace.Failure" })
export type Failure = typeof Failure.Type

export const Query = Schema.Struct({
  text: optional(Schema.String),
  source: optional(Source),
  compatibility: optional(Compatibility),
  limit: optional(Schema.Int.check(Schema.isGreaterThan(0))),
  from: optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
}).annotate({ identifier: "PluginMarketplace.Query" })
export type Query = typeof Query.Type

export const Result = Schema.Struct({
  entries: Schema.Array(Entry),
  failures: Schema.Array(Failure),
  partial: Schema.Boolean,
  total: optional(Schema.Int.check(Schema.isGreaterThanOrEqualTo(0))),
}).annotate({ identifier: "PluginMarketplace.Result" })
export type Result = typeof Result.Type

/** Installing a plugin runs third-party code in the server process, so it stays blocked for now. */
export const Plan = Schema.Struct({
  entry: Entry,
  installable: Schema.Boolean,
  reason: Schema.String,
  permissions: Schema.Array(Schema.String),
  approvalRequired: Schema.Boolean,
}).annotate({ identifier: "PluginMarketplace.Plan" })
export type Plan = typeof Plan.Type
