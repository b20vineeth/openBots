export * as SandboxDriver from "./driver.js"

import { makeGlobalNode } from "@openbots/util/effect/app-node"
import { Context, Effect, Layer, Schema } from "effect"

/** Whether this host can enforce one kind of operating-system isolation. */
export const Support = Schema.Literals(["supported", "unavailable"]).annotate({ identifier: "Sandbox.Support" })
export type Support = typeof Support.Type

export const Probe = Schema.Struct({
  platform: Schema.String,
  filesystem: Support,
  process: Support,
  network: Support,
}).annotate({ identifier: "Sandbox.Probe" })
export type Probe = typeof Probe.Type

/**
 * The seam OB-40C and OB-40D implement. A driver reports what it can actually enforce; it never
 * prepares, executes, or cleans up anything yet, because OB-40B ships the policy layer alone.
 */
export interface Interface {
  readonly probe: () => Effect.Effect<Probe>
}

export class Service extends Context.Service<Service, Interface>()("@opencode/SandboxDriver") {}

/**
 * OB-40B has no operating-system isolation mechanism, so every answer is "unavailable". Reporting
 * support without enforcement would let an isolation-dependent capability run unprotected, which is
 * worse than refusing it: a denial the user can see is recoverable, a false pass is not.
 */
const layer = Layer.succeed(
  Service,
  Service.of({
    probe: () =>
      Effect.succeed({
        platform: process.platform,
        filesystem: "unavailable" as const,
        process: "unavailable" as const,
        network: "unavailable" as const,
      }),
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [] })
