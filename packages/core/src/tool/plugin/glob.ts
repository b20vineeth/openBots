export * as GlobTool from "./glob.js"

import { ToolFailure } from "@openbots/ai"
import type { Context } from "@openbots/plugin/effect/plugin"
import { Effect, Schema } from "effect"
import path from "path"
import { Environment } from "../../environment/index.js"
import { FileSystem } from "../../filesystem.js"
import { Location } from "../../location.js"
import { FileAccess } from "../../file-access.js"
import { Ripgrep } from "../../ripgrep.js"
import { RelativePath } from "../../schema.js"
import { Permission } from "../../permission.js"
import { SearchTargets } from "../search-targets.js"
import { ProjectRoots } from "../../project-roots.js"

export const name = "glob"

export const Input = Schema.Struct({
  pattern: FileSystem.GlobInput.fields.pattern.annotate({ description: "Glob pattern to match files against" }),
  path: Schema.optionalKey(RelativePath).annotate({
    description: "Directory to search. Defaults to the current working directory.",
  }),
  scope: Schema.optionalKey(Schema.Literals(SearchTargets.Scope)).annotate({
    description:
      'Which folders to search. "location" (default) searches the working directory; "project" searches every source folder of this project. Ignored when `path` is set.',
  }),
  hidden: FileSystem.GlobInput.fields.hidden.annotate({
    description: "Include hidden files and directories (default: false).",
  }),
  limit: FileSystem.GlobInput.fields.limit.annotate({
    description: `Maximum number of matching files to return (default: ${FileSystem.DEFAULT_SEARCH_LIMIT})`,
  }),
})

export const Output = Schema.Array(FileSystem.Entry)
type EncodedOutput = typeof Output.Encoded

/** Format raw search results into the concise line-oriented output models expect. */
export const toModelContent = (entries: EncodedOutput, truncated = false, errors: readonly string[] = []) => {
  const lines = entries.length === 0 ? ["No files found"] : entries.map((item) => item.path)
  if (truncated)
    lines.push(
      "",
      `(Results are truncated: showing first ${entries.length} results. Consider using a more specific path or pattern.)`,
    )
  if (errors.length > 0) lines.push("", SearchTargets.incompleteNote(errors))
  return lines.join("\n")
}

/** Glob leaf that defaults its filesystem root to the active Location. */
export const Plugin = {
  id: "openbots.tool.glob",
  effect: Effect.fn("GlobTool.Plugin")(function* (ctx: Context) {
    const environment = yield* Environment.Service
    const ripgrep = yield* Ripgrep.Service
    const location = yield* Location.Service
    const access = yield* FileAccess.Service
    const permission = yield* Permission.Service
    const projectRoots = yield* ProjectRoots.Service

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false },
          description: 'Search file paths using a glob pattern (examples: "**/*.ts", "src/**/*.tsx").',
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              const searchPath = input.path === "undefined" || input.path === "null" ? undefined : input.path
              const scope = input.scope ?? "location"
              const source = { type: "tool" as const, messageID: context.messageID, id: context.id }
              const target = yield* access.resolve({ path: searchPath ?? ".", kind: "directory" }, context)
              yield* access.authorizeExternal([target], context)
              yield* permission.assert({
                action: name,
                resources: [input.pattern],
                save: ["*"],
                metadata: {
                  root: searchPath ?? ".",
                  path: searchPath,
                  scope,
                  hidden: input.hidden,
                  limit: input.limit,
                },
                sessionID: context.sessionID,
                agent: context.agent,
                source,
              })
              if (searchPath !== undefined || scope === "location") {
                const type = yield* Environment.typeFollowing(environment.files, target.absolute).pipe(
                  Effect.catchTag("Environment.NotFound", () =>
                    Effect.fail(new ToolFailure({ message: `Search path does not exist: ${searchPath ?? "."}` })),
                  ),
                )
                if (type !== "directory")
                  return yield* Effect.fail(
                    new ToolFailure({ message: `Search path is not a directory: ${searchPath ?? "."}` }),
                  )
              }
              const roots = yield* SearchTargets.resolve({
                requested: target,
                explicit: searchPath !== undefined,
                scope,
                context,
                access,
                roots: projectRoots,
              })
              const limit = input.limit ?? FileSystem.DEFAULT_SEARCH_LIMIT
              // One slot per root, so the summary is assembled in root order instead of completion order.
              const errors: Array<string | undefined> = roots.map(() => undefined)
              const result = yield* SearchTargets.collect(roots, limit, (root, remaining, index) =>
                Effect.gen(function* () {
                  const type = yield* Environment.typeFollowing(environment.files, root.absolute).pipe(
                    Effect.catchTag("Environment.NotFound", () => Effect.succeed(undefined)),
                  )
                  // A folder removed from disk is reported only when it was the one folder asked for.
                  if (type !== "directory") return []
                  return yield* ripgrep
                    .glob({
                      cwd: root.absolute,
                      pattern: input.pattern,
                      hidden: input.hidden,
                      limit: remaining,
                      onIncomplete: (stderr) => Effect.sync(() => (errors[index] = stderr)),
                    })
                    .pipe(
                      Effect.timeoutOrElse({
                        duration: FileSystem.DEFAULT_SEARCH_TIMEOUT_MS,
                        orElse: () =>
                          Effect.fail(
                            new ToolFailure({
                              message: `Search timed out after ${FileSystem.DEFAULT_SEARCH_TIMEOUT_MS / 1_000} seconds. Consider using a more specific path or pattern.`,
                            }),
                          ),
                      }),
                      Effect.map((result) =>
                        result.map((entry) =>
                          FileSystem.Entry.make({
                            ...entry,
                            // Location-relative, so a result from another source folder stays attributable.
                            path: RelativePath.make(
                              path.relative(location.directory, path.resolve(root.absolute, entry.path)),
                            ),
                          }),
                        ),
                      ),
                    )
                }),
              )
              const incomplete = errors.filter((error): error is string => error !== undefined)
              return { entries: result.items, truncated: result.truncated, errors: incomplete }
            }).pipe(
              Effect.map((result) => ({
                output: result.entries,
                content: toModelContent(
                  result.entries.map((entry) => ({ ...entry, path: path.resolve(location.directory, entry.path) })),
                  result.truncated,
                  result.errors,
                ),
                metadata: {
                  count: result.entries.length,
                  truncated: result.truncated,
                  ...(result.errors.length > 0 ? { incomplete: true } : {}),
                },
              })),
              Effect.mapError((error) =>
                error instanceof ToolFailure
                  ? error
                  : new ToolFailure({ message: `Unable to find files matching ${input.pattern}`, error }),
              ),
            ),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
