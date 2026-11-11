export * as Agent from "./agent.js"

import { Schema } from "effect"
import { ephemeral, inventory } from "./event.js"
import { optional } from "./schema.js"
import { Model } from "./model.js"
import { ModelRouting } from "./model-routing.js"
import { Permission } from "./permission.js"
import { Provider } from "./provider.js"
import { PositiveInt, statics } from "./schema.js"

const Updated = ephemeral({ type: "agent.updated", schema: {} })

export const ID = Schema.String.pipe(Schema.brand("Agent.ID"), Schema.annotate({ identifier: "Agent.ID" }))
export type ID = typeof ID.Type

export const Name = Schema.String.pipe(Schema.brand("Agent.Name"))
export type Name = typeof Name.Type

export const Color = Schema.String.annotate({ identifier: "Agent.Color" })
export type Color = typeof Color.Type

/** What a specialist may hand to another agent, and how deep that chain may go. */
export const Delegation = Schema.Struct({
  maxDepth: PositiveInt.pipe(optional),
  /** Delegation targets; an empty list forbids delegation entirely. Absent means unrestricted. */
  allow: Schema.Array(Schema.String).pipe(optional),
  auto: Schema.Boolean.pipe(optional),
}).annotate({ identifier: "Agent.Delegation" })
export type Delegation = typeof Delegation.Type

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  id: ID,
  name: Name,
  model: Model.Ref.pipe(optional),
  /** When set, the agent's model is chosen by routing instead of a fixed reference. */
  routing: ModelRouting.Policy.pipe(optional),
  request: Provider.Request,
  system: Schema.String.pipe(optional),
  description: Schema.String.pipe(optional),
  mode: Schema.Literals(["subagent", "primary", "all"]),
  hidden: Schema.Boolean,
  color: Color.pipe(optional),
  steps: PositiveInt.pipe(optional),
  permissions: Permission.Ruleset,
  /** Icon name from the UI catalog, shown in Agent Management. */
  icon: Schema.String.pipe(optional),
  /** Task categories this agent is meant to handle; automatic selection ranks them. */
  capabilities: Schema.Array(Schema.String).pipe(optional),
  /** Recommended tools. These are metadata, not grants: the tool registry and permissions decide. */
  tools: Schema.Array(Schema.String).pipe(optional),
  skills: Schema.Array(Schema.String).pipe(optional),
  delegation: Delegation.pipe(optional),
})
  .annotate({ identifier: "Agent.Info" })
  .pipe(
    statics(() => ({
      default: (id: ID) =>
        ({
          id,
          name: Name.make(id),
          request: { settings: {}, headers: {}, body: {} },
          mode: "primary",
          hidden: false,
          permissions: [
            { action: "*", resource: "*", effect: "allow" },
            { action: "read", resource: "*.env", effect: "ask" },
            { action: "read", resource: "*.env.*", effect: "ask" },
            { action: "read", resource: "*.env.example", effect: "allow" },
          ],
        }) satisfies Info,
    })),
  )

/**
 * Where an agent definition came from. Only `config` agents are authored by Agent Management;
 * built-in and Markdown agents are read-only here so an edit cannot silently shadow them.
 */
export const Origin = Schema.Struct({
  kind: Schema.Literals(["builtin", "config", "markdown", "external"]),
  scope: Schema.Literals(["global", "project"]).pipe(optional),
  /** The configuration or Markdown file that declared the agent, when there is one. */
  path: Schema.String.pipe(optional),
}).annotate({ identifier: "Agent.Origin" })
export type Origin = typeof Origin.Type

/** One Agent Management row: the registered agent plus where it came from and what may change it. */
export const Managed = Schema.Struct({
  id: ID,
  name: Name,
  description: Schema.String.pipe(optional),
  mode: Schema.Literals(["subagent", "primary", "all"]),
  hidden: Schema.Boolean,
  enabled: Schema.Boolean,
  origin: Origin,
  editable: Schema.Boolean,
  deletable: Schema.Boolean,
  duplicateable: Schema.Boolean,
  /** Hash of the configuration document the last load read, required for a later write. */
  revision: Schema.String.pipe(optional),
  model: Model.Ref.pipe(optional),
  routing: ModelRouting.Policy.pipe(optional),
  system: Schema.String.pipe(optional),
  steps: PositiveInt.pipe(optional),
  color: Color.pipe(optional),
  icon: Schema.String.pipe(optional),
  capabilities: Schema.Array(Schema.String).pipe(optional),
  tools: Schema.Array(Schema.String).pipe(optional),
  skills: Schema.Array(Schema.String).pipe(optional),
  delegation: Delegation.pipe(optional),
  /** A runtime-critical built-in that cannot be disabled. */
  protected: Schema.Boolean,
  /** True when a configuration document overrides this built-in's defaults. */
  overridden: Schema.Boolean,
  /** The newest session this agent ran, for the list's last-execution column. */
  last: Schema.Struct({
    at: Schema.Number,
    outcome: Schema.Literals(["succeeded", "failed", "interrupted"]).pipe(optional),
  }).pipe(optional),
  permissions: Permission.Ruleset,
}).annotate({ identifier: "Agent.Managed" })
export type Managed = typeof Managed.Type

export const Event = {
  Updated,
  Definitions: inventory(Updated),
}
