export * as BuildRun from "./run.js"

import type { TaskPlan } from "@openbots/schema/task-plan"
import type { Tool } from "@openbots/schema/tool"
import type { FSUtil } from "@openbots/util/fs-util"
import { Effect } from "effect"
import { ChangeSet } from "../change-set.js"
import { Config } from "../config.js"
import { Environment } from "../environment/index.js"
import { FileAccess } from "../file-access.js"
import { Permission } from "../permission.js"
import { Shell } from "../shell.js"
import { ShellAuthorize } from "../shell/authorize.js"
import { ShellResult } from "../shell/result.js"
import type { Platform, Targets } from "../build.js"
import { BuildExecute } from "./execute.js"

/**
 * Runs a project's build and test commands through the existing shell service.
 *
 * There is no second executor here: every command is created, prepared, confined, timed out and
 * cancelled by `Shell.Service`, exactly as the shell tool does it, and it goes through the same
 * `ShellAuthorize.prepare` step, so approval, external-directory authorization, sandbox roots and the
 * post-approval working-directory check cannot be skipped by the build path.
 *
 * The caller supplies the already-authorized project root and the compatible shell it resolved; this
 * function never guesses a root and never falls back to an unconfined run.
 */

export interface RunInput {
  readonly planID: TaskPlan.ID
  readonly context: Tool.Context
  readonly fs: FSUtil.Interface
  /** The authorized project directory, resolved by the caller from the session's location. */
  readonly root: string
  readonly platform: Platform
  readonly shell: string
  readonly timeout: number
  readonly executables?: ReadonlySet<string>
  readonly lookup?: (name: string) => string | undefined
  /** A narrower lifecycle for a change that only touches named modules or test classes. */
  readonly targets?: Targets
}

export const run = Effect.fn("BuildRun.run")(function* (input: RunInput) {
  const access = yield* FileAccess.Service
  const permission = yield* Permission.Service
  const environment = yield* Environment.Service
  const config = yield* Config.Service
  const shells = yield* Shell.Service
  const changeSet = yield* ChangeSet.Service

  return yield* BuildExecute.verify(
    {
      planID: input.planID,
      fs: input.fs,
      root: input.root,
      platform: input.platform,
      shell: input.shell,
      timeout: input.timeout,
      ...(input.executables === undefined ? {} : { executables: input.executables }),
      ...(input.lookup === undefined ? {} : { lookup: input.lookup }),
      ...(input.targets === undefined ? {} : { targets: input.targets }),
    },
    (prepared) =>
      Effect.gen(function* () {
        // A command that already failed unchanged is refused here for the same reason the shell
        // tool refuses it: the failure needs a diagnosis, not an identical rerun.
        yield* changeSet.checkCommand({ sessionID: input.context.sessionID, command: prepared.command }).pipe(
          Effect.mapError(
            (error) => new Error(`Build command was not retried unchanged: ${error.message}`),
          ),
        )
        const started = yield* shells.create(
          {
            command: prepared.command,
            cwd: prepared.cwd,
            timeout: prepared.timeout,
            shell: input.shell,
            metadata: { sessionID: input.context.sessionID },
          },
          (invocation) =>
            ShellAuthorize.prepare({ access, permission, environment, config }, invocation, input.context).pipe(
              Effect.asVoid,
            ),
        )
        const result = yield* shells.result(started)
        const output = ShellResult.output(result)
        yield* changeSet.recordCommand({
          sessionID: input.context.sessionID,
          command: prepared.command,
          failed: output.timeout === true || (output.exit !== undefined && output.exit !== 0),
        })
        return {
          status:
            output.timeout === true ? ("timeout" as const) : output.signal !== undefined ? ("killed" as const) : ("exited" as const),
          ...(output.exit === undefined ? {} : { exit: output.exit }),
          output: output.output,
          truncated: output.truncated,
          // The shell keeps the capture file, so the check points at durable evidence rather than the
          // tail this call happened to return.
          evidence: started.file,
        }
      }).pipe(
        Effect.mapError((error) =>
          error instanceof Error
            ? error
            : new Error(`Build command could not be started: ${prepared.command}`),
        ),
      ),
  )
})
