export * as OpenApi from "./openapi.js"

import { Schema } from "effect"
import { Credential } from "./credential.js"
import { optional } from "./schema.js"

export const ID = Schema.String.pipe(Schema.brand("OpenApi.ID"), Schema.annotate({ identifier: "OpenApi.ID" }))
export type ID = typeof ID.Type

/** Where a connection's OpenAPI document comes from. Remote documents must be fetched securely. */
export interface FileSource extends Schema.Schema.Type<typeof FileSource> {}
export const FileSource = Schema.Struct({
  type: Schema.Literal("file"),
  path: Schema.String,
}).annotate({ identifier: "OpenApi.FileSource" })

export interface UrlSource extends Schema.Schema.Type<typeof UrlSource> {}
export const UrlSource = Schema.Struct({
  type: Schema.Literal("url"),
  url: Schema.String,
}).annotate({ identifier: "OpenApi.UrlSource" })

export const Source = Schema.Union([FileSource, UrlSource])
  .pipe(Schema.toTaggedUnion("type"))
  .annotate({ identifier: "OpenApi.Source" })
export type Source = typeof Source.Type

/**
 * A stored credential and, optionally, the security scheme it answers. The credential store owns the
 * secret, so a connection configuration never carries one.
 */
export interface Auth extends Schema.Schema.Type<typeof Auth> {}
export const Auth = Schema.Struct({
  credentialID: Credential.ID,
  scheme: optional(Schema.String),
}).annotate({ identifier: "OpenApi.Auth" })

export const RefreshMode = Schema.Literals(["manual", "startup"]).annotate({
  identifier: "OpenApi.RefreshMode",
})
export type RefreshMode = typeof RefreshMode.Type

export interface Config extends Schema.Schema.Type<typeof Config> {}
export const Config = Schema.Struct({
  id: ID,
  name: Schema.String,
  spec: Source,
  /** Overrides every `servers` entry in the document. */
  baseUrl: optional(Schema.String),
  /** Registry namespace and capability source identity; defaults to the connection ID. */
  namespace: optional(Schema.String),
  auth: optional(Auth),
  /** Restricts the connection to one project; unset makes it visible to every project. */
  projectID: optional(Schema.String),
  enabled: Schema.Boolean,
  refresh: optional(RefreshMode),
}).annotate({ identifier: "OpenApi.Config" })

export const State = Schema.Literals(["ready", "loading", "disabled", "unavailable"]).annotate({
  identifier: "OpenApi.State",
})
export type State = typeof State.Type

export interface Status extends Schema.Schema.Type<typeof Status> {}
export const Status = Schema.Struct({
  state: State,
  /** A safe, actionable explanation; never a credential or request header. */
  message: optional(Schema.String),
  revision: optional(Schema.String),
}).annotate({ identifier: "OpenApi.Status" })

export const Risk = Schema.Literals(["read", "write", "destructive"]).annotate({
  identifier: "OpenApi.Risk",
})
export type Risk = typeof Risk.Type

/** One representable operation, as the runtime registered it. */
export interface Operation extends Schema.Schema.Type<typeof Operation> {}
export const Operation = Schema.Struct({
  /** Stable within its connection: the specification's operationId, or `METHOD /path`. */
  id: Schema.String,
  /** Registry name before the namespace prefix. */
  name: Schema.String,
  namespace: Schema.String,
  method: Schema.String,
  path: Schema.String,
  description: Schema.String,
  risk: Risk,
  security: Schema.Array(Schema.String),
}).annotate({ identifier: "OpenApi.Operation" })

export interface Skipped extends Schema.Schema.Type<typeof Skipped> {}
export const Skipped = Schema.Struct({
  method: Schema.String,
  path: Schema.String,
  reason: Schema.String,
}).annotate({ identifier: "OpenApi.Skipped" })

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  config: Config,
  status: Status,
  operations: Schema.Array(Operation),
  /** Operations the adapter could not represent, with the adapter's own reasons. */
  skipped: Schema.Array(Skipped),
}).annotate({ identifier: "OpenApi.Info" })
