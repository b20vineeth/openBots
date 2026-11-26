export * as SandboxDriver from "./driver.js"

import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"
import { FilesystemIsolation } from "../filesystem/isolation.js"

/** Whether this host can enforce one kind of operating-system isolation. */
export const Support = Schema.Literals(["supported", "unavailable"]).annotate({ identifier: "Sandbox.Support" })
export type Support = typeof Support.Type

export const Probe = Schema.Struct({
  platform: Schema.String,
  filesystem: Support,
  process: Support,
  network: Support,
  /** Whether the driver itself can host a long-running process (a plugin, MCP server or job). */
  streaming: Support,
}).annotate({ identifier: "Sandbox.Probe" })
export type Probe = typeof Probe.Type

/**
 * The seam OB-40C and OB-40D implement. A driver reports what it can actually enforce; it never
 * prepares, executes, or cleans up anything yet, because OB-40B ships the policy layer alone.
 */
export interface Interface {
  readonly probe: () => Effect.Effect<Probe>
}

export class Service extends Context.Service<Service, Interface>()("@openbots/SandboxDriver") {}

/**
 * Answers from the verified filesystem driver. Confinement is "supported" only when
 * `FilesystemIsolation` has a verified driver, so policy refusals that depend on isolation stay in
 * place until verification succeeds. AppContainer has no destination allowlist, so network stays
 * unavailable regardless of verification.
 */
export function probe(): Probe {
  const status = FilesystemIsolation.probe()
  return {
    platform: process.platform,
    filesystem: status.enforced ? "supported" : "unavailable",
    process: status.enforced && status.capabilities.treeTermination ? "supported" : "unavailable",
    network: "unavailable",
    streaming: status.enforced && status.capabilities.streaming ? "supported" : "unavailable",
  }
}

const layer = Layer.succeed(
  Service,
  Service.of({
    probe: () => Effect.sync(probe),
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [] })
