export * as Capability from "./capability.js"

import { Schema } from "effect"
import { optional } from "./schema.js"

export const ID = Schema.String.pipe(Schema.brand("Capability.ID"), Schema.annotate({ identifier: "Capability.ID" }))
export type ID = typeof ID.Type

/**
 * What a capability can do for the model. Executable kinds resolve to a Tool.Service entry through `target`;
 * instructional kinds are loaded as text through their own service and never executed here.
 */
export const Kind = Schema.Literals(["tool", "skill", "agent", "mcp-resource", "manual", "operation"]).annotate({
  identifier: "Capability.Kind",
})
export type Kind = typeof Kind.Type

/** Where a capability came from, so colliding names stay attributable without a second registry. */
export const SourceType = Schema.Literals(["registry", "mcp", "skill", "openapi", "utcp", "agent"]).annotate({
  identifier: "Capability.SourceType",
})
export type SourceType = typeof SourceType.Type

export interface Source extends Schema.Schema.Type<typeof Source> {}
export const Source = Schema.Struct({
  type: SourceType,
  /** Stable source identity: the MCP server name, the skill origin, or the registry label. */
  identifier: Schema.String,
}).annotate({ identifier: "Capability.Source" })

export const PermissionState = Schema.Literals(["allow", "ask", "deny"]).annotate({
  identifier: "Capability.PermissionState",
})
export type PermissionState = typeof PermissionState.Type

/**
 * The ruleset verdict discovery observed. It never replaces execution-time authorization: an `ask`
 * capability still has to be approved when it runs.
 */
export interface Permission extends Schema.Schema.Type<typeof Permission> {}
export const Permission = Schema.Struct({
  action: Schema.String,
  resource: Schema.String,
  state: PermissionState,
}).annotate({ identifier: "Capability.Permission" })

export const Availability = Schema.Literals(["available", "unavailable"]).annotate({
  identifier: "Capability.Availability",
})
export type Availability = typeof Availability.Type

/** Which session scope can see the capability. */
export const Scope = Schema.Literals(["location", "project", "workspace"]).annotate({
  identifier: "Capability.Scope",
})
export type Scope = typeof Scope.Type

/** Ranking inputs for later selection work; this phase records them without ranking on them. */
export interface Ranking extends Schema.Schema.Type<typeof Ranking> {}
export const Ranking = Schema.Struct({
  pinned: optional(Schema.Boolean),
  codemode: optional(Schema.Boolean),
  autoinvoke: optional(Schema.Boolean),
}).annotate({ identifier: "Capability.Ranking" })

/** Where the capability was found. Paths and server names are not credentials. */
export interface Provenance extends Schema.Schema.Type<typeof Provenance> {}
export const Provenance = Schema.Struct({
  path: optional(Schema.String),
  server: optional(Schema.String),
  tool: optional(Schema.String),
}).annotate({ identifier: "Capability.Provenance" })

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  /** Kind-qualified identity: `tool:<effective name>` or `skill:<skill id>`. */
  id: ID,
  kind: Kind,
  name: Schema.String,
  description: Schema.String,
  source: Source,
  namespace: optional(Schema.String),
  scope: Scope,
  permission: Permission,
  availability: Availability,
  /**
   * Why an available-by-policy capability still cannot run: its connection dropped, for example.
   * Present only when `availability` is `unavailable`. Never carries configuration or credentials.
   */
  unavailableReason: optional(Schema.String),
  /** The capability's instructions can be loaded, as with a skill. */
  loadable: Schema.Boolean,
  /** The capability can be executed through Tool.Service. */
  executable: Schema.Boolean,
  /** The Tool.Service name that executes an executable capability. */
  target: optional(Schema.String),
  revision: Schema.String,
  /** JSON Schema of the capability input, when the source exposes one. */
  input: optional(Schema.Unknown),
  /** JSON Schema of the capability output, when the source exposes one. */
  output: optional(Schema.Unknown),
  ranking: optional(Ranking),
  provenance: Provenance,
}).annotate({ identifier: "Capability.Info" })

export const SourceState = Schema.Literals(["ready", "pending", "disabled", "unavailable"]).annotate({
  identifier: "Capability.SourceState",
})
export type SourceState = typeof SourceState.Type

/** Health of one capability source at projection time; a disconnected server keeps its entry here. */
export interface SourceStatus extends Schema.Schema.Type<typeof SourceStatus> {}
export const SourceStatus = Schema.Struct({
  type: SourceType,
  identifier: Schema.String,
  state: SourceState,
  revision: Schema.String,
  capabilities: Schema.Number,
}).annotate({ identifier: "Capability.SourceStatus" })

/** One ranked capability; `score` is comparable only within its own selection. */
export interface Candidate extends Schema.Schema.Type<typeof Candidate> {}
export const Candidate = Schema.Struct({
  id: ID,
  kind: Kind,
  name: Schema.String,
  score: Schema.Number,
  /** Concise evidence for the ranking, drawn from capability metadata and the task terms. */
  reason: Schema.String,
  permission: PermissionState,
  availability: Availability,
  executable: Schema.Boolean,
  loadable: Schema.Boolean,
}).annotate({ identifier: "Capability.Candidate" })

/**
 * A task term no capability answered. `source` is present only when a configured source for that term
 * is not ready, which is what separates a disconnected integration from a missing one.
 */
export interface Missing extends Schema.Schema.Type<typeof Missing> {}
export const Missing = Schema.Struct({
  term: Schema.String,
  source: optional(
    Schema.Struct({
      type: SourceType,
      identifier: Schema.String,
      state: SourceState,
    }),
  ),
  /** The closest ranked capability, when the request can be approximated. */
  alternative: optional(Schema.String),
}).annotate({ identifier: "Capability.Missing" })

/** A deterministic, permission-aware shortlist for one task; discovery only, never execution. */
export interface Selection extends Schema.Schema.Type<typeof Selection> {}
export const Selection = Schema.Struct({
  task: optional(Schema.String),
  /** Task vocabulary the selection ran with: the request's own terms plus their category expansions. */
  intent: Schema.Array(Schema.String),
  candidates: Schema.Array(Candidate),
  missing: Schema.Array(Missing),
  /** Estimated token budget the shortlist was fitted to. */
  budget: Schema.Number,
}).annotate({ identifier: "Capability.Selection" })

export interface Catalog extends Schema.Schema.Type<typeof Catalog> {}
export const Catalog = Schema.Struct({
  capabilities: Schema.Array(Info),
  sources: Schema.Array(SourceStatus),
}).annotate({ identifier: "Capability.Catalog" })
