import type { Hooks } from "./registration.js"

export interface ShellCreateBefore {
  command: string
  cwd: string
  timeout: number
  shell: string
  env: Record<string, string | undefined>
  /** Absolute directories this command was approved to use beyond the project root. */
  roots?: string[]
  /** App-owned directories this command may read, never write. */
  readRoots?: string[]
  /** True when the command is a structured executable/argv pair, not a shell string. */
  structured?: boolean
  /**
   * Explicitly approved credential values, set after the approval by the authorizing tool. They are
   * the only secret-shaped names allowed to cross into the sandbox and are never logged.
   */
  credentialEnv?: Record<string, string>
}

export interface ShellHooks {
  readonly "create.before": ShellCreateBefore
}

export interface ShellDomain {
  readonly hook: Hooks<ShellHooks>
}
