export * as FilesystemScope from "./scope.js"

import { containsDirectory } from "@openbots/util/path"
import { Global } from "@openbots/util/global"
import path from "node:path"

/**
 * The effects a filesystem operation has. A capability names what the operation does, never which
 * tool performs it, so a new tool cannot arrive with weaker checks than the operation implies.
 */
export type Capability = "filesystem.read" | "filesystem.write" | "filesystem.delete" | "filesystem.execute"

const capabilities: ReadonlySet<string> = new Set(["filesystem.read", "filesystem.write", "filesystem.delete", "filesystem.execute"])

/** Everything an operation may reach, as canonical paths. */
export interface Scope {
  /** The project's own folders: the active workspace and its associated project roots. */
  readonly roots: ReadonlyArray<string>
  /** Directories the user approved for this project, canonicalized before use. */
  readonly external: ReadonlyArray<string>
  /** The per-execution temporary directory, when the operation is allowed to use one. */
  readonly temp?: string
  /** A read-only project refuses every effect that changes the filesystem. */
  readonly readOnly: boolean
}

export type Reason =
  | "outside_scope"
  | "read_only"
  | "protected_directory"
  | "missing_scope"
  | "unsupported_capability"

export type Decision =
  | { readonly effect: "allow" }
  | { readonly effect: "deny"; readonly reason: Reason; readonly message: string }

const deny = (reason: Reason, message: string): Decision => ({ effect: "deny", reason, message })

/**
 * Directories that hold credentials, key material, or the application's own state. These are a
 * mandatory restriction rather than a scope: a project policy, an external-directory approval, or a
 * wildcard permission cannot reach them, because approval widens where an operation may go and never
 * removes a rule about what may exist there.
 */
export function protectedDirectories(home = Global.Path.home, data = Global.Path.data): ReadonlyArray<string> {
  return [
    data,
    path.join(home, ".ssh"),
    path.join(home, ".aws"),
    path.join(home, ".azure"),
    path.join(home, ".config", "gcloud"),
    path.join(home, ".config", "gh"),
    path.join(home, ".config", "openbots"),
    path.join(home, ".kube"),
    path.join(home, ".gnupg"),
    path.join(home, ".docker"),
    path.join(home, ".netrc"),
    path.join(home, ".git-credentials"),
  ]
}

/** The protected directory that contains `canonical`, if any. Compared canonically and case-aware. */
export function protectedDirectory(canonical: string, home = Global.Path.home, data = Global.Path.data) {
  return protectedDirectories(home, data).find((directory) => containsDirectory(directory, canonical))
}

/**
 * Decides one operation. `target.canonical` must already have every symlink and junction resolved, so
 * a link inside the workspace cannot authorize a write outside it.
 */
export function evaluate(input: {
  readonly target: { readonly canonical: string }
  readonly capability: Capability
  readonly scope: Scope
  /** Overrides the resolved home and data directories; production callers use the defaults. */
  readonly home?: string
  readonly data?: string
}): Decision {
  if (!capabilities.has(input.capability))
    return deny("unsupported_capability", `This build does not recognize the capability ${input.capability}.`)
  const protectedRoot = protectedDirectory(input.target.canonical, input.home, input.data)
  if (protectedRoot !== undefined)
    return deny(
      "protected_directory",
      `${input.target.canonical} is inside a protected credential or application directory, which no project or approval can reach.`,
    )
  if (input.scope.roots.length === 0 && input.scope.external.length === 0 && input.scope.temp === undefined)
    return deny("missing_scope", "This operation has no filesystem scope, so it cannot be authorized.")
  const inside = (directories: ReadonlyArray<string>) =>
    directories.some((directory) => containsDirectory(directory, input.target.canonical))
  const scoped =
    inside(input.scope.roots) ||
    inside(input.scope.external) ||
    (input.scope.temp !== undefined && containsDirectory(input.scope.temp, input.target.canonical))
  if (!scoped)
    return deny("outside_scope", `${input.target.canonical} is outside this project's filesystem scope.`)
  if (input.scope.readOnly && (input.capability === "filesystem.write" || input.capability === "filesystem.delete"))
    return deny("read_only", `This project is read-only, so ${input.capability} is refused.`)
  return { effect: "allow" }
}

/** The scope a session's location and associated project folders define, before external approvals. */
export function projectScope(input: {
  readonly directories: ReadonlyArray<string>
  readonly external?: ReadonlyArray<string>
  readonly temp?: string
  readonly readOnly?: boolean
}): Scope {
  return {
    roots: input.directories,
    external: input.external ?? [],
    ...(input.temp === undefined ? {} : { temp: input.temp }),
    readOnly: input.readOnly ?? false,
  }
}
