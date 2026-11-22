export * as ShellAuthorize from "./authorize.js"

import type { ShellCreateBefore } from "@openbots/plugin/effect/shell"
import type { Tool } from "@openbots/schema/tool"
import { Effect } from "effect"
import { Config } from "../config.js"
import { Environment } from "../environment/index.js"
import { FileAccess } from "../file-access.js"
import type { Permission } from "../permission.js"
import { shellParserWasm } from "#shell-parser-wasm"
import { ShellParse } from "./parse.js"

/**
 * The single preparation path every command takes before it may run.
 *
 * It resolves the working directory through `FileAccess`, scans the command with the same parser the
 * shell tool uses, authorizes every external directory the command names, asks `Permission` to approve
 * the exact command and directory, then re-validates the working directory after approval so an
 * approval cannot outlive the directory it was granted for.
 *
 * The shell tool and the build verification executor both call this, so neither can drift into a
 * weaker path: there is no execution before `prepare` resolves, and no second authorize/permission
 * implementation to keep in sync.
 */

/**
 * Only the members preparation actually uses, so a caller cannot hand in a wider service and quietly
 * rely on something this path does not guarantee.
 */
export interface Deps {
  readonly access: Pick<FileAccess.Interface, "resolve" | "authorizeExternal">
  readonly permission: Pick<Permission.Interface, "assert">
  readonly environment: Pick<Environment.Interface, "files">
  readonly config: Pick<Config.Interface, "entries">
  /**
   * Whether the portable scanner is the default for this host. The shell tool derives it from the app
   * channel; omitting it falls back to whether the legacy grammar is available at all, so every caller
   * agrees on the scanner rather than each picking one.
   */
  readonly portable?: boolean
}

/**
 * Narrow overrides for a caller that runs a structured command instead of a shell string.
 *
 * `skipScan` exists because there is no shell command to scan: the caller already resolved an
 * executable and an argv array, and approves the operation through `metadata` instead. Every caller
 * still shares the directory resolution, external authorization, permission assertion and the
 * post-approval directory check below.
 */
export interface Options {
  /**
   * The permission action. Script execution uses the ordinary `shell` action so it cannot invent an
   * approval class that existing rules do not cover.
   */
  readonly action?: "shell"
  readonly resources?: readonly string[]
  /**
   * Resource patterns a standing approval would cover. A structured caller that must never become a
   * permanent rule (a script, whose content is arbitrary code) passes an empty list explicitly.
   */
  readonly save?: readonly string[]
  readonly metadata?: Record<string, unknown>
  /**
   * App-owned directories the caller needs read access to (for example a staged script). They are
   * granted read-only; they can never widen the writable roots of a confinement.
   */
  readonly readOnlyRoots?: readonly string[]
  /**
   * Skip the command scanner for a structured executable/argv invocation. A shell command string can
   * never take this path: `prepare` refuses it unless `Shell.create` supplied a structured argv.
   */
  readonly skipScan?: boolean
}

export const prepare = Effect.fn("ShellAuthorize.prepare")(function* (
  deps: Deps,
  invocation: ShellCreateBefore,
  context: Tool.Context,
  options?: Options,
) {
  const source = {
    type: "tool" as const,
    messageID: context.messageID,
    id: context.id,
  }
  const target = yield* deps.access.resolve({ path: invocation.cwd, kind: "directory" }, context)
  invocation.cwd = target.absolute
  const timeout = invocation.timeout
  if (options?.skipScan) {
    if (invocation.structured !== true)
      return yield* Effect.fail(
        new Error("Command scanning cannot be skipped for a shell command string; only a structured argv may use it."),
      )
    yield* deps.access.authorizeExternal([target], context)
    // The working directory stays the only approved writable root. App-owned read grants travel
    // separately so they cannot be mistaken for an external directory the user authorized.
    invocation.roots = [target.absolute]
    invocation.readRoots = [...(options.readOnlyRoots ?? [])]
    yield* deps.permission.assert({
      action: options.action ?? "shell",
      resources: [...(options.resources ?? [])],
      save: [...(options.save ?? [])],
      metadata: options.metadata ?? { workdir: target.absolute },
      sessionID: context.sessionID,
      agent: context.agent,
      source,
    })
    yield* requireDirectory(deps, target.absolute)
    return timeout
  }
  const portable =
    Config.latest(yield* deps.config.entries(), "experimental")?.portable_shell_scanner ??
    deps.portable ??
    shellParserWasm.bash === ""
  const parsed = yield* ShellParse.scan(invocation.command, invocation.shell, target.absolute, { portable })
  const directories = yield* Effect.forEach(parsed.directories, (directory) =>
    deps.access.resolve(
      {
        path: FileAccess.resolvePath(target.absolute, directory),
        kind: "directory",
      },
      context,
    ),
  )
  yield* deps.access.authorizeExternal([target, ...directories], context)
  // The gate above has approved these directories for this command, so a confined run is granted
  // exactly them in addition to the project root instead of being refused for leaving it.
  invocation.roots = [target.absolute, ...directories.map((directory) => directory.absolute)]
  if (parsed.commands.length > 0)
    yield* deps.permission.assert({
      action: options?.action ?? "shell",
      resources: parsed.commands.map((command) => command.resource),
      save: parsed.commands.map((command) => command.save),
      // The project approval classifier inspects the exact command and directory this shell will
      // run, rather than the per-command resources the prompt renders.
      metadata: { command: invocation.command, workdir: target.absolute },
      sessionID: context.sessionID,
      agent: context.agent,
      source,
    })
  yield* requireDirectory(deps, target.absolute)
  return timeout
})

const requireDirectory = Effect.fnUntraced(function* (deps: Deps, directory: string) {
  // Approval can outlive the directory, so validate immediately before spawning.
  const workdir = yield* Environment.typeFollowing(deps.environment.files, directory).pipe(
    Effect.catchTag("Environment.NotFound", () =>
      Effect.fail(new Error(`Working directory does not exist: ${directory}`)),
    ),
  )
  if (workdir !== "directory") return yield* Effect.fail(new Error(`Working directory is not a directory: ${directory}`))
})
