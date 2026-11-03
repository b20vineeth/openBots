export * as Marketplace from "./marketplace.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

export const SourceKind = Schema.Literals(["official", "smithery", "glama", "custom"]).annotate({
  identifier: "Marketplace.SourceKind",
})
export type SourceKind = typeof SourceKind.Type

export const Transport = Schema.Literals(["stdio", "http", "sse", "unknown"]).annotate({
  identifier: "Marketplace.Transport",
})
export type Transport = typeof Transport.Type

export const InstallMethod = Schema.Literals(["npm", "pypi", "oci", "remote", "git", "binary", "unknown"]).annotate({
  identifier: "Marketplace.InstallMethod",
})
export type InstallMethod = typeof InstallMethod.Type

export const Compatibility = Schema.Literals(["compatible", "needs-review", "unsupported"]).annotate({
  identifier: "Marketplace.Compatibility",
})
export type Compatibility = typeof Compatibility.Type

export const Environment = Schema.Struct({
  name: Schema.String,
  required: Schema.Boolean,
  secret: Schema.Boolean,
  description: optional(Schema.String),
}).annotate({ identifier: "Marketplace.Environment" })
export type Environment = typeof Environment.Type

/** One server as a marketplace describes it, normalized across registries. */
export const Entry = Schema.Struct({
  /** `source:sourceId`, stable across searches. */
  id: Schema.String,
  /** The registry's own identifier, kept so equal names from different sources never collide. */
  sourceId: Schema.String,
  source: SourceKind,
  sourceName: Schema.String,
  name: Schema.String,
  description: optional(Schema.String),
  publisher: optional(Schema.String),
  version: optional(Schema.String),
  repository: optional(Schema.String),
  /** The endpoint a remote server is reached at, when the registry publishes one. */
  endpoint: optional(Schema.String),
  transports: Schema.Array(Transport),
  methods: Schema.Array(InstallMethod),
  environment: Schema.Array(Environment),
  authentication: Schema.Boolean,
  compatibility: Compatibility,
  compatibilityDetail: optional(Schema.String),
  /** Other sources that list the same server name and version. */
  alsoAvailableFrom: Schema.Array(Schema.String),
  warnings: Schema.Array(Schema.String),
}).annotate({ identifier: "Marketplace.Entry" })
export type Entry = typeof Entry.Type

export const Capabilities = Schema.Struct({
  search: Schema.Boolean,
  list: Schema.Boolean,
  detail: Schema.Boolean,
  versions: Schema.Boolean,
}).annotate({ identifier: "Marketplace.Capabilities" })
export type Capabilities = typeof Capabilities.Type

export const SourceErrorCode = Schema.Literals([
  "UNAVAILABLE",
  "AUTHENTICATION_REQUIRED",
  "RATE_LIMITED",
  "INVALID_METADATA",
  "UNSUPPORTED",
  "CANCELLED",
]).annotate({ identifier: "Marketplace.SourceErrorCode" })
export type SourceErrorCode = typeof SourceErrorCode.Type

export const SourceFailure = Schema.Struct({
  source: SourceKind,
  code: SourceErrorCode,
  message: Schema.String,
}).annotate({ identifier: "Marketplace.SourceFailure" })
export type SourceFailure = typeof SourceFailure.Type

export const Query = Schema.Struct({
  text: optional(Schema.String),
  source: optional(SourceKind),
  transport: optional(Transport),
  method: optional(InstallMethod),
  compatibility: optional(Compatibility),
  limit: optional(Schema.Int.check(Schema.isGreaterThan(0))),
  cursor: optional(Schema.String),
}).annotate({ identifier: "Marketplace.Query" })
export type Query = typeof Query.Type

export const Result = Schema.Struct({
  entries: Schema.Array(Entry),
  failures: Schema.Array(SourceFailure),
  nextCursor: optional(Schema.String),
  /** Whether a failure left the result partial. */
  partial: Schema.Boolean,
}).annotate({ identifier: "Marketplace.Result" })
export type Result = typeof Result.Type

export const SourceInfo = Schema.Struct({
  id: SourceKind,
  name: Schema.String,
  capabilities: Capabilities,
  enabled: Schema.Boolean,
}).annotate({ identifier: "Marketplace.SourceInfo" })
export type SourceInfo = typeof SourceInfo.Type

/** What installing one entry would involve, shown before any approval or download. */
export const Preview = Schema.Struct({
  entry: Entry,
  installable: Schema.Boolean,
  reason: Schema.String,
  scope: Schema.Literals(["project", "global"]),
  permissions: Schema.Array(Schema.String),
  requiredEnvironment: Schema.Array(Environment),
  authentication: Schema.Boolean,
  warnings: Schema.Array(Schema.String),
}).annotate({ identifier: "Marketplace.Preview" })
export type Preview = typeof Preview.Type
