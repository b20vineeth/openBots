export * as FilesystemIsolation from "./isolation.js"

import { Effect, Schema } from "effect"

/**
 * How filesystem confinement for arbitrary child processes is provided. Application path checks
 * cannot contain a process that calls native filesystem APIs itself, so a spawn that needs
 * confinement is only permitted when a driver here verifies one.
 */
export type Driver = "none" | "windows-restricted-token" | "macos-app-sandbox"

export type Status =
  | { readonly platform: NodeJS.Platform; readonly driver: Driver; readonly enforced: true }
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
 * Reports what this build can actually enforce. It reports `enforced: false` wherever no verified
 * mechanism is shipped, because the alternative — treating a path-checking wrapper as process
 * isolation — is the failure this package exists to prevent.
 *
 * Windows: a restricted-token or AppContainer launcher needs either native code or administrator
 * rights to create a token with restricting SIDs. Job Objects limit lifetime and resources, not
 * filesystem reach, so they are not isolation.
 *
 * macOS: `sandbox-exec` is deprecated and no signed sandbox profile is verified in this build.
 */
export function probe(): Status {
  if (process.platform === "win32")
    return {
      platform: "win32",
      driver: "none",
      enforced: false,
      reason:
        "no restricted-token or AppContainer launcher is shipped, and creating one needs native code or administrator rights",
    }
  if (process.platform === "darwin")
    return {
      platform: "darwin",
      driver: "none",
      enforced: false,
      reason: "sandbox-exec is deprecated and no signed sandbox profile is verified in this build",
    }
  return {
    platform: process.platform,
    driver: "none",
    enforced: false,
    reason: "no supported filesystem confinement mechanism is implemented for this platform",
  }
}

/** Fails closed for an operation that requires verified confinement. */
export const require: Effect.Effect<Status, Unsupported> = Effect.suspend(() => {
  const status = probe()
  if (status.enforced) return Effect.succeed(status)
  return Effect.fail(new Unsupported({ platform: status.platform, reason: status.reason }))
})
