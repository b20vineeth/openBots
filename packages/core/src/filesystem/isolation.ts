export * as FilesystemIsolation from "./isolation.js"

import { Effect, Schema } from "effect"
import { MacosVmDriver } from "./macos-vm.js"
import { WindowsSandboxDriver } from "./windows-driver.js"

/**
 * How filesystem confinement for arbitrary child processes is provided. Application path checks
 * cannot contain a process that calls native filesystem APIs itself, so a spawn that needs
 * confinement is only permitted when a driver here verifies one.
 */
export type Driver = "none" | "windows-appcontainer" | "macos-vm"

export interface Capabilities {
  readonly filesystem: true
  readonly memoryLimit: boolean
  readonly activeProcessLimit: boolean
  readonly timeout: boolean
  readonly cancellation: boolean
  readonly treeTermination: boolean
  /** Whether the driver itself launches a PTY inside its confinement, rather than one command. */
  readonly terminal: boolean
  /** Whether the driver hosts a long-running bidirectional process (MCP stdio, plugin, job). */
  readonly streaming: boolean
  /** Whether the driver denies network access to the workload by construction. */
  readonly networkDeny: boolean
  readonly cpuRate: false
  /** Whether the driver can enforce per-destination network policy, not just denial. */
  readonly networkDestination: boolean
}

export type Status =
  | {
      readonly platform: NodeJS.Platform
      readonly driver: Driver
      readonly enforced: true
      readonly verifiedAt: number
      readonly launcherPath: string
      readonly launcherVersion: string
      readonly protocolVersion: number
      readonly capabilities: Capabilities
      readonly unsupported: readonly string[]
    }
  | {
      readonly platform: NodeJS.Platform
      readonly driver: Driver
      readonly enforced: false
      readonly reason: string
    }

/** Raised when an operation needs kernel confinement this build cannot provide. */
export class Unsupported extends Schema.TaggedError<Unsupported>()("FilesystemIsolation.Unsupported", {
  platform: Schema.String,
  reason: Schema.String,
}) {
  override get message() {
    return `Filesystem confinement is unavailable on ${this.platform}: ${this.reason}`
  }
}

/**
 * Reports what this build can actually enforce. On Windows it reports enforcement only after
 * `verify()` has confirmed the packaged launcher's hash, protocol, and a real allow/deny
 * self-test. Everywhere else, and before verification, it reports `enforced: false`, because
 * treating an executable's presence as isolation is the failure this module exists to prevent.
 */
export function probe(): Status {
  if (process.platform === "win32") {
    const verified = WindowsSandboxDriver.current()
    if (!verified)
      return {
        platform: "win32",
        driver: "none",
        enforced: false,
        reason: `the AppContainer launcher is not verified: ${WindowsSandboxDriver.reason()}`,
      }
    return {
      platform: "win32",
      driver: "windows-appcontainer",
      enforced: true,
      verifiedAt: verified.verifiedAt,
      launcherPath: verified.launcherPath,
      launcherVersion: verified.version,
      protocolVersion: verified.protocolVersion,
      capabilities: verified.capabilities,
      unsupported: ["cpuRate", "networkDestination"],
    }
  }
  if (process.platform === "darwin") {
    const verified = MacosVmDriver.current()
    if (!verified)
      return {
        platform: "darwin",
        driver: "none",
        enforced: false,
        reason: `the macOS guest helper is not verified: ${MacosVmDriver.reason()}`,
      }
    return {
      platform: "darwin",
      driver: "macos-vm",
      enforced: true,
      verifiedAt: verified.verifiedAt,
      launcherPath: verified.helperPath,
      launcherVersion: verified.version,
      protocolVersion: verified.protocolVersion,
      capabilities: verified.capabilities,
      unsupported: ["cpuRate", "networkDestination"],
    }
  }
  return {
    platform: process.platform,
    driver: "none",
    enforced: false,
    reason: "no supported filesystem confinement mechanism is implemented for this platform",
  }
}

/** The platform-neutral result of verifying whatever driver this host uses. */
export type Verification =
  | {
      readonly enforced: true
      readonly artifactPath: string
      readonly version: string
      readonly protocolVersion: number
    }
  | { readonly enforced: false; readonly reason: string }

/**
 * Verifies the packaged driver for this platform and records the result for `probe()`. macOS
 * verification additionally pins the guest image and requires the guest to observe cgroup
 * enforcement before any capability is reported.
 */
export async function verify(options?: {
  readonly launcherPath?: string
  readonly policyKey?: string
}): Promise<Verification> {
  if (process.platform === "darwin") {
    const verified = await MacosVmDriver.verify({
      ...(options?.launcherPath ? { helperPath: options.launcherPath } : {}),
      ...(options?.policyKey ? { policyKey: options.policyKey } : {}),
    })
    if (!verified.enforced) return verified
    return {
      enforced: true,
      artifactPath: verified.helperPath,
      version: verified.version,
      protocolVersion: verified.protocolVersion,
    }
  }
  const verified = await WindowsSandboxDriver.verify(options)
  if (!verified.enforced) return verified
  return {
    enforced: true,
    artifactPath: verified.launcherPath,
    version: verified.version,
    protocolVersion: verified.protocolVersion,
  }
}

/** Fails closed for an operation that requires verified confinement. */
export const require: Effect.Effect<Status & { readonly enforced: true }, Unsupported> = Effect.suspend(() => {
  const status = probe()
  if (status.enforced) return Effect.succeed(status)
  return Effect.fail(new Unsupported({ platform: status.platform, reason: status.reason }))
})
