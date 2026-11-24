/**
 * Model-facing DOCX/PDF authoring. `Document` validates the section model and reopens the package
 * before this tool is allowed to write it, so a broken report reaches the model as an error.
 */
export * as DocumentTool from "./document.js"

import type { Context } from "@openbots/plugin/effect/plugin"
import { ToolFailure } from "@openbots/ai"
import { Effect, Schema } from "effect"
import { Document } from "../../document/report.js"
import { FileAccess } from "../../file-access.js"
import { FileMutation } from "../../file-mutation.js"
import { Permission } from "../../permission.js"
import { Protection } from "../../protection.js"

export const name = "document"

const Run = Schema.Struct({
  text: Schema.String.annotate({ description: "Text to write" }),
  bold: Schema.optional(Schema.Boolean),
  italic: Schema.optional(Schema.Boolean),
  underline: Schema.optional(Schema.Boolean),
  href: Schema.optional(Schema.String.annotate({ description: "An http, https or mailto link" })),
})

const Paragraph = Schema.Union([
  Schema.String,
  Schema.Struct({
    runs: Schema.Array(Run),
    align: Schema.optional(Schema.Literals(["left", "center", "right", "justify"])),
  }),
])

const Table = Schema.Struct({
  columns: Schema.Array(Schema.String),
  rows: Schema.Array(Schema.Array(Schema.String)),
})

const Section = Schema.Struct({
  heading: Schema.optional(Schema.String),
  headingLevel: Schema.optional(Schema.Literals([1, 2, 3, 4])),
  paragraphs: Schema.optional(Schema.Array(Paragraph)),
  bullets: Schema.optional(Schema.Array(Schema.String)),
  numbered: Schema.optional(Schema.Array(Schema.String)),
  table: Schema.optional(Table),
  pageBreakBefore: Schema.optional(Schema.Boolean),
  note: Schema.optional(Schema.String),
})

export const Input = Schema.Struct({
  path: Schema.String.annotate({ description: "Output path ending in .docx or .pdf; the file is created or replaced" }),
  format: Schema.optional(Schema.Literals(["docx", "pdf"]).annotate({ description: "Defaults to the path extension" })),
  title: Schema.String.annotate({ description: "Document title, stored in metadata and rendered as the first heading" }),
  subtitle: Schema.optional(Schema.String),
  author: Schema.optional(Schema.String),
  subject: Schema.optional(Schema.String),
  keywords: Schema.optional(Schema.Array(Schema.String)),
  header: Schema.optional(Schema.String),
  footer: Schema.optional(Schema.String),
  pageNumbers: Schema.optional(Schema.Boolean.annotate({ description: "Defaults to true" })),
  margins: Schema.optional(
    Schema.Struct({
      top: Schema.optional(Schema.Number),
      right: Schema.optional(Schema.Number),
      bottom: Schema.optional(Schema.Number),
      left: Schema.optional(Schema.Number),
    }).annotate({ description: "Inches; each edge defaults to 1" }),
  ),
  created: Schema.optional(Schema.String.annotate({ description: "ISO 8601 timestamp for metadata" })),
  sections: Schema.Array(Section).annotate({ description: "Report sections in document order" }),
})

export const Output = Schema.Struct({
  operation: Schema.Literal("document"),
  format: Schema.Literals(["docx", "pdf"]),
  target: Schema.String,
  resource: Schema.String,
  existed: Schema.Boolean,
  bytes: Schema.Number,
  title: Schema.String,
  headings: Schema.Number,
  paragraphs: Schema.Number,
  tables: Schema.Number,
  pages: Schema.optional(Schema.Number),
  verification: Schema.Struct({
    reopened: Schema.Boolean,
    checks: Schema.Array(Schema.Struct({ name: Schema.String, ok: Schema.Boolean })),
  }),
})
export type Output = typeof Output.Type

export const toModelContent = (output: Output) =>
  `${output.existed ? "Replaced" : "Created"} ${output.format === "docx" ? "Word document" : "PDF report"} ${output.resource} (${output.bytes} bytes): ${output.headings} headings, ${output.paragraphs} paragraphs, ${output.tables} tables${output.pages === undefined ? "" : `, ${output.pages} pages`}. Reopened and verified ${output.verification.checks.length} checks.`

export const Plugin = {
  id: "tool.document",
  effect: Effect.fn("DocumentTool.Plugin")(function* (ctx: Context) {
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
            "Writes a real Word document (.docx) or PDF report to the local filesystem. Provide a title and ordered sections with headings, paragraphs, bullet or numbered lists, tables, page breaks, a header, a footer and page numbers. DOCX supports bold/italic/underline runs, hyperlinks, table headers and document metadata. PDF uses the built-in Helvetica fonts, so text outside Latin-1 is replaced. Images, native charts, PowerPoint, macros and arbitrary Office editing are not supported; report those limitations instead of producing a misleading file.",
          input: Input,
          output: Output,
          execute: (input, context) =>
            Effect.gen(function* () {
              const extension = input.path.toLowerCase().split(".").pop() ?? ""
              const format: Document.DocumentFormat | undefined =
                input.format ?? (extension === "docx" || extension === "pdf" ? extension : undefined)
              if (format === undefined)
                return yield* Effect.fail(
                  new ToolFailure({
                    message: `A document path must end in .docx or .pdf, or format must name one: ${input.path}`,
                  }),
                )
              if (extension !== format)
                return yield* Effect.fail(
                  new ToolFailure({
                    message: `The path extension .${extension || "(none)"} does not match the requested ${format} format`,
                  }),
                )
              const target = yield* access.resolve({ path: input.path, kind: "file" }, context)
              yield* access.authorizeMutation([target], context)
              const spec: Document.Spec = {
                title: input.title,
                subtitle: input.subtitle,
                author: input.author,
                subject: input.subject,
                keywords: input.keywords,
                header: input.header,
                footer: input.footer,
                pageNumbers: input.pageNumbers,
                margins: input.margins,
                created: input.created,
                sections: input.sections,
              }
              const bytes = yield* Effect.try({
                try: () => Document.build(spec, format),
                catch: (error) =>
                  new ToolFailure({
                    message: error instanceof Error ? error.message : `Unable to build ${input.path}`,
                    error,
                  }),
              })
              const inspected = yield* Effect.try({
                try: () => Document.inspect(bytes, format),
                catch: (error) => new ToolFailure({ message: `Unable to reopen ${input.path}`, error }),
              })
              const verification = Document.verify(spec, inspected)
              if (!verification.ok) {
                const failed = verification.checks.filter((check) => !check.ok).map((check) => check.name)
                return yield* Effect.fail(
                  new ToolFailure({
                    message: `The generated ${format.toUpperCase()} did not pass structural verification: ${failed.join(", ")}`,
                  }),
                )
              }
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
              const output: Output = {
                operation: "document",
                format,
                target: written.target,
                resource: written.resource,
                existed: written.existed,
                bytes: bytes.byteLength,
                title: inspected.title ?? spec.title,
                headings: inspected.headings.length,
                paragraphs: inspected.paragraphs.length,
                tables: inspected.tables.length,
                pages: inspected.format === "pdf" ? inspected.pageCount : undefined,
                verification: {
                  reopened: true,
                  checks: verification.checks.map((check) => ({ name: check.name, ok: check.ok })),
                },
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
