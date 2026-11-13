export * as Plugin from "./plugin.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { optional } from "./schema.js"

export const ID = Schema.String.pipe(Schema.brand("Plugin.ID"))
export type ID = typeof ID.Type

export const Source = Schema.Union([
  Schema.Struct({ type: Schema.Literal("builtin") }),
  Schema.Struct({
    type: Schema.Literal("package"),
    target: Schema.String,
    version: Schema.String.pipe(optional),
    outdated: Schema.Literal(true).pipe(optional),
    updating: Schema.Literal(true).pipe(optional),
  }),
  Schema.Struct({ type: Schema.Literal("local"), path: Schema.String }),
  Schema.Struct({ type: Schema.Literal("sdk") }),
]).annotate({ identifier: "Plugin.Source" })
export type Source = typeof Source.Type

export const Features = Schema.Struct({
  server: Schema.Literal(true).pipe(optional),
  tui: Schema.Literal(true).pipe(optional),
  rpc: Schema.Literal(true).pipe(optional),
}).annotate({ identifier: "Plugin.Features" })
export type Features = typeof Features.Type

export const State = Schema.Union([
  Schema.Struct({ status: Schema.Literal("active") }),
  Schema.Struct({ status: Schema.Literal("failed"), error: Schema.String, ref: Schema.String.pipe(optional) }),
  Schema.Struct({ status: Schema.Literal("disabled") }),
]).annotate({ identifier: "Plugin.State" })
export type State = typeof State.Type

/** Actions the running server can perform without editing the plugin package itself. */
export const Management = Schema.Struct({
  enable: Schema.Boolean,
  disable: Schema.Boolean,
  configure: Schema.Boolean,
  uninstall: Schema.Boolean,
  update: Schema.Boolean,
}).annotate({ identifier: "Plugin.Management" })
export type Management = typeof Management.Type

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  id: ID.pipe(optional),
  source: Source,
  features: Features,
  state: State,
  options: Schema.Record(Schema.String, Schema.Unknown).pipe(optional),
  management: Management.pipe(optional),
}).annotate({ identifier: "Plugin.Info" })

export const InstallSource = Schema.Union([
  Schema.Struct({ type: Schema.Literal("package"), package: Schema.String }),
  Schema.Struct({ type: Schema.Literal("local"), path: Schema.String }),
]).annotate({ identifier: "Plugin.InstallSource" })
export type InstallSource = typeof InstallSource.Type

export const InstallInput = Schema.Struct({
  source: InstallSource,
  options: Schema.Record(Schema.String, Schema.Unknown).pipe(optional),
  /** Set only after the person has reviewed the source and its server-level capabilities. */
  approve: Schema.Boolean,
}).annotate({ identifier: "Plugin.InstallInput" })
export type InstallInput = typeof InstallInput.Type

export const PreviewInput = Schema.Struct({
  source: InstallSource,
}).annotate({ identifier: "Plugin.PreviewInput" })
export type PreviewInput = typeof PreviewInput.Type

export const Preview = Schema.Struct({
  name: Schema.String,
  version: Schema.String.pipe(optional),
  publisher: Schema.String.pipe(optional),
  source: Source,
  target: Schema.String,
  /** Capabilities the plugin receives from this server. */
  permissions: Schema.Array(Schema.String),
  warning: Schema.String.pipe(optional),
}).annotate({ identifier: "Plugin.Preview" })
export type Preview = typeof Preview.Type

export const TargetInput = Schema.Struct({ target: Schema.String }).annotate({ identifier: "Plugin.TargetInput" })
export type TargetInput = typeof TargetInput.Type

export const EnabledInput = Schema.Struct({ target: Schema.String, enabled: Schema.Boolean }).annotate({
  identifier: "Plugin.EnabledInput",
})
export type EnabledInput = typeof EnabledInput.Type

export const ConfigureInput = Schema.Struct({
  target: Schema.String,
  options: Schema.Record(Schema.String, Schema.Unknown),
}).annotate({ identifier: "Plugin.ConfigureInput" })
export type ConfigureInput = typeof ConfigureInput.Type

const Updated = ephemeral({
  type: "plugin.updated",
  schema: {},
})
export const Event = { Updated, Definitions: inventory(Updated) }
