export * as SandboxDriver from "./driver.js"

import { makeGlobalNode } from "@openbots/util/effect/app-node"
import type { Sandbox } from "@openbots/schema/sandbox"
import { Context, Effect, Layer, Schema } from "effect"
import { FilesystemIsolation } from "../filesystem/isolation.js"
import { SandboxStream } from "../process/sandbox-stream.js"
import { SandboxExecution } from "./execution.js"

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
 * What a driver can actually enforce, and the one way to use it. `probe` answers whether this host
 * may confine something; `open` starts a long-running process inside that confinement and nothing
 * else. A driver that cannot host one fails `open` instead of degrading to an ordinary spawn, so a
 * caller never has to guard against an unconfined fallback.
 */
export interface Interface {
  readonly probe: () => Effect.Effect<Probe>
  /** Opens a confined long-running process, or fails when no verified driver can host it. */
  readonly open: (input: StreamInput) => Effect.Effect<SandboxStream.Session, Unavailable>
}

/** Which project and capabilities own the session, so revocation can terminate it. */
export type StreamInput = Omit<SandboxStream.OpenInput, "launcherPath"> & {
  readonly projectID: string
  readonly sessionID: string
  readonly capabilities: ReadonlyArray<Sandbox.Capability>
}

/** No verified driver on this host can host a long-running confined process. */
export class Unavailable extends Schema.TaggedError<Unavailable>()("SandboxDriver.Unavailable", {
  reason: Schema.String,
}) {
  override get message() {
    return `No verified driver can host a long-running confined process: ${this.reason}`
  }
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
    open: (input) =>
      Effect.suspend(() => {
        const status = FilesystemIsolation.probe()
        if (!status.enforced) return Effect.fail(new Unavailable({ reason: status.reason }))
        // A verified one-shot driver is not enough: hosting a worker needs the capability the
        // launcher proved in its own streaming self-test.
        if (!status.capabilities.streaming)
          return Effect.fail(
            new Unavailable({ reason: "the verified driver cannot host a long-running process" }),
          )
        const session = SandboxStream.open({
          launcherPath: status.launcherPath,
          request: input.request,
          ...(input.startupTimeoutMs === undefined ? {} : { startupTimeoutMs: input.startupTimeoutMs }),
          ...(input.maxOutputBytes === undefined ? {} : { maxOutputBytes: input.maxOutputBytes }),
          ...(input.onOutput === undefined ? {} : { onOutput: input.onOutput }),
        })
        // Ownership is registered with the execution registry, so revoking a capability terminates
        // the worker instead of leaving an approved process running under permissions it lost.
        const release = SandboxExecution.register({
          projectID: input.projectID,
          sessionID: input.sessionID,
          capabilities: input.capabilities,
          terminate: () => session.cancel("REVOKED"),
        })
        void session.exited.then(release, release)
        return Effect.succeed(session)
      }),
  }),
)

export const node = makeGlobalNode({ service: Service, layer, deps: [] })
