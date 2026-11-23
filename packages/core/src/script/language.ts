export * as ScriptLanguages from "./language.js"

import { ScriptBash } from "./bash.js"
import { ScriptNode } from "./node.js"
import { ScriptPowerShell } from "./powershell.js"
import { ScriptPython } from "./python.js"
import { ScriptStore } from "./store.js"
import { ScriptValidate } from "./validate.js"

/**
 * The languages `script_execute` can run, in the order they are offered to a caller.
 *
 * A language is listed here only when an adapter can execute it through the same staged artifact,
 * digest check, approval and confinement path as Python. Naming one that has no adapter would offer
 * a script the tool cannot run, so the registry is the single source of the accepted set.
 */

export const SUPPORTED = ["python", "javascript", "typescript", "powershell", "bash"] as const

export interface Adapter {
  readonly language: ScriptStore.Language
  readonly defaultTimeoutMs: number
  readonly maxTimeoutMs: number
  readonly digestExit: number
  readonly syntaxExit: number
  readonly resolve: (host?: NodeJS.ProcessEnv) => { readonly executable: string } | undefined
  readonly runArgs: (file: string, hash: string, args: readonly string[], dryRun: boolean) => readonly string[]
  readonly command: (executable: string, args: readonly string[]) => string
  /** App-owned files this interpreter needs beside the script, such as PowerShell's runner. */
  readonly files?: () => ReadonlyArray<{ readonly name: string; readonly content: string }>
  /** How the planning command names the interpreter, when the bare name is what the sandbox grants. */
  readonly display?: (executable: string) => string
}

/** The adapter for one language, or nothing when this build cannot execute it. */
export function adapter(language: ScriptStore.Language): Adapter | undefined {
  switch (language) {
    case "python":
      return {
        language: "python",
        defaultTimeoutMs: ScriptPython.DEFAULT_TIMEOUT_MS,
        maxTimeoutMs: ScriptPython.MAX_TIMEOUT_MS,
        digestExit: ScriptPython.DIGEST_EXIT,
        syntaxExit: ScriptPython.SYNTAX_EXIT,
        resolve: (host) => ScriptPython.resolve(host),
        runArgs: (file, hash, args, dryRun) => ScriptPython.runArgs(file, hash, args, dryRun),
        command: ScriptPython.command,
      }
    case "javascript":
    case "typescript":
      return {
        language,
        defaultTimeoutMs: ScriptNode.DEFAULT_TIMEOUT_MS,
        maxTimeoutMs: ScriptNode.MAX_TIMEOUT_MS,
        digestExit: ScriptNode.DIGEST_EXIT,
        syntaxExit: ScriptNode.SYNTAX_EXIT,
        resolve: (host) => ScriptNode.resolve(language, host),
        runArgs: (file, hash, args, dryRun) => ScriptNode.runArgs(language, file, hash, args, dryRun),
        command: ScriptNode.command,
      }
    case "powershell":
      return {
        language: "powershell",
        defaultTimeoutMs: ScriptPowerShell.DEFAULT_TIMEOUT_MS,
        maxTimeoutMs: ScriptPowerShell.MAX_TIMEOUT_MS,
        digestExit: ScriptPowerShell.DIGEST_EXIT,
        syntaxExit: ScriptPowerShell.SYNTAX_EXIT,
        resolve: (host) => ScriptPowerShell.resolve(host),
        runArgs: ScriptPowerShell.runArgs,
        command: ScriptPowerShell.command,
        files: ScriptPowerShell.files,
        display: ScriptPowerShell.display,
      }
    case "bash":
      return {
        language: "bash",
        defaultTimeoutMs: ScriptBash.DEFAULT_TIMEOUT_MS,
        maxTimeoutMs: ScriptBash.MAX_TIMEOUT_MS,
        digestExit: ScriptBash.DIGEST_EXIT,
        syntaxExit: ScriptBash.SYNTAX_EXIT,
        resolve: (host) => ScriptBash.resolve(host),
        runArgs: ScriptBash.runArgs,
        command: ScriptBash.command,
      }
  }
}

/** Every check a script must pass before it can be approved, for any supported language. */
export const validate = (input: ScriptValidate.Input): ScriptValidate.Result =>
  ScriptValidate.check(input, SUPPORTED)
