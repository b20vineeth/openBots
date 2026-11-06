export * as SandboxRequest from "./sandbox-request.js"

import type { Sandbox } from "@openbots/schema/sandbox"
import type { Decision } from "../sandbox/service.js"

/**
 * Turns an approved sandbox decision into one launcher request. Tools never supply grants here:
 * the authorized roots and the capability set come from the decision, so a tool cannot widen its
 * own reach by asking for a path or a capability the policy did not approve.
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
  readonly budget?: { readonly maxMemoryBytes?: number; readonly maxProcesses?: number }
  readonly environment?: Readonly<Record<string, string>>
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
  const paths = [input.executable, input.workingDirectory, input.tempDirectory, ...input.roots.map((root) => root.path)]
  if (paths.some((path) => !isAbsolute(path))) return refuse("invalid_path", "Every path must be absolute.")
  if (input.roots.length === 0) return refuse("missing_root", "At least one authorized root is required.")
  if (input.arguments.some((argument) => argument.includes('"')))
    return refuse("invalid_argument", "Arguments must not contain double quotes.")
  if (!Number.isFinite(input.timeoutMs) || input.timeoutMs <= 0)
    return refuse("invalid_timeout", "The timeout must be a positive duration.")

  const allowed = new Set(input.capabilities)
  const needs = new Set<Sandbox.Capability>([input.execution, "filesystem.read"])
  if (input.roots.some((root) => root.mode === "read-write")) needs.add("filesystem.write")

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

  return {
    ok: true,
    request: {
      protocolVersion: 1,
      executionId: input.executionId,
      projectId: input.projectID,
      executable: input.executable,
      arguments: input.arguments,
      workingDirectory: input.workingDirectory,
      tempDirectory: input.tempDirectory,
      filesystemRoots: input.roots.map((root) => ({ path: root.path, mode: root.mode })),
      timeoutMs: input.timeoutMs,
      ...(input.budget ? { budget: input.budget } : {}),
      ...(Object.keys(environment).length > 0 ? { environment } : {}),
      ...(input.cancelFile ? { cancelFile: input.cancelFile } : {}),
    },
  }
}

function isAbsolute(path: string) {
  return /^[A-Za-z]:[\\/]/.test(path) || path.startsWith("\\\\") || path.startsWith("/")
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
