export * as ModelRouting from "./model-routing.js"

import { Schema } from "effect"
import { Model } from "./model.js"
import { Provider } from "./provider.js"
import { optional } from "./schema.js"

/**
 * How a model is chosen for a request.
 *
 * `automatic` ranks every eligible candidate. `preferred` uses the configured reference when it is
 * eligible and otherwise ranks the remaining candidates. `fixed` never switches: an ineligible
 * reference fails the request instead of silently spending someone else's tokens.
 */
export const Mode = Schema.Literals(["automatic", "preferred", "fixed"])
export type Mode = typeof Mode.Type

export const Reason = Schema.Literals(["fixed", "preferred", "preferred_fallback", "ranked"])
export type Reason = typeof Reason.Type

/** Routing inputs taken from the task, the project policy, and the user's preferences. */
export const Policy = Schema.Struct({
  mode: Mode,
  preferred: Model.Ref.pipe(optional),
  /** When set, only these providers are eligible. This is also how a local-only boundary is expressed. */
  allowProviders: Schema.Array(Provider.ID).pipe(optional),
  denyProviders: Schema.Array(Provider.ID).pipe(optional),
  denyModels: Schema.Array(Model.Ref).pipe(optional),
  /** The task needs tool calling. */
  requireTools: Schema.Boolean.pipe(optional),
  /** Input modalities the task carries, for example `["image"]` or `["pdf"]`. */
  requireInput: Schema.Array(Schema.String).pipe(optional),
  minContext: Schema.Int.pipe(optional),
  /** Ceiling for the cheapest input price of a candidate, in dollars per million tokens. */
  maxInputCostPerMillionTokens: Schema.Finite.pipe(optional),
}).annotate({ identifier: "ModelRouting.Policy" })
export type Policy = typeof Policy.Type

export const RejectionCode = Schema.Literals([
  "disabled",
  "missing_tools",
  "missing_input",
  "context_too_small",
  "provider_not_allowed",
  "provider_denied",
  "model_denied",
  "circuit_open",
  "over_budget",
  "fixed_unavailable",
  "preferred_missing",
])
export type RejectionCode = typeof RejectionCode.Type

export const Rejection = Schema.Struct({ model: Model.Ref, code: RejectionCode }).annotate({
  identifier: "ModelRouting.Rejection",
})
export type Rejection = typeof Rejection.Type

export const Decision = Schema.Struct({
  selection: Model.Ref,
  mode: Mode,
  reason: Reason,
  rejected: Schema.Array(Rejection),
}).annotate({ identifier: "ModelRouting.Decision" })
export type Decision = typeof Decision.Type
