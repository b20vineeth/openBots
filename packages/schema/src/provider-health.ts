export * as ProviderHealth from "./provider-health.js"

import { Schema } from "effect"
import { Provider } from "./provider.js"

/**
 * `configured` means the provider has a usable definition but no probe verified it.
 * `unknown` means the probe could not make a determination. Only `available` means a
 * lightweight authenticated request succeeded.
 */
export const Status = Schema.Literals([
  "configured",
  "available",
  "unavailable",
  "authentication_required",
  "unknown",
]).annotate({ identifier: "ProviderHealth.Status" })
export type Status = typeof Status.Type

export interface Info extends Schema.Schema.Type<typeof Info> {}
export const Info = Schema.Struct({
  providerID: Provider.ID,
  status: Status,
  /** Epoch milliseconds of the last probe, absent when the status came from configuration only. */
  checkedAt: Schema.optional(Schema.Finite),
  /** A safe, human-readable result. It never contains credentials or response bodies. */
  message: Schema.optional(Schema.String),
  latencyMs: Schema.optional(Schema.Finite),
  /** Whether this result was verified by a live probe. */
  verified: Schema.Boolean,
}).annotate({ identifier: "ProviderHealth.Info" })
