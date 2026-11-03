/**
 * Model-facing file-write leaf. Relative paths resolve within the active
 * Location. Absolute paths inside that Location are accepted, while explicit
 * absolute external paths retain mutation capability through a separate
 * external_directory approval before edit approval.
 */
export * as WriteTool from "./write.js"

import type { Context } from "@openbots/plugin/effect/plugin"
import { ToolFailure } from "@openbots/ai"
import { Effect, Exit, Schema } from "effect"
import { Bom } from "@openbots/util/bom"
import { ChangeSet } from "../../change-set.js"
import { Environment } from "../../environment/index.js"
import { FileMutation } from "../../file-mutation.js"
import { Formatter } from "../../formatter.js"
import { FileAccess } from "../../file-access.js"
import { Permission } from "../../permission.js"
import { Protection } from "../../protection.js"
import { fileDiff } from "./file-diff.js"

export const name = "write"

// TODO: Revisit whether model-facing mutation schemas should prefer absolute `filePath` naming for trained-in compatibility after evaluating model behavior.
export const Input = Schema.Struct({
  path: Schema.String.annotate({
    description: "Path to the file to write to",
  }),
  content: Schema.String.annotate({ description: "Content to write to the file" }),
})

export const Output = Schema.Struct({
  operation: Schema.Literal("write"),
  target: Schema.String,
  resource: Schema.String,
  existed: Schema.Boolean,
})
export type Output = typeof Output.Type

export const toModelContent = (output: Output) =>
  `${output.existed ? "Wrote" : "Created"} file successfully: ${output.resource}`

/** Deferred write UX integrations remain visible at the model-facing seam. */
// TODO: Publish watcher/file-edit events after watcher integration exists.
// TODO: Add snapshots / undo after design exists.
// TODO: Add LSP notification and diagnostics after LSP runtime exists.

export const Plugin = {
  id: "openbots.tool.write",
  effect: Effect.fn("WriteTool.Plugin")(function* (ctx: Context) {
    const access = yield* FileAccess.Service
    const changeSet = yield* ChangeSet.Service
    const fileMutation = yield* FileMutation.Service
    const environment = yield* Environment.Service
    const formatter = yield* Formatter.Service
    const permission = yield* Permission.Service
    const protection = yield* Protection.Service

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false, permission: "edit" },
          description:
            "Writes a file to the local filesystem, overwriting if one exists.\n\nMissing parent directories are created automatically.\n\nUse this tool to create new files or overwrite existing files. For partial changes, use the edit tool instead.",
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              const source = {
                type: "tool" as const,
                messageID: context.messageID,
                id: context.id,
              }
              const target = yield* access.resolve({ path: input.path, kind: "file" }, context)
              // A folder association widens where a file may live, not whether it may be overwritten.
              yield* access.authorizeMutation([target], context)
              const current = yield* FileMutation.readText(environment.files, target.absolute).pipe(
                Effect.catchTag("Environment.NotFound", () => Effect.undefined),
              )
              const next = Bom.split(input.content)
              const preview = fileDiff(target.resource, current?.text ?? "", next.text, current ? "modified" : "added")
              // Protected-path and uncommitted-work policy is decided before the tool's own edit
              // approval, so a refusal reads as policy rather than as a user decline.
              yield* protection
                .assert({ mutations: [{ target, operation: current ? "write" : "create" }], context })
                .pipe(
                  Effect.catchTag("Protection.RefusedError", (error) =>
                    Effect.fail(new ToolFailure({ message: error.message, error })),
                  ),
                )
              const reservation = yield* changeSet
                .reserve({
                  sessionID: context.sessionID,
                  context,
                  mutations: [
                    {
                      path: target.canonical,
                      resource: target.resource,
                      operation: current ? "modify" : "create",
                      before: current?.text ?? null,
                      after: next.text,
                    },
                  ],
                })
                .pipe(
                  Effect.catchTag("ChangeSet.RefusedError", (error) =>
                    Effect.fail(new ToolFailure({ message: error.message, error })),
                  ),
                )
              let landed = false
              return yield* Effect.gen(function* () {
                yield* permission.assert({
                  action: "edit",
                  resources: [target.resource],
                  save: ["*"],
                  metadata: { files: [preview] },
                  sessionID: context.sessionID,
                  agent: context.agent,
                  source,
                })
                const result = yield* fileMutation.writeTextPreservingBom({ target, content: input.content })
                landed = true
                const bom = (yield* FileMutation.readText(environment.files, target.absolute)).bom
                if (yield* formatter.file(target.absolute)) {
                  yield* FileMutation.syncTextBom(environment.files, target.absolute, bom)
                }
                return result
              }).pipe(
                Effect.onExit((exit) =>
                  landed || Exit.isSuccess(exit) ? Effect.void : changeSet.release(reservation),
                ),
              )
            }).pipe(
              Effect.map((output) => ({ output, content: toModelContent(output) })),
              Effect.mapError((error) => new ToolFailure({ message: `Unable to write ${input.path}`, error })),
            ),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
