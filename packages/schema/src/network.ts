export * as Network from "./network.js"

import { Schema } from "effect"

/**
 * What a project lets a sandboxed workload reach. A project that says nothing gets `deny-all`, which
 * is the only mode every verified driver can enforce; `allow-approved` is a destination policy and
 * is refused until a driver can enforce destinations, rather than degraded to a proxy or a hope.
 */
export const Mode = Schema.Literals([
  /** No network at all: not loopback, not private ranges, not DNS. */
  "deny-all",
  /** Only the destinations below, by host and port. */
  "allow-approved",
  /** The selected driver cannot enforce what the project asked for. */
  "unavailable",
]).annotate({ identifier: "Network.Mode" })
export type Mode = typeof Mode.Type

export const Protocol = Schema.Literals(["tcp", "udp"]).annotate({ identifier: "Network.Protocol" })
export type Protocol = typeof Protocol.Type

/**
 * One authorized destination. A hostname is recorded with the IP it resolved to, because a hostname
 * alone is not enforceable: DNS can return a different address, a redirect can leave the list, and a
 * direct-IP connection never asks the name server at all.
 */
export const Destination = Schema.Struct({
  host: Schema.String,
  address: Schema.optional(Schema.String),
  port: Schema.Int,
  protocol: Protocol,
}).annotate({ identifier: "Network.Destination" })
export type Destination = typeof Destination.Type

export const Policy = Schema.Struct({
  mode: Mode,
  destinations: Schema.Array(Destination),
}).annotate({ identifier: "Network.Policy" })
export type Policy = typeof Policy.Type

/** A project that never configured network access reaches nothing. */
export const PolicyDefault: Policy = { mode: "deny-all", destinations: [] }
