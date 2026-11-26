export * as SandboxGateway from "./gateway.js"

import type { Sandbox } from "@openbots/schema/sandbox"
import type { FilesystemIsolation } from "../filesystem/isolation.js"
import { SandboxLaunch } from "./launch.js"

/**
 * The one place an agent-controlled process is admitted. Shell commands, external surfaces (MCP
 * stdio servers, plugins, custom CLI tools, scheduled jobs) and terminals all ask here, so "may this
 * run, and under what confinement" is answered once instead of at each call site. A refusal never
 * becomes an unconfined spawn: the alternatives are a confined execution or no execution.
 *
 * Admission is default-on for shell commands: every shell a Session asks for is agent-controlled, so
 * it is confined or refused even when the project never stored a sandbox policy. The confined path's
 * output and metadata still differ from the ordinary path in the cases recorded by
 * docs/security/ob40t/README.md and the OB-40 Pre-T-08 acceptance report, which is why default-on is
 * implemented but the acceptance gate is not passed.
 */

export type Admission = SandboxLaunch.Plan

export interface ShellInput {
  readonly policy: Sandbox.Policy
  readonly granted: ReadonlyArray<Sandbox.Capability>
  readonly status: FilesystemIsolation.Status
  readonly projectDirectory: string
  readonly workingDirectory: string
  /** An agent-controlled command is confined or refused, never ordinary. */
  readonly agentControlled?: boolean
  /** Directories the caller obtained approval for, beyond the project root. */
  readonly authorizedRoots?: ReadonlyArray<string>
  /** App-owned directories the command may read, never write. */
  readonly readOnlyRoots?: ReadonlyArray<string>
  /** Force a read-only project grant regardless of the policy's write capability. */
  readonly readOnly?: boolean
}

/** Admits or refuses one shell execution against the project policy and the verified driver. */
export function shell(input: ShellInput): Admission {
  return SandboxLaunch.plan({
    policy: input.policy,
    granted: input.granted,
    enforced: input.status.enforced,
    projectDirectory: input.projectDirectory,
    workingDirectory: input.workingDirectory,
    agentControlled: input.agentControlled,
    authorizedRoots: input.authorizedRoots,
    readOnlyRoots: input.readOnlyRoots,
    readOnly: input.readOnly,
    isolationReason: input.status.enforced ? undefined : input.status.reason,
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

/** Every agent-controlled surface that is not a shell command or a terminal. */
import type { SandboxDriver } from "./driver.js"

export type Surface =
  /** A local MCP server speaking JSON-RPC over stdio. */
  | "mcp-stdio"
  /** A plugin or extension that runs its own process. */
  | "plugin"
  /** A UTCP adapter bound to a local executable. */
  | "utcp"
  /** A custom CLI tool or provider CLI. */
  | "custom-cli"
  /** A scheduled or background agent job. */
  | "background-job"

export interface ExternalInput {
  readonly surface: Surface
  readonly status: FilesystemIsolation.Status
  /**
   * A one-shot surface produces output and exits, so the request/response launcher can host it. A
   * long-running surface stays alive and talks back (MCP stdio), which the launcher cannot do.
   */
  readonly lifetime: "one-shot" | "long-running"
}

export type ExternalAdmission =
  /** Route through the one-shot confined launcher (`SandboxRequest` + `SandboxShell`). */
  | { readonly effect: "command" }
  /** Route through a driver that hosts a long-running process inside its confinement. */
  | { readonly effect: "session" }
  | { readonly effect: "deny"; readonly reason: string; readonly message: string }

/**
 * Admits or refuses one external surface. The only difference from a shell command is lifetime: a
 * long-running server needs the driver itself to host the process, because the one-shot launcher
 * returns after a single request. Until a driver reports `streaming`, those surfaces are refused
 * instead of being launched as ordinary host processes.
 */
export function external(input: ExternalInput): ExternalAdmission {
  if (input.lifetime === "one-shot") return { effect: "command" }
  return host(input.surface, input.status.enforced && input.status.capabilities.streaming)
}

/**
 * Admission for a plugin, which stays alive for as long as the server does.
 *
 * A plugin's code cannot be treated as a command that finishes: it registers commands, tools and
 * hooks and talks back while it runs. Only a driver that hosts the process inside its confinement
 * may run it, so a plugin is admitted only when verification reports `streaming`.
 *
 * `session` is a statement about the driver, not about this process: it names a confined worker that
 * has to be started and brokered. `PluginSupervisor` therefore does not treat it as permission to
 * import the module here; the isolated worker is MP-WP05B and external plugins stay refused until
 * it exists.
 */
export function plugin(probe: SandboxDriver.Probe): ExternalAdmission {
  return host("plugin", probe.filesystem === "supported" && probe.streaming === "supported")
}

const host = (surface: Surface, hosted: boolean): ExternalAdmission =>
  hosted
    ? { effect: "session" }
    : {
        effect: "deny",
        reason: "isolation_unsupported",
        message: `No verified driver can host a long-running ${surface} process inside its confinement, so it is refused rather than run unrestricted.`,
      }
