import fs from "node:fs/promises"
import path from "node:path"
import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Document } from "@openbots/core/document/report"
import { Environment } from "@openbots/core/environment/index"
import { FileAccess } from "@openbots/core/file-access"
import { FileMutation } from "@openbots/core/file-mutation"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { Protection } from "@openbots/core/protection"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { Tool } from "@openbots/core/tool"
import { DocumentTool } from "@openbots/core/tool/plugin/document"
import { location } from "./fixture/location"
import { withTempDir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolDefinitions, toolIdentity } from "./lib/tool"

const it = testEffect(Layer.empty)
const sessionID = Session.ID.make("ses_document_tool_test")

const documentNode = makeLocationNode({
  name: "test/document-tool",
  layer: Layer.effectDiscard(registerToolPlugin(DocumentTool.Plugin)),
  deps: [Tool.node, FileAccess.node, FileMutation.node, Environment.node, Location.node, Permission.node, Protection.node],
})

const provide = (directory: string) =>
  Effect.provide(
    AppNodeBuilder.build(
      LayerNode.group([
        Tool.node,
        FileAccess.node,
        FileMutation.node,
        Environment.node,
        Location.node,
        Permission.node,
        Protection.node,
        documentNode,
      ]),
      [
        Permission.node.replace(permissionLayer({ assert: () => Effect.void })),
        Protection.node.replace(Protection.noopLayer),
        Location.node.replace(
          Layer.succeed(Location.Service, Location.Service.of(location({ directory: AbsolutePath.make(directory) }))),
        ),
      ],
    ),
  )

const call = (input: unknown, id = "call-document") => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id, name: "document", input },
})

const report = {
  path: "release-report.docx",
  title: "Release report",
  footer: "OpenBots",
  sections: [
    {
      heading: "Verification",
      paragraphs: ["All executed checks passed on Windows."],
      bullets: ["Core tests", "Typecheck"],
      table: {
        columns: ["Check", "Result"],
        rows: [
          ["Core tests", "Pass"],
          ["macOS", "Not tested"],
        ],
      },
    },
  ],
}

describe("document tool", () => {
  it.live("registers a document tool the model can select", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const definitions = yield* toolDefinitions(yield* Tool.Service)
        const definition = definitions.find((tool) => tool.name === "document")
        expect(definition).toBeDefined()
        expect(definition?.description).toContain("DOCX")
        expect(definition?.description).toContain("PDF")
      }).pipe(provide(tmp.path)),
    ),
  )

  it.live("writes a DOCX that reopens through the shared document service", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const registry = yield* Tool.Service
        const result = yield* executeTool(registry, call(report))

        expect(result.status).toBe("completed")
        expect(result.output).toMatchObject({
          operation: "document",
          format: "docx",
          title: "Release report",
          existed: false,
          verification: { reopened: true },
        })
        const written = yield* Effect.promise(() => fs.readFile(path.join(tmp.path, "release-report.docx")))
        expect(written.subarray(0, 2).toString("latin1")).toBe("PK")
        const inspected = Document.inspect(new Uint8Array(written), "docx")
        expect(inspected.tables[0]?.rows[1]).toEqual(["Core tests", "Pass"])

        const again = yield* executeTool(registry, call(report, "call-document-again"))
        expect(again.status).toBe("completed")
        expect(again.output).toMatchObject({ existed: true })
      }).pipe(provide(tmp.path)),
    ),
  )

  it.live("writes a PDF and reports its verified page count", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const registry = yield* Tool.Service
        const result = yield* executeTool(registry, call({ ...report, path: "release-report.pdf" }))

        expect(result.status).toBe("completed")
        expect(result.output).toMatchObject({ format: "pdf", pages: 1 })
        const written = yield* Effect.promise(() => fs.readFile(path.join(tmp.path, "release-report.pdf")))
        expect(written.subarray(0, 5).toString("latin1")).toBe("%PDF-")
        const inspected = Document.inspect(new Uint8Array(written), "pdf")
        expect(inspected.format).toBe("pdf")
        if (inspected.format === "pdf") expect(inspected.text).toContain("Verification")
      }).pipe(provide(tmp.path)),
    ),
  )

  it.live("refuses a mismatched extension before writing anything", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const registry = yield* Tool.Service
        const result = yield* executeTool(registry, call({ ...report, path: "release-report.txt" }))

        expect(result.status).toBe("error")
        expect(result.error?.message).toContain("must end in .docx or .pdf")
        expect(
          yield* Effect.promise(() =>
            fs
              .access(path.join(tmp.path, "release-report.txt"))
              .then(() => true)
              .catch(() => false),
          ),
        ).toBe(false)
      }).pipe(provide(tmp.path)),
    ),
  )
})
