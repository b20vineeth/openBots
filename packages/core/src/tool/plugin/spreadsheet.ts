/**
 * Model-facing XLSX authoring. The workbook itself is built by `Spreadsheet`, which validates the
 * spec before writing, so a refused spec reaches the model as a tool error rather than a broken file.
 */
export * as SpreadsheetTool from "./spreadsheet.js"

import type { Context } from "@openbots/plugin/effect/plugin"
import { ToolFailure } from "@openbots/ai"
import { Effect, Schema } from "effect"
import { FileAccess } from "../../file-access.js"
import { FileMutation } from "../../file-mutation.js"
import { Permission } from "../../permission.js"
import { Protection } from "../../protection.js"
import { Spreadsheet } from "../../spreadsheet/workbook.js"

export const name = "spreadsheet"

const Cell = Schema.Union([
  Schema.String,
  Schema.Number,
  Schema.Boolean,
  Schema.Null,
  Schema.Struct({ formula: Schema.String, result: Schema.optional(Schema.Number) }),
])

const Column = Schema.Struct({
  header: Schema.String.annotate({ description: "Column heading" }),
  key: Schema.String.annotate({ description: "Key the rows use for this column" }),
  width: Schema.optional(Schema.Number),
  numFmt: Schema.optional(Schema.String.annotate({ description: "Excel number format, for example `#,##0.00`" })),
})

const Sheet = Schema.Struct({
  name: Schema.String.annotate({ description: "Worksheet name, at most 31 characters" }),
  columns: Schema.optional(Schema.Array(Column).annotate({ description: "Declared columns, written as row 1" })),
  rows: Schema.optional(Schema.Array(Schema.Array(Cell)).annotate({ description: "Body rows in column order" })),
  merges: Schema.optional(Schema.Array(Schema.String).annotate({ description: "A1-notation merge ranges" })),
  freeze: Schema.optional(Schema.Struct({ column: Schema.Number, row: Schema.Number })),
  autoFilter: Schema.optional(Schema.Boolean),
  charts: Schema.optional(Schema.Array(Schema.Unknown)),
  header: Schema.optional(
    Schema.Struct({ bold: Schema.optional(Schema.Boolean), fill: Schema.optional(Schema.String), height: Schema.optional(Schema.Number) }),
  ),
  banding: Schema.optional(Schema.Struct({ fill: Schema.String })),
})

export const Input = Schema.Struct({
  path: Schema.String.annotate({ description: "Path of the workbook to write; a .xlsx file is created or replaced" }),
  sheets: Schema.Array(Sheet).annotate({ description: "Worksheets in workbook order" }),
})

export const Output = Schema.Struct({
  operation: Schema.Literal("spreadsheet"),
  target: Schema.String,
  resource: Schema.String,
  existed: Schema.Boolean,
  bytes: Schema.Number,
  sheets: Schema.Array(Schema.Struct({ name: Schema.String, rows: Schema.Number, columns: Schema.Number })),
})
export type Output = typeof Output.Type

/** The confirmation the model reads; it names the file and what was actually written into it. */
export const toModelContent = (output: Output) =>
  `${output.existed ? "Replaced" : "Created"} workbook ${output.resource} (${output.bytes} bytes): ${output.sheets
    .map((sheet) => `${sheet.name} ${sheet.rows}×${sheet.columns}`)
    .join(", ")}`

export const Plugin = {
  id: "tool.spreadsheet",
  effect: Effect.fn("SpreadsheetTool.Plugin")(function* (ctx: Context) {
    const access = yield* FileAccess.Service
    const fileMutation = yield* FileMutation.Service
    const permission = yield* Permission.Service
    const protection = yield* Protection.Service

    yield* ctx.tool
      .transform((editor) =>
        editor.add({
          name,
          options: { codemode: false, permission: "edit" },
          description:
            "Writes an Excel workbook (.xlsx) to the local filesystem. Provide worksheets with columns and rows, optionally with merges, frozen panes, an auto filter, header styling and banding. Native Excel charts are not supported: report the limitation instead of embedding an image of a chart.",
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              const target = yield* access.resolve({ path: input.path, kind: "file" }, context)
              yield* access.authorizeMutation([target], context)
              const spec: Spreadsheet.Spec = { sheets: input.sheets }
              const bytes = yield* Effect.tryPromise({
                try: () => Spreadsheet.build(spec),
                catch: (error) =>
                  new ToolFailure({
                    message: error instanceof Error ? error.message : `Unable to build ${input.path}`,
                    error,
                  }),
              })
              const inspected = yield* Effect.tryPromise({
                try: () => Spreadsheet.inspect(bytes),
                catch: (error) => new ToolFailure({ message: `Unable to read back ${input.path}`, error }),
              })
              yield* protection
                .assert({ mutations: [{ target, operation: "create" }], context })
                .pipe(
                  Effect.catchTag("Protection.RefusedError", (error) =>
                    Effect.fail(new ToolFailure({ message: error.message, error })),
                  ),
                )
              yield* permission.assert({
                action: "edit",
                resources: [target.resource],
                save: ["*"],
                sessionID: context.sessionID,
                agent: context.agent,
                source: { type: "tool", messageID: context.messageID, id: context.id },
              })
              const written = yield* fileMutation.write({ target, content: bytes })
              const output = {
                operation: "spreadsheet" as const,
                target: written.target,
                resource: written.resource,
                existed: written.existed,
                bytes: bytes.byteLength,
                sheets: inspected.sheets.map((sheet) => ({
                  name: sheet.name,
                  rows: sheet.rowCount,
                  columns: sheet.columnCount,
                })),
              }

              return { output, content: toModelContent(output) }
            }).pipe(
              Effect.mapError((error) =>
                error instanceof ToolFailure ? error : new ToolFailure({ message: `Unable to write ${input.path}`, error }),
              ),
            ),
        }),
      )
      .pipe(Effect.orDie)
  }),
}
