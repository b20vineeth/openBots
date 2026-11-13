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
  /** Why the driver is unverified, when the caller knows: a driver code, never a path. */
  readonly isolationReason?: string
}): Plan {
  if (input.agentControlled !== true && !owns(input.policy)) return { effect: "ordinary" }
  if (!input.enforced)
    return deny(
      "isolation_unsupported",
      `This project's sandbox policy owns shell execution and no verified confinement driver is available${
        input.isolationReason ? ` (${input.isolationReason})` : ""
      }, so the command is refused rather than run unrestricted.${input.isolationReason === "launcher_missing" ? " Build the AppContainer launcher with `bun run --cwd packages/core build:sandbox-launcher`." : ""}`,
    )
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

  const writable = input.policy.mode !== "read-only" && allow("filesystem.write")
  // A Windows modify grant cannot separate writing from deleting. Both are approved here or the
  // command runs with a read-only root; approving a write while denying delete would ask the driver
  // for a distinction it cannot enforce.
  if (writable && !allow("filesystem.delete"))
    return deny(
      "unsupported_capability",
      "A read-write grant includes deleting, and the confinement driver cannot grant writes while denying deletes.",
    )

  const mode: "read-only" | "read-write" = writable ? "read-write" : "read-only"
  return {
    effect: "sandbox",
    roots: [{ path: input.projectDirectory, mode }, ...extra.map((path) => ({ path, mode }))],
    capabilities: writable
      ? ["shell.execute", "filesystem.read", "filesystem.write", "filesystem.delete"]
      : ["shell.execute", "filesystem.read"],
  }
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
