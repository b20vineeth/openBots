export * as SandboxHealth from "./health.js"

import { FilesystemIsolation } from "../filesystem/isolation.js"

/**
 * What the application is allowed to claim about confinement at startup.
 *
 * `verified` is the only state that permits agent-controlled execution. `degraded` means a driver
 * loaded but is missing a mandatory capability, which is a refusal like any other: a partial sandbox
 * is not a sandbox, and reporting it as ready is the failure this module exists to prevent.
 */
export type State = "verified" | "unavailable" | "unsupported" | "degraded"

export interface Record {
  readonly state: State
  readonly platform: NodeJS.Platform
  readonly arch: string
  readonly driver: FilesystemIsolation.Driver
  readonly launcherVersion?: string
  readonly launcherPath?: string
  readonly protocolVersion?: number
  readonly capabilities?: FilesystemIsolation.Capabilities
  /** Mandatory capabilities the driver did not report, in a stable order. */
  readonly failed: ReadonlyArray<string>
  readonly verifiedAt: number
  readonly reason?: string
}

/** Every capability a sandboxed command needs; a missing one blocks execution. */
const mandatory = [
  "filesystem",
  "memoryLimit",
  "activeProcessLimit",
  "timeout",
  "cancellation",
  "treeTermination",
  "networkDeny",
] as const

let latest: Record | undefined

/**
 * Verifies the packaged driver and records what it can actually enforce. The result is cached by the
 * driver's own artifact identity (path, hash, version, protocol, image), so replacing any of those
 * invalidates it, while a project's policy revision does not - a policy never changes what the
 * driver can do.
 */
export async function verify(options: { readonly launcherPath?: string; readonly policyKey?: string } = {}) {
  const verification = await FilesystemIsolation.verify(options)
  if (!verification.enforced) {
    latest = {
      state: process.platform === "win32" || process.platform === "darwin" ? "unavailable" : "unsupported",
      platform: process.platform,
      arch: process.arch,
      driver: "none",
      failed: [...mandatory],
      verifiedAt: Date.now(),
      reason: verification.reason,
    }
    return latest
  }
  const status = FilesystemIsolation.probe()
  latest = status.enforced ? record(status) : unavailable(status)
  return latest
}

export function current(): Record | undefined {
  return latest
}

/** The only question a launcher asks: may an agent process run right now? */
export function ready() {
  return latest?.state === "verified"
}

export function reset() {
  latest = undefined
}

function record(status: Extract<FilesystemIsolation.Status, { enforced: true }>): Record {
  const failed = mandatory.filter((capability) => !status.capabilities[capability])
  return {
    state: failed.length === 0 ? "verified" : "degraded",
    platform: status.platform,
    arch: process.arch,
    driver: status.driver,
    launcherVersion: status.launcherVersion,
    launcherPath: status.launcherPath,
    protocolVersion: status.protocolVersion,
    capabilities: status.capabilities,
    failed,
    verifiedAt: status.verifiedAt,
    ...(failed.length === 0 ? {} : { reason: `missing mandatory capabilities: ${failed.join(", ")}` }),
  }
}

function unavailable(status: Extract<FilesystemIsolation.Status, { enforced: false }>): Record {
  return {
    state: status.driver === "none" && status.platform !== "win32" && status.platform !== "darwin" ? "unsupported" : "unavailable",
    platform: status.platform,
    arch: process.arch,
    driver: status.driver,
    failed: [...mandatory],
    verifiedAt: Date.now(),
    reason: status.reason,
  }
}
