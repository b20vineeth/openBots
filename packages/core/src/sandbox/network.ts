export * as SandboxNetwork from "./network.js"

import type { Network } from "@openbots/schema/network"
import type { FilesystemIsolation } from "../filesystem/isolation.js"

/**
 * Admits or refuses one workload's network policy. The decision is reported per execution and never
 * weakened to keep a command running: when the selected driver cannot enforce what the project asked
 * for, the answer is a refusal with a reason, and the caller must not launch.
 *
 * `deny-all` is enforceable only by a driver that reports `networkDeny`, and `allow-approved` only by
 * one that reports `networkDestination`. No driver in this build reports the latter, so an
 * allowlist is refused rather than approximated by a proxy, a hosts file, or PATH filtering.
 */

export type Admission =
  | { readonly effect: "deny-all" }
  | { readonly effect: "allow-approved"; readonly destinations: ReadonlyArray<Network.Destination> }
  | { readonly effect: "deny"; readonly reason: string; readonly message: string }

export function admit(input: {
  readonly policy: Network.Policy
  readonly status: FilesystemIsolation.Status
}): Admission {
  if (input.policy.mode === "unavailable")
    return refuse(
      "network_unavailable",
      "The project's network policy is unavailable, so the workload is refused rather than run with network access.",
    )

  if (input.policy.mode === "allow-approved") {
    if (!input.status.enforced || !input.status.capabilities.networkDestination)
      return refuse(
        "network_destination_unsupported",
        "No verified driver can enforce destination-level network policy, so an approved-destination policy is refused rather than run with unrestricted network access.",
      )
    if (input.policy.destinations.length === 0)
      return refuse(
        "network_destination_empty",
        "The approved-destination policy names no destination, so nothing would be authorized.",
      )
    return { effect: "allow-approved", destinations: input.policy.destinations }
  }

  if (!input.status.enforced || !input.status.capabilities.networkDeny)
    return refuse(
      "network_deny_unsupported",
      "No verified driver can deny network access, so the workload is refused rather than run with network access.",
    )
  return { effect: "deny-all" }
}

function refuse(reason: string, message: string): Admission {
  return { effect: "deny", reason, message }
}
