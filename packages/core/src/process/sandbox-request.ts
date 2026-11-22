export * as SandboxRequest from "./sandbox-request.js"

import path from "path"
import type { Sandbox } from "@openbots/schema/sandbox"
import type { Decision } from "../sandbox/service.js"

/**
 * Turns an approved sandbox decision into one launcher request. Tools never supply grants here:
 * the authorized roots and the capability set come from the decision, so a tool cannot widen its
 * own reach by asking for a path or a capability the policy did not approve.
 *
 * The request is protocol v2, which requires a session-owned output file under the app-owned output
 * root, so the launcher's child writes straight to a sink the policy never granted it.
 */

export interface Input {
  /** Only an allowed decision can become a request; ask and deny are refused by the type. */
  readonly decision: Extract<Decision, { effect: "allow" }>
  /** Every capability the policy approved for this operation; the request may need a subset. */
  readonly capabilities: ReadonlyArray<Sandbox.Capability>
  readonly projectID: string
  readonly executionId: string
  readonly execution: Sandbox.Capability
  readonly executable: string
  readonly arguments: ReadonlyArray<string>
  readonly workingDirectory: string
  readonly tempDirectory: string
  readonly roots: ReadonlyArray<{ readonly path: string; readonly mode: "read-write" | "read-only" }>
  readonly timeoutMs: number
  readonly outputRoot: string
  readonly outputFile: string
  readonly correlationId?: string
  readonly budget?: { readonly maxMemoryBytes?: number; readonly maxProcesses?: number }
  readonly environment?: Readonly<Record<string, string>>
  /**
   * Credential values an authorizing tool resolved after its approval. The secret-name heuristic
   * exists to stop blind inheritance, so an explicit grant is the one sanctioned path for a
   * secret-shaped name; every other environment rule still applies.
   */
  readonly credentials?: Readonly<Record<string, string>>
  /** Approved runtime directories the launcher may read/execute and place on the child's PATH. */
  readonly pathDirectories?: ReadonlyArray<string>
  readonly cancelFile?: string
}

export type Result =
  | { readonly ok: true; readonly request: Readonly<Record<string, unknown>> }
  | { readonly ok: false; readonly reason: string; readonly message: string }

const identifier = /^[A-Za-z0-9._-]{1,64}$/
const reservedNames = new Set([
  "PATH",
  "PATHEXT",
  "COMSPEC",
  "SYSTEMROOT",
  "WINDIR",
  "TEMP",
  "TMP",
  "USERPROFILE",
  "APPDATA",
  "LOCALAPPDATA",
  "HOMEPATH",
  "HOMEDRIVE",
  "USERNAME",
  "PSMODULEPATH",
])

export function build(input: Input): Result {
  if (!identifier.test(input.projectID)) return refuse("invalid_project", "The project identifier is not valid.")
  if (!identifier.test(input.executionId)) return refuse("invalid_execution", "The execution identifier is not valid.")
  if (input.correlationId !== undefined && !identifier.test(input.correlationId))
    return refuse("invalid_correlation", "The correlation identifier is not valid.")
  const paths = [
    input.executable,
    input.workingDirectory,
    input.tempDirectory,
    input.outputRoot,
    input.outputFile,
    ...(input.cancelFile ? [input.cancelFile] : []),
    ...input.roots.map((root) => root.path),
  ]
  if (paths.some((value) => !isAbsolute(value))) return refuse("invalid_path", "Every path must be absolute.")
  if (input.roots.length === 0) return refuse("missing_root", "At least one authorized root is required.")
  // The sink is a capture boundary, not a grant: it must stay inside the app-owned output root so a
  // caller cannot aim the child's inherited handle at a protected file.
  if (!inside(input.outputFile, input.outputRoot))
    return refuse("invalid_output", "The output file must live inside the output root.")
  if (input.cancelFile !== undefined && !inside(input.cancelFile, input.tempDirectory))
    return refuse("invalid_cancel", "The cancel file must live inside the session temp directory.")
  if (!Number.isFinite(input.timeoutMs) || input.timeoutMs <= 0)
    return refuse("invalid_timeout", "The timeout must be a positive duration.")
  const pathDirectories = input.pathDirectories ?? []
  if (pathDirectories.length > 32) return refuse("invalid_runtime", "Too many runtime directories were requested.")
  if (pathDirectories.some((directory) => !isAbsolute(directory)))
    return refuse("invalid_runtime", "A runtime directory must be an absolute path.")

  const allowed = new Set(input.capabilities)
  const needs = new Set<Sandbox.Capability>([input.execution, "filesystem.read"])
  if (input.roots.some((root) => root.mode === "read-write")) {
    needs.add("filesystem.write")
    needs.add("filesystem.delete")
  }

  const missing = [...needs].filter((capability) => !allowed.has(capability))
  if (missing.length > 0)
    return refuse("capability_not_authorized", `The policy did not authorize: ${missing.join(", ")}.`)

  const environment = input.environment ?? {}
  for (const [name, value] of Object.entries(environment)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return refuse("invalid_environment", "An environment variable name is not valid.")
    if (reservedNames.has(name.toUpperCase())) return refuse("reserved_environment", `${name} is set by the launcher.`)
    if (isSecretName(name)) return refuse("secret_environment", `${name} looks like a secret and cannot be passed.`)
    if (value.includes("\0") || value.length > 8192) return refuse("invalid_environment", "An environment value is not valid.")
  }
  const credentials = input.credentials ?? {}
  for (const [name, value] of Object.entries(credentials)) {
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) return refuse("invalid_credential", "A credential name is not valid.")
    if (reservedNames.has(name.toUpperCase())) return refuse("reserved_environment", `${name} is set by the launcher.`)
    if (Object.keys(environment).some((key) => key.toUpperCase() === name.toUpperCase()))
      return refuse("duplicate_environment", `${name} is already in the environment.`)
    if (value.includes("\0") || value.length > 8192) return refuse("invalid_credential", "A credential value is not valid.")
  }

  return {
    ok: true,
    request: {
      protocolVersion: 2,
      executionId: input.executionId,
      projectId: input.projectID,
      executable: input.executable,
      arguments: input.arguments,
      workingDirectory: input.workingDirectory,
      tempDirectory: input.tempDirectory,
      filesystemRoots: input.roots.map((root) => ({ path: root.path, mode: root.mode })),
      timeoutMs: input.timeoutMs,
      outputRoot: input.outputRoot,
      outputFile: input.outputFile,
      ...(input.correlationId ? { correlationId: input.correlationId } : {}),
      ...(input.budget ? { budget: input.budget } : {}),
      ...(Object.keys(environment).length > 0 ? { environment } : {}),
      ...(Object.keys(credentials).length > 0 ? { credentials } : {}),
      ...(pathDirectories.length > 0 ? { pathDirectories } : {}),
      ...(input.cancelFile ? { cancelFile: input.cancelFile } : {}),
    },
  }
}

/**
 * The subset of a shell environment that may cross into the sandbox: reserved names are supplied by
 * the launcher, and secret-shaped names are dropped rather than refused, because a shell cannot run
 * at all if an inherited credential aborts the request.
 */
export function environment(values: Readonly<Record<string, string | undefined>>) {
  const result: Record<string, string> = {}
  for (const [name, value] of Object.entries(values)) {
    if (typeof value !== "string") continue
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(name)) continue
    if (reservedNames.has(name.toUpperCase())) continue
    if (isSecretName(name)) continue
    if (value.includes("\0")) continue
    result[name] = value
  }
  return result
}

function isAbsolute(value: string) {
  return /^[A-Za-z]:[\\/]/.test(value) || value.startsWith("\\\\") || value.startsWith("/")
}

function inside(target: string, root: string) {
  const normalize = (value: string) => path.resolve(value).replace(/[\\/]+$/, "").toLowerCase()
  const value = normalize(target)
  const boundary = normalize(root)
  return value === boundary || value.startsWith(boundary + path.sep)
}

function isSecretName(name: string) {
  const upper = name.toUpperCase()
  return (
    upper.includes("TOKEN") ||
    upper.includes("SECRET") ||
    upper.includes("PASSWORD") ||
    upper.includes("API_KEY") ||
    upper.includes("APIKEY") ||
    upper.includes("CREDENTIAL") ||
    upper.includes("PRIVATE_KEY")
  )
}

function refuse(reason: string, message: string): Result {
  return { ok: false, reason, message }
}
