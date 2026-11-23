export * as ScriptPowerShell from "./powershell.js"

import { existsSync } from "node:fs"
import path from "node:path"
import { ScriptValidate } from "./validate.js"

/**
 * The PowerShell adapter for `script_execute`.
 *
 * Windows PowerShell lives in `System32`, which the launcher already grants as its baseline, so it
 * needs no AppContainer grant of its own. PowerShell 7 installs under `Program Files`, which a
 * standard user cannot grant; where `pwsh` is only found there the launch is refused by the sandbox
 * with its own named reason instead of being silently skipped. macOS has PowerShell 7 only, and only
 * when the user installed it.
 */

export const DEFAULT_TIMEOUT_MS = ScriptValidate.DEFAULT_TIMEOUT_MS
export const MAX_TIMEOUT_MS = ScriptValidate.MAX_TIMEOUT_MS

export type Resolved = { readonly executable: string; readonly version?: string }

export function resolve(host: NodeJS.ProcessEnv = process.env): Resolved | undefined {
  if (process.platform === "win32") {
    const system = path.join(host.SystemRoot ?? "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe")
    // The Windows PowerShell 5.1 host is preferred: it is the one the sandbox already grants.
    if (existsSync(system)) return { executable: system }
  }
  const executable = onPath("pwsh", host)
  if (executable === undefined) return undefined
  return { executable }
}

export const DIGEST_EXIT = 65
export const SYNTAX_EXIT = 66

/**
 * The execution boundary for approved bytes.
 *
 * PowerShell is given one command string, so this runner is written as a single line: the launcher
 * quotes the whole argument, PowerShell parses it back into `$args`, and the file path never becomes
 * part of a command it could escape. The file is hashed, parsed with the language's own parser and
 * only then invoked, so a syntax error is reported before the first statement runs and a replaced
 * file is refused rather than executed.
 */
/**
 * The runner is staged beside the script because `-Command` cannot receive an argument vector: with
 * `-Command` everything after the switch is part of the command text, so `$args` stays empty and a
 * path containing a space becomes a parse error. `-File` takes real arguments, so the approved file,
 * its digest and the script's own arguments cross the boundary as separate values.
 */
const runner = [
  "$file = $args[0]",
  "$approved = $args[1]",
  "$rest = @()",
  "if ($args.Count -gt 2) { $rest = $args[2..($args.Count - 1)] }",
  "$actual = (Get-FileHash -LiteralPath $file -Algorithm SHA256).Hash.ToLower()",
  `if ($actual -ne $approved) { [Console]::Error.WriteLine('[openbots] the staged script does not match the approved digest'); exit ${DIGEST_EXIT} }`,
  "$tokens = $null; $errors = $null",
  "[System.Management.Automation.Language.Parser]::ParseFile($file, [ref]$tokens, [ref]$errors) | Out-Null",
  `if ($errors.Count -gt 0) { $errors | ForEach-Object { [Console]::Error.WriteLine($_.Message) }; exit ${SYNTAX_EXIT} }`,
  "& $file @rest",
  "exit $LASTEXITCODE",
].join("\n")

export const RUNNER = "runner.ps1"

/**
 * Windows PowerShell is granted as part of the sandbox's `System32` baseline rather than as a
 * discoverable runtime, so the command the planner reads names it the way the shell tool does: by
 * executable name. A full path would be refused as an unapproved runtime even though the OS grants
 * it. The argv still carries the resolved absolute path the launch actually uses.
 */
export const display = (executable: string) => path.basename(executable)

/** The runner file this adapter stages beside the script. */
export const files = () => [{ name: RUNNER, content: runner + "\n" }]

export function runArgs(file: string, hash: string, args: readonly string[], dryRun: boolean) {
  return [
    "-NoProfile",
    "-NonInteractive",
    // A default Windows host policy is `Restricted`, which refuses every script file including this
    // app-owned runner. The bypass is scoped to this one process: the script is the artifact the
    // user approved, its digest is checked before it runs, and the confinement boundary is the
    // sandbox's, not the execution policy's. Without it PowerShell scripts cannot run at all.
    "-ExecutionPolicy",
    "Bypass",
    "-File",
    path.join(path.dirname(file), RUNNER),
    file,
    hash,
    ...(dryRun ? ["--dry-run"] : []),
    ...args,
  ]
}

export const command = ScriptValidate.command

/** The first matching executable on PATH, spelled with the platform's extensions. */
function onPath(name: string, host: NodeJS.ProcessEnv) {
  const extensions = process.platform === "win32" ? [".exe", ".cmd", ".bat"] : [""]
  return (host.PATH ?? "")
    .split(path.delimiter)
    .filter((directory) => directory.length > 0)
    .flatMap((directory) => extensions.map((extension) => path.join(directory, name + extension)))
    .find((candidate) => existsSync(candidate))
}
