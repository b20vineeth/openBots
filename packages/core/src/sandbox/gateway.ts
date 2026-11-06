export * as SandboxGateway from "./gateway.js"

import type { Sandbox } from "@openbots/schema/sandbox"
import type { FilesystemIsolation } from "../filesystem/isolation.js"
import { SandboxLaunch } from "./launch.js"

/**
 * The one place an agent-controlled process is admitted. Both the shell tool and a terminal request
 * pass through here, so "may this run, and under what confinement" is answered once instead of at
 * each call site. A refusal never becomes an unconfined spawn: the alternatives are a confined
 * execution or no execution.
 *
 * Default-on confinement for agent shell execution is NOT enabled by this module yet: switching
 * admission from "the project owns shell execution" to "the session is an agent" changed the output
 * of confined commands and hung two shell integration cases, so it stays behind the evidence
 * recorded in `docs/security/ob40t/README.md` until that is fixed.
 */

export type Admission = SandboxLaunch.Plan

export interface ShellInput {
  readonly policy: Sandbox.Policy
  readonly granted: ReadonlyArray<Sandbox.Capability>
  readonly status: FilesystemIsolation.Status
  readonly projectDirectory: string
  readonly workingDirectory: string
}

/** Admits or refuses one shell execution against the project policy and the verified driver. */
export function shell(input: ShellInput): Admission {
  return SandboxLaunch.plan({
    policy: input.policy,
    granted: input.granted,
    enforced: input.status.enforced,
    projectDirectory: input.projectDirectory,
    workingDirectory: input.workingDirectory,
  })
}

export type TerminalAdmission =
  | { readonly effect: "ordinary" }
  | { readonly effect: "deny"; readonly reason: string; readonly message: string }

/**
 * Admits or refuses one terminal (PTY) execution. A terminal is a long-lived process a policy cannot
 * re-evaluate per command, so it needs a driver that launches the PTY itself inside its confinement.
 * No driver in this build does: the Windows launcher executes one request and exits, and the macOS
 * guest helper relays one command. An agent-controlled terminal is therefore refused, and a
 * human-facing terminal keeps its previous path until one of those drivers grows PTY support.
 */
export function terminal(input: {
  readonly status: FilesystemIsolation.Status
  readonly agentControlled: boolean
}): TerminalAdmission {
  if (!input.agentControlled) return { effect: "ordinary" }
  if (input.status.enforced && input.status.capabilities.terminal) return { effect: "ordinary" }
  return {
    effect: "deny",
    reason: "isolation_unsupported",
    message:
      "No verified driver can confine a persistent terminal, so an agent-controlled terminal is refused rather than run unrestricted.",
  }
}
