import { Schema } from "effect"
import { Rpc, RpcGroup } from "effect/rpc"
import { Transferable } from "effect/workers"

const text = (maximum: number) => Schema.String.check(Schema.isMinLength(1), Schema.isMaxLength(maximum))

const id = text(256)

// Ipc payloads are already encoded by the extension's own schemas and cross by structured
// clone, so the JSON codec passes them through untouched, bytes included. Encoded values must be
// JSON values or Uint8Arrays: the renderer drops undefined keys the way JSON would.
export const ExtensionPayload = Schema.declare((_: unknown): _ is unknown => true, { toCodecJson: () => undefined })

export const ExtensionErrorCode = Schema.Literals([
  // Calls into a main extension's Ipc.
  "unavailable",
  "method",
  "input",
  "output",
  "failed",
  // The extension manager.
  "notFound",
  "builtin",
  "reserved",
  "invalidArchive",
  "invalidManifest",
  "incompatiblePlatform",
  "incompatibleVersion",
  "invalidPath",
  "invalidModule",
  "tooLarge",
  "download",
  "url",
  // Capability grants and project authorization.
  "undeclared",
  "projectNotFound",
])

export type ExtensionErrorCode = typeof ExtensionErrorCode.Type

export const ExtensionFailure = Schema.Struct({ code: ExtensionErrorCode, message: Schema.optionalKey(Schema.String) })

export type ExtensionFailure = typeof ExtensionFailure.Type

// Window DIPs from the renderer, zoom applied. Background is RGBA with every channel 0-255; corners
// in that color mask the view's bottom edge to `radius`, redrawing the card's `border` ring along the arc.
const channel = Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 255 }))

const rgba = Schema.Tuple([channel, channel, channel, channel])

export const ExtensionLayout = Schema.Struct({
  visible: Schema.Boolean,
  bounds: Schema.optionalKey(
    Schema.Struct({ x: Schema.Finite, y: Schema.Finite, width: Schema.Finite, height: Schema.Finite }),
  ),
  clip: Schema.optionalKey(
    Schema.Struct({ x: Schema.Finite, y: Schema.Finite, width: Schema.Finite, height: Schema.Finite }),
  ),
  viewport: Schema.optionalKey(Schema.Struct({ width: Schema.Finite, height: Schema.Finite })),
  background: Schema.optionalKey(rgba),
  radius: Schema.optionalKey(Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 100 }))),
  border: Schema.optionalKey(
    Schema.Struct({ color: rgba, width: Schema.Finite.check(Schema.isBetween({ minimum: 0, maximum: 10 })) }),
  ),
  // The surface presenting the page. A layout carrying one takes the box from the extension pane until
  // that surface releases it, so two windows and a chat card cannot place the same view at once.
  presenter: Schema.optionalKey(text(256)),
})

export const ExtensionEndpoint = Schema.Struct({
  id: text(16_384),
  url: text(16_384),
  username: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(1_024))),
  password: Schema.optionalKey(Schema.String.check(Schema.isMaxLength(4_096))),
})

export type ExtensionEndpoint = typeof ExtensionEndpoint.Type

export const ExtensionInstalled = Schema.Struct({
  id: Schema.String,
  name: Schema.String,
  version: Schema.String,
  /** The installation identity project approvals are bound to. */
  installation: Schema.optionalKey(Schema.String),
  builtin: Schema.Boolean,
  enabled: Schema.Boolean,
  revision: Schema.optionalKey(Schema.String),
  error: Schema.optionalKey(Schema.String),
  /** What the extension declared it needs; the host decides whether each is granted. */
  permissions: Schema.optionalKey(Schema.Array(Schema.String)),
  /** The declared permissions a person has approved at application level. */
  grants: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Application-level permissions a person explicitly refused. */
  denials: Schema.optionalKey(Schema.Array(Schema.String)),
  /** Approved permissions by trusted project id. */
  projectGrants: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.String))),
  /** Explicitly refused permissions by trusted project id. */
  projectDenials: Schema.optionalKey(Schema.Record(Schema.String, Schema.Array(Schema.String))),
  /** Whether an installed archive may execute, and why it is blocked when it cannot. */
  isolation: Schema.optionalKey(Schema.Literals(["isolated", "blocked"])),
  isolationReason: Schema.optionalKey(Schema.String),
})

export const ExtensionProject = Schema.Struct({
  id: Schema.String,
  root: Schema.String,
  name: Schema.optionalKey(Schema.String),
})

export type ExtensionProject = typeof ExtensionProject.Type

export type ExtensionInstalled = typeof ExtensionInstalled.Type

export const ExtensionMenubarItem = Schema.Struct({
  menu: Schema.String,
  id: Schema.String,
  label: Schema.String,
  after: Schema.optionalKey(Schema.String),
  enabled: Schema.Boolean,
})

export type ExtensionMenubarItem = typeof ExtensionMenubarItem.Type

export const ExtensionRpcs = RpcGroup.make(
  Rpc.make("ExtensionCall", {
    payload: { ipc: id, method: id, input: Schema.optionalKey(ExtensionPayload) },
    success: ExtensionPayload,
    error: ExtensionFailure,
  }),
  Rpc.make("ExtensionSubscribe", {
    payload: { ipc: id },
    success: Schema.Struct({ available: Schema.Boolean, state: Schema.optionalKey(ExtensionPayload) }),
  }),
  Rpc.make("ExtensionEmbed", { payload: { id, layout: Schema.optionalKey(ExtensionLayout) } }),
  Rpc.make("ExtensionEmbedRelease", { payload: { id } }),
  Rpc.make("ExtensionCapture", { payload: { id }, success: Schema.NullOr(Transferable.Uint8Array) }),
  Rpc.make("ExtensionMenubarItem", { payload: { id } }),
  Rpc.make("ExtensionMenubarItems", { success: Schema.Array(ExtensionMenubarItem) }),
  Rpc.make("ExtensionConfigure", { payload: { servers: Schema.Array(ExtensionEndpoint) } }),
  Rpc.make("ExtensionList", { success: Schema.Array(ExtensionInstalled) }),
  Rpc.make("ExtensionEnable", { payload: { id }, error: ExtensionFailure }),
  Rpc.make("ExtensionDisable", { payload: { id }, error: ExtensionFailure }),
  Rpc.make("ExtensionReload", { payload: { id }, error: ExtensionFailure }),
  Rpc.make("ExtensionInstall", {
    payload: { source: Schema.Union([Transferable.Uint8Array, text(16_384)]) },
    error: ExtensionFailure,
  }),
  Rpc.make("ExtensionRemove", { payload: { id }, error: ExtensionFailure }),
  Rpc.make("ExtensionSource", { payload: { id }, success: Schema.String, error: ExtensionFailure }),
  Rpc.make("ExtensionGrant", {
    payload: {
      id,
      permissions: Schema.Array(Schema.String),
      /** The backend server whose project list confirms the scope; the desktop's own by default. */
      server: Schema.optionalKey(id),
      /** A project from that server, for a project-scoped approval. */
      project: Schema.optionalKey(id),
      decision: Schema.optionalKey(Schema.Literals(["grant", "deny"])),
    },
    success: Schema.Array(ExtensionInstalled),
    error: ExtensionFailure,
  }),
  Rpc.make("ExtensionRevoke", {
    payload: { id, permission: Schema.String, server: Schema.optionalKey(id), project: Schema.optionalKey(id) },
    success: Schema.Array(ExtensionInstalled),
    error: ExtensionFailure,
  }),
  // The projects a server's backend confirms; a person chooses one of these, never a free-typed id.
  Rpc.make("ExtensionProjects", {
    payload: { server: id },
    success: Schema.Array(ExtensionProject),
  }),
  // Binds a window to a confirmed project, so its invocations are authorized for that project alone.
  Rpc.make("ExtensionBindProject", {
    payload: { server: id, projectID: id, sessionID: Schema.optionalKey(id) },
    success: Schema.Struct({ project: Schema.optionalKey(Schema.Struct({ id: Schema.String, root: Schema.String })) }),
  }),
  Rpc.make("ExtensionBoundProject", {
    success: Schema.Struct({ project: Schema.optionalKey(Schema.Struct({ id: Schema.String, root: Schema.String })) }),
  }),
)
