export * as SandboxLaunch from "./launch.js"

import path from "path"
import { Schema } from "effect"
import type { Sandbox } from "@openbots/schema/sandbox"

/**
 * Whether one shell invocation runs under verified operating-system confinement, keeps the ordinary
 * spawn path, or is refused. The plan is built from the stored project policy and the project's own
 * directory: a command never contributes a root, and a refusal never degrades into an unrestricted
 * run.
 *
 * A project's policy owns shell execution when it names `shell.execute` explicitly, or when its mode
 * confines every command (read-only). A standard project that never wrote a sandbox policy keeps the
 * behavior it had before this layer existed, which is why existing shell usage is unchanged.
 *
 * `authorizedRoots` are directories the caller has already obtained approval for, such as an
 * external working directory the user allowed for this command. They widen the grant the same way
 * they widened the ordinary path: to exactly those directories, never to the tree above them.
 */
export type Plan =
  | { readonly effect: "ordinary" }
  | { readonly effect: "deny"; readonly reason: string; readonly message: string }
  | {
      readonly effect: "sandbox"
      readonly roots: ReadonlyArray<{ readonly path: string; readonly mode: "read-only" | "read-write" }>
      readonly capabilities: ReadonlyArray<Sandbox.Capability>
    }

/** A sandbox-required execution that cannot be started, or a launch that failed. */
export class RefusedError extends Schema.TaggedError<RefusedError>()("Sandbox.RefusedError", {
  reason: Schema.String,
  message: Schema.String,
}) {}

/** Whether this policy makes the sandbox responsible for shell execution at all. */
export function owns(policy: Sandbox.Policy) {
  return policy.mode === "read-only" || policy.capabilities["shell.execute"] !== undefined
}

export function plan(input: {
  readonly policy: Sandbox.Policy
  readonly granted: ReadonlyArray<Sandbox.Capability>
  readonly enforced: boolean
  readonly projectDirectory: string
  readonly workingDirectory: string
  /**
   * True for a command an agent asked for through a Session. Such a command is never admitted as an
   * ordinary host process: it either runs confined or it is refused. A human-facing shell keeps the
   * policy-only rule below.
   */
  readonly agentControlled?: boolean
  /** Directories the caller obtained approval for, beyond the project root. */
  readonly authorizedRoots?: ReadonlyArray<string>
  /** App-owned directories that may be read but never written by this execution. */
  readonly readOnlyRoots?: ReadonlyArray<string>
  /** Run with a read-only project root even when the policy allows writes. */
  readonly readOnly?: boolean
  /** Why the driver is unverified, when the caller knows: a driver code, never a path. */
  readonly isolationReason?: string
}): Plan {
  if (input.agentControlled !== true && !owns(input.policy)) return { effect: "ordinary" }
  if (!input.enforced) {
    // An agent-controlled command is confined because of how it is launched, not because this
    // project's policy asked for it, so the refusal must not claim the policy owns shell execution.
    const owner =
      input.agentControlled === true
        ? "An agent-controlled command runs only inside verified confinement."
        : "This project's sandbox policy owns shell execution."

    return deny(
      "isolation_unsupported",
      `${owner} ${isolationMessage(input.isolationReason)} The command was refused rather than run unrestricted${
        input.isolationReason ? ` (${input.isolationReason})` : ""
      }.`,
    )
  }
  const extra = authorized(input.authorizedRoots ?? [], input.projectDirectory)
  if (![input.projectDirectory, ...extra].some((root) => inside(input.workingDirectory, root)))
    return deny(
      "outside_project",
      "The working directory is outside the project root, and a sandboxed command is never granted a path the project policy did not authorize.",
    )

  const granted = new Set(input.granted)
  const allow = (capability: Sandbox.Capability) =>
    granted.has(capability) || input.policy.capabilities[capability] !== "deny"

  if (!allow("shell.execute")) return deny("capability_denied", "This project's sandbox policy denies shell execution.")
  if (!allow("filesystem.read"))
    return deny("capability_denied", "This project's sandbox policy denies the filesystem reads a shell command performs.")

  const writable = input.readOnly !== true && input.policy.mode !== "read-only" && allow("filesystem.write")
  // A Windows modify grant cannot separate writing from deleting. Both are approved here or the
  // command runs with a read-only root; approving a write while denying delete would ask the driver
  // for a distinction it cannot enforce.
  if (writable && !allow("filesystem.delete"))
    return deny(
      "unsupported_capability",
      "A read-write grant includes deleting, and the confinement driver cannot grant writes while denying deletes.",
    )

  const mode: "read-only" | "read-write" = writable ? "read-write" : "read-only"
  const readOnly = (input.readOnlyRoots ?? [])
    .filter((root) => path.isAbsolute(root))
    .map((root) => ({ path: root, mode: "read-only" as const }))
  return {
    effect: "sandbox",
    roots: [{ path: input.projectDirectory, mode }, ...extra.map((path) => ({ path, mode })), ...readOnly],
    capabilities: writable
      ? ["shell.execute", "filesystem.read", "filesystem.write", "filesystem.delete"]
      : ["shell.execute", "filesystem.read"],
  }
}

/**
 * Why no confinement driver is available, in terms a person can act on. Every branch is a refusal:
 * none of them widens execution, and none of them suggests running the command unrestricted.
 */
export function isolationMessage(reason: string | undefined) {
  if (reason === "launcher_missing")
    return "The Windows sandbox launcher is not provisioned, so no confinement driver is available. Build it with `bun run --cwd packages/core build:sandbox-launcher`; a packaged build ships it beside the application."
  if (reason !== undefined && (reason === "launcher_blocked" || reason.startsWith("launcher_blocked:"))) {
    const code = reason.split(":")[1] ?? ""
    if (code === "EACCES" || code === "EPERM")
      return "Windows refused to start the sandbox launcher because this user may not execute it, so no confinement driver is available. Check the file's permissions and whether a scanner is holding it open."
    return "Windows refused to start the sandbox launcher without naming a reason, so no confinement driver is available. Check the Microsoft-Windows-CodeIntegrity/Operational log for an image block before concluding that an application-control policy is the cause; a signed release build is the durable fix."
  }
  if (reason === "hash_mismatch")
    return "The sandbox launcher does not match the hash recorded in its manifest, so it cannot be trusted to confine this command."
  if (reason === "manifest_missing" || reason === "manifest_invalid")
    return "The sandbox launcher has no valid manifest, so its integrity cannot be verified."

  // Any other reason is kept: it is where a platform says what it is missing (the macOS guest helper
  // is not verified, the image is unpinned), and dropping it leaves a developer nothing to act on.
  return reason === undefined || reason.trim() === ""
    ? "No verified confinement driver is available."
    : `No verified confinement driver is available: ${reason}`
}

/** Authorized directories that add a grant: absolute, outside the project, and not nested in it. */
function authorized(roots: ReadonlyArray<string>, projectDirectory: string) {
  const seen = new Set<string>()
  return roots.filter((root) => {
    if (!path.isAbsolute(root)) return false
    if (inside(root, projectDirectory)) return false
    // The launcher compares root paths case-insensitively, so two spellings of one directory must
    // not become two grants.
    const key = path.resolve(root).replace(/[\\/]+$/, "").toLowerCase()
    if (seen.has(key)) return false
    seen.add(key)
    return true
  })
}

function deny(reason: string, message: string): Plan {
  return { effect: "deny", reason, message }
}

function inside(target: string, root: string) {
  const normalize = (value: string) =>
    path.resolve(value).replace(/[\\/]+$/, process.platform === "win32" ? "" : "/").toLowerCase()
  const value = normalize(target)
  const boundary = normalize(root)
  if (value === boundary) return true
  return value.startsWith(boundary + path.sep) || value.startsWith(boundary + "/")
}
