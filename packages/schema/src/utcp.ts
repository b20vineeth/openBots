export * as Utcp from "./utcp.js"

import { Schema } from "effect"
import { Credential } from "./credential.js"
import { optional } from "./schema.js"

export const ID = Schema.String.pipe(Schema.brand("Utcp.ID"), Schema.annotate({ identifier: "Utcp.ID" }))
export type ID = typeof ID.Type

/** The only transport this runtime implements; other UTCP transports are reported, not emulated. */
export const Transport = Schema.Literals(["http"]).annotate({ identifier: "Utcp.Transport" })
export type Transport = typeof Transport.Type

/** UTCP protocol versions this adapter understands: 1.0 manuals (`tool_transport`) and 1.1 (`tool_call_template`). */
export const PROTOCOL_VERSION = "1.1"
export const SUPPORTED_PROTOCOLS = ["1.0", "1.1"] as const

export interface FileSource extends Schema.Schema.Type<typeof FileSource> {}
export const FileSource = Schema.Struct({
  type: Schema.Literal("file"),
  path: Schema.String,
}).annotate({ identifier: "Utcp.FileSource" })

export interface UrlSource extends Schema.Schema.Type<typeof UrlSource> {}
export const UrlSource = Schema.Struct({
  type: Schema.Literal("url"),
  url: Schema.String,
}).annotate({ identifier: "Utcp.UrlSource" })

/** Where a provider publishes its manual. Discovery is the client's concern per the UTCP RFC. */
export const Source = Schema.Union([FileSource, UrlSource])
  .pipe(Schema.toTaggedUnion("type"))
  .annotate({ identifier: "Utcp.Source" })
export type Source = typeof Source.Type

/** A stored credential used to fill the manual's auth templates; the secret never lives in configuration. */
export interface Auth extends Schema.Schema.Type<typeof Auth> {}
export const Auth = Schema.Struct({
  credentialID: Credential.ID,
}).annotate({ identifier: "Utcp.Auth" })

export const RefreshMode = Schema.Literals(["manual", "startup"]).annotate({
  identifier: "Utcp.RefreshMode",
})
export type RefreshMode = typeof RefreshMode.Type

export interface Config extends Schema.Schema.Type<typeof Config> {}
export const Config = Schema.Struct({
  id: ID,
  name: Schema.String,
  spec: Source,
  transport: optional(Transport),
  namespace: optional(Schema.String),
  auth: optional(Auth),
  /** Restricts the provider to one project; unset makes it visible to every project. */
  projectID: optional(Schema.String),
  enabled: Schema.Boolean,
  refresh: optional(RefreshMode),
}).annotate({ identifier: "Utcp.Config" })

export const State = Schema.Literals(["ready", "loading", "disabled", "unavailable"]).annotate({
  identifier: "Utcp.State",
})
export type State = typeof State.Type

export interface Status extends Schema.Schema.Type<typeof Status> {}
export const Status = Schema.Struct({
  state: State,
  /** A safe, actionable explanation; never a credential, header or request URL. */
  message: optional(Schema.String),
  revision: optional(Schema.String),
  /** The `utcp_version` the manual declared, when it was readable. */
  protocol: optional(Schema.String),
  manualVersion: optional(Schema.String),
}).annotate({ identifier: "Utcp.Status" })

export const Risk = Schema.Literals(["read", "write", "destructive"]).annotate({
  identifier: "Utcp.Risk",
})
export type Risk = typeof Risk.Type

/** One registered tool, as the runtime exposed it. */
export interface Tool extends Schema.Schema.Type<typeof Tool> {}
export const Tool = Schema.Struct({
  /** Stable within its provider: the manual's tool name. */
  id: Schema.String,
  /** Registry name before the namespace prefix. */
  name: Schema.String,
  namespace: Schema.String,
  description: Schema.String,
  transport: Transport,
  method: Schema.String,
  /** Origin and path of the call template, without query parameters or credentials. */
  endpoint: Schema.String,
  risk: Risk,
}).annotate({ identifier: "Utcp.Tool" })

export interface Skipped extends Schema.Schema.Type<typeof Skipped> {}
export const Skipped = Schema.Struct({
  name: Schema.String,
  reason: Schema.String,
}).annotate({ identifier: "Utcp.Skipped" })

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  config: Config,
  status: Status,
  tools: Schema.Array(Tool),
  /** Tools the manual declared but this adapter could not represent, with specific reasons. */
  skipped: Schema.Array(Skipped),
}).annotate({ identifier: "Utcp.Info" })
