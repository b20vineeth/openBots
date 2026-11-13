import fs from "node:fs/promises"
import path from "node:path"
import { describe, expect } from "bun:test"
import { Effect, Layer } from "effect"
import { AppNodeBuilder } from "@openbots/core/effect/app-node-builder"
import { makeLocationNode } from "@openbots/util/effect/app-node"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { Environment } from "@openbots/core/environment/index"
import { FileAccess } from "@openbots/core/file-access"
import { FileMutation } from "@openbots/core/file-mutation"
import { Location } from "@openbots/core/location"
import { Permission } from "@openbots/core/permission"
import { Protection } from "@openbots/core/protection"
import { AbsolutePath } from "@openbots/core/schema"
import { Session } from "@openbots/core/session"
import { Spreadsheet } from "@openbots/core/spreadsheet/workbook"
import { Tool } from "@openbots/core/tool"
import { SpreadsheetTool } from "@openbots/core/tool/plugin/spreadsheet"
import { location } from "./fixture/location"
import { withTempDir } from "./fixture/tmpdir"
import { testEffect } from "./lib/effect"
import { permissionLayer } from "./lib/permission"
import { executeTool, registerToolPlugin, toolDefinitions, toolIdentity } from "./lib/tool"

const it = testEffect(Layer.empty)

const sessionID = Session.ID.make("ses_spreadsheet_tool_test")

const spreadsheetNode = makeLocationNode({
  name: "test/spreadsheet-tool",
  layer: Layer.effectDiscard(registerToolPlugin(SpreadsheetTool.Plugin)),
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
        spreadsheetNode,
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

const call = (input: unknown, id = "call-spreadsheet") => ({
  sessionID,
  ...toolIdentity,
  call: { type: "tool-call" as const, id, name: "spreadsheet", input },
})

const report = {
  path: "report.xlsx",
  sheets: [
    {
      name: "Tests",
      columns: [
        { header: "Case", key: "case", width: 24 },
        { header: "Status", key: "status" },
      ],
      rows: [
        ["login", "passed"],
        ["checkout", "failed"],
      ],
      freeze: { column: 0, row: 1 },
      autoFilter: true,
      header: { bold: true },
    },
  ],
}

describe("spreadsheet tool", () => {
  it.live("registers with a schema for its input and its output", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const definitions = yield* toolDefinitions(yield* Tool.Service)
        const definition = definitions.find((tool) => tool.name === "spreadsheet")

        expect(definition).toBeDefined()
        expect(definition?.description).toContain("workbook")
      }).pipe(provide(tmp.path)),
    ),
  )

  it.live("writes a real workbook that reads back through the same parser", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const registry = yield* Tool.Service
        const result = yield* executeTool(registry, call(report))

        expect(result.status).toBe("completed")
        expect(result.output).toMatchObject({
          operation: "spreadsheet",
          existed: false,
          sheets: [{ name: "Tests", rows: 3, columns: 2 }],
        })
        expect(JSON.stringify(result.content)).toContain("Created workbook report.xlsx")

        // The file on disk is a real xlsx, not the spec echoed back: the reader parses it.
        const written = yield* Effect.promise(() => fs.readFile(path.join(tmp.path, "report.xlsx")))
        expect(written.subarray(0, 2).toString("latin1")).toBe("PK")
        const inspected = yield* Effect.promise(() => Spreadsheet.inspect(new Uint8Array(written)))

        expect(inspected.sheets).toHaveLength(1)
        expect(inspected.sheets[0]?.rows).toEqual([
          ["Case", "Status"],
          ["login", "passed"],
          ["checkout", "failed"],
        ])

        // Writing the same path again reports the replacement rather than a new file.
        const again = yield* executeTool(registry, call(report, "call-spreadsheet-again"))
        expect(again.status).toBe("completed")
        expect(again.output).toMatchObject({ existed: true })
      }).pipe(provide(tmp.path)),
    ),
  )

  it.live("refuses a chart instead of writing a workbook that cannot hold one", () =>
    withTempDir((tmp) =>
      Effect.gen(function* () {
        const registry = yield* Tool.Service
        const result = yield* executeTool(registry, call({ ...report, sheets: [{ ...report.sheets[0], charts: [{ type: "bar" }] }] }))

        expect(result.status).toBe("error")
        expect(result.error?.message).toContain("Native Excel charts are not supported")
        expect(
          yield* Effect.promise(() =>
            fs
              .access(path.join(tmp.path, "report.xlsx"))
              .then(() => true)
              .catch(() => false),
          ),
        ).toBe(false)
      }).pipe(provide(tmp.path)),
    ),
  )
})
