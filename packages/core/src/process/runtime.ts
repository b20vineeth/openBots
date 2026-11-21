export * as Runtime from "./runtime.js"

import { DarwinRuntime } from "./runtime/darwin.js"
import { WindowsRuntime } from "./runtime/windows.js"
import { refuse, type Name, type Plan } from "./runtime/shared.js"

export { canonical, inside, type Canonical, type Name, type Plan, type Requirements, type Root } from "./runtime/shared.js"
export { DarwinRuntime, WindowsRuntime }

/**
 * Runtime discovery and authorization for a sandboxed command, routed to one platform module.
 *
 * The contract is shared (§`runtime/shared.ts`) so a caller never branches on the platform: a caller
 * asks for a plan and gets either grants or a named refusal. Only the platform module knows where a
 * toolchain lives. Windows resolves grants against the AppContainer model; macOS resolves the same
 * data and refuses every plan, because no approved macOS confinement driver exists yet.
 */

export interface PlanInput {
  readonly command: string
  readonly projectDirectory: string
  /** Where the command runs, so a nested project's own manifests contribute their runtimes. */
  readonly workingDirectory?: string
  readonly tempDirectory: string
  readonly host?: NodeJS.ProcessEnv
}

/** A plan for this host, or a named refusal. Never a platform it does not implement. */
export function plan(input: PlanInput): Plan {
  switch (process.platform) {
    case "win32":
      return WindowsRuntime.plan(input)
    case "darwin":
      return DarwinRuntime.plan(input)
    default:
      return refuse(
        "runtime_platform_unsupported",
        `No confined runtime discovery exists for ${process.platform}, so the command is refused.`,
      )
  }
}

/** The runtimes this host can see. Empty on a platform with no implementation. */
export function locate(host: NodeJS.ProcessEnv = process.env): Map<Name, string> {
  switch (process.platform) {
    case "win32":
      return new Map<Name, string>(WindowsRuntime.locate(host))
    case "darwin":
      return new Map<Name, string>(DarwinRuntime.locate(host))
    default:
      return new Map<Name, string>()
  }
}

/** The runtimes a command names, resolved against this platform's list. */
export function select(command: string, projectDirectory: string, workingDirectory?: string) {
  return process.platform === "darwin"
    ? DarwinRuntime.select(command, projectDirectory, workingDirectory)
    : WindowsRuntime.select(command, projectDirectory, workingDirectory)
}

/** Whether an executable is inside the project or an approved runtime directory. */
export function allows(executable: string, projectDirectory: string, runtimeDirectories: readonly string[]) {
  return WindowsRuntime.allows(executable, projectDirectory, runtimeDirectories)
}
