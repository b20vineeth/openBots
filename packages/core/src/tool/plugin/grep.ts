export * as GrepTool from "./grep.js"

import type { Context } from "@openbots/plugin/effect/plugin"
import { ToolFailure } from "@openbots/ai"
import { Effect, Schema } from "effect"
import path from "path"
import { Environment } from "../../environment/index.js"
import { FileSystem } from "../../filesystem.js"
import { Location } from "../../location.js"
import { FileAccess } from "../../file-access.js"
import { Permission } from "../../permission.js"
import { Ripgrep } from "../../ripgrep.js"
import { RelativePath } from "../../schema.js"
import { SearchTargets } from "../search-targets.js"
import { ProjectRoots } from "../../project-roots.js"

export const name = "grep"

export const Input = Schema.Struct({
  pattern: FileSystem.GrepInput.fields.pattern
    .check(Schema.isMinLength(1, { message: "Pattern must not be empty" }))
    .annotate({
      description: "Regular expression or literal text to match in file contents.",
    }),
  path: Schema.optionalKey(RelativePath).annotate({
    description: "File or directory to search. Defaults to the current working directory.",
  }),
  scope: Schema.optionalKey(Schema.Literals(SearchTargets.Scope)).annotate({
    description:
      'Which folders to search. "location" (default) searches the working directory; "project" searches every source folder of this project. Ignored when `path` is set.',
  }),
  include: FileSystem.GrepInput.fields.include.annotate({
    description: 'Glob pattern to filter files (for example, "*.js" or "*.{ts,tsx}")',
  }),
  literal: FileSystem.GrepInput.fields.literal.annotate({
    description: "Treat `pattern` as exact text instead of a regular expression (default: false).",
  }),
  caseSensitive: FileSystem.GrepInput.fields.caseSensitive.annotate({
    description: "Use case-sensitive matching (default: true).",
  }),
  limit: FileSystem.GrepInput.fields.limit.annotate({
    description: `Maximum number of matching lines to return (default: ${FileSystem.DEFAULT_SEARCH_LIMIT})`,
  }),
})

export const Output = Schema.Array(FileSystem.Match)
type EncodedOutput = typeof Output.Encoded

/** Format raw search matches into concise model content. */
export const toModelContent = (matches: EncodedOutput, truncated = false, errors: readonly string[] = []) => {
  const lines = matches.length === 0 ? ["No matches found"] : [`Found ${matches.length} matches`]
  let current = ""
  for (const match of matches) {
    if (current !== match.entry.path) {
      if (current) lines.push("")
      current = match.entry.path
      lines.push(`${match.entry.path}:`)
    }
    lines.push(`  Line ${match.line}: ${match.text}`)
  }
  if (truncated)
    lines.push(
      "",
      `(Results are truncated: showing first ${matches.length} results. Consider using a more specific path or pattern.)`,
    )
  if (errors.length > 0) lines.push("", SearchTargets.incompleteNote(errors))
  return lines.join("\n")
}

/** Grep leaf that defaults its filesystem root to the active Location. */
export const Plugin = {
  id: "openbots.tool.grep",
  effect: Effect.fn("GrepTool.Plugin")(function* (ctx: Context) {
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
          description:
            "Search file contents using ripgrep's regular expression syntax or literal text matching. Use it to locate specific code, symbols, or text patterns, and narrow searches with `path` or `include`. Returns matching file paths, line numbers, and line previews.",
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              const source = { type: "tool" as const, messageID: context.messageID, id: context.id }
              const scope = input.scope ?? "location"
              const target = yield* access.resolve({ path: input.path ?? "." }, context)
              yield* access.authorizeExternal([target], context)
              yield* permission.assert({
                action: name,
                resources: [input.pattern],
                save: ["*"],
                metadata: {
                  root: ".",
                  path: input.path,
                  scope,
                  include: input.include,
                  literal: input.literal,
                  caseSensitive: input.caseSensitive,
                  limit: input.limit,
                },
                sessionID: context.sessionID,
                agent: context.agent,
                source,
              })
              if (input.path !== undefined || scope === "location") {
                const type = yield* Environment.typeFollowing(environment.files, target.absolute).pipe(
                  Effect.catchTag("Environment.NotFound", () =>
                    Effect.fail(new ToolFailure({ message: `Search path does not exist: ${input.path ?? "."}` })),
                  ),
                )
                if (type === undefined)
                  return yield* Effect.fail(
                    new ToolFailure({ message: `Search path does not exist: ${input.path ?? "."}` }),
                  )
              }
              const roots = yield* SearchTargets.resolve({
                requested: target,
                explicit: input.path !== undefined,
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
                  // A folder removed from disk is reported only when it was the one target asked for.
                  if (type === undefined) return []
                  const cwd = type === "directory" ? root.absolute : path.dirname(root.absolute)
                  return yield* ripgrep
                    .grep({
                      cwd,
                      pattern: input.pattern,
                      file: type === "file" ? path.basename(root.absolute) : undefined,
                      include: input.include,
                      literal: input.literal,
                      caseSensitive: input.caseSensitive,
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
                        result.map((match) =>
                          FileSystem.Match.make({
                            ...match,
                            entry: FileSystem.Entry.make({
                              ...match.entry,
                              // Location-relative, so a result from another source folder stays attributable.
                              path: RelativePath.make(
                                path.relative(location.directory, path.resolve(cwd, match.entry.path)),
                              ),
                            }),
                          }),
                        ),
                      ),
                    )
                }),
              )
              const incomplete = errors.filter((error): error is string => error !== undefined)
              return { matches: result.items, truncated: result.truncated, errors: incomplete }
            }).pipe(
              Effect.map((result) => ({
                output: result.matches,
                content: toModelContent(
                  result.matches.map((match) => ({
                    ...match,
                    entry: { ...match.entry, path: path.resolve(location.directory, match.entry.path) },
                  })),
                  result.truncated,
                  result.errors,
                ),
                metadata: {
                  matches: result.matches.length,
                  truncated: result.truncated,
                  ...(result.errors.length > 0 ? { incomplete: true } : {}),
                },
              })),
              Effect.mapError((error) =>
                error instanceof ToolFailure
                  ? error
                  : error instanceof Ripgrep.InvalidPatternError
                    ? new ToolFailure({ message: `Invalid regex pattern: ${error.message}` })
                    : new ToolFailure({ message: `Unable to grep for ${input.pattern}`, error }),
              ),
            ),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
