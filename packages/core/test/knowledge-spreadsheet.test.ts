import { describe, expect, test } from "bun:test"
import { mkdtempSync } from "node:fs"
import { tmpdir } from "node:os"
import path from "node:path"
import { Effect, Layer } from "effect"
import { Global } from "@openbots/util/global"
import { LayerNode } from "@openbots/util/effect/layer-node"
import { ProjectV2ID } from "@openbots/schema/project-v2-id"
import { AppNodeBuilder } from "../src/effect/app-node-builder"
import { KnowledgeBase } from "../src/knowledge-base"
import { KnowledgeText } from "../src/knowledge-text"
import { Spreadsheet } from "../src/spreadsheet/workbook"

const encoder = new TextEncoder()
const directory = () => mkdtempSync(path.join(tmpdir(), "openbots-knowledge-sheet-"))

const run = <A, E>(data: string, effect: Effect.Effect<A, E, KnowledgeBase.Service>) =>
  Effect.runPromise(
    effect.pipe(
      Effect.provide(
        AppNodeBuilder.build(LayerNode.group([KnowledgeBase.node]), [
          Global.node.replace(Layer.succeed(Global.Service, Global.Service.of(Global.make({ data })))),
        ]),
      ),
    ),
  )

const upload = (name: string, bytes: Uint8Array) =>
  Effect.gen(function* () {
    const knowledge = yield* KnowledgeBase.Service
    return yield* knowledge.upload({ name, data: Buffer.from(bytes).toString("base64") })
  })

// Built with the same writer the spreadsheet tool uses, so the reader is exercised on a real package.
const workbook = () =>
  Spreadsheet.build({
    sheets: [
      {
        name: "Revenue",
        columns: [
          { header: "Quarter", key: "quarter" },
          { header: "Revenue", key: "revenue" },
        ],
        rows: [
          ["Q1", 1200],
          ["Q2", 1500],
        ],
      },
      { name: "Owners", rows: [["Owner", "Ada Lovelace"]] },
    ],
  })

describe("KnowledgeText spreadsheet detection", () => {
  test("recognizes Excel and delimited files by extension", () => {
    expect(KnowledgeText.detect("budget.xlsx")).toBe("xlsx")
    expect(KnowledgeText.detect("macro.xlsm")).toBe("xlsx")
    expect(KnowledgeText.detect("data.csv")).toBe("csv")
    expect(KnowledgeText.detect("data.tsv")).toBe("csv")
    expect(KnowledgeText.detect("notes.pdf")).toBe("pdf")
    expect(KnowledgeText.detect("image.png")).toBeUndefined()
  })
})

describe("KnowledgeText Excel extraction", () => {
  test("reads every worksheet's header and rows into tab-separated text", async () => {
    const result = KnowledgeText.extract("xlsx", await workbook())
    expect(result.ok).toBe(true)
    if (!result.ok) return
    expect(result.text).toContain("## Revenue")
    expect(result.text).toContain("Quarter\tRevenue")
    expect(result.text).toContain("Q1\t1200")
    expect(result.text).toContain("Q2\t1500")
    expect(result.text).toContain("## Owners")
    expect(result.text).toContain("Owner\tAda Lovelace")
  })

  test("refuses a file that is not a workbook instead of indexing nothing", () => {
    const result = KnowledgeText.extract("xlsx", encoder.encode("not a zip"))
    expect(result.ok).toBe(false)
    if (result.ok) return
    expect(result.message).toContain("Excel workbook")
  })
})

describe("KnowledgeText CSV extraction", () => {
  test("keeps delimited rows searchable", () => {
    expect(KnowledgeText.extract("csv", encoder.encode("quarter,revenue\nQ1,1200\nQ2,1500\n"))).toEqual({
      ok: true,
      text: "quarter,revenue\nQ1,1200\nQ2,1500\n",
    })
  })
})

describe("KnowledgeBase spreadsheet upload", () => {
  test("indexes an uploaded workbook and returns its cells from search", async () => {
    const result = await run(
      directory(),
      Effect.gen(function* () {
        const knowledge = yield* KnowledgeBase.Service
        const file = yield* upload("revenue.xlsx", yield* Effect.promise(workbook))
        return { file, hits: yield* knowledge.search({ query: "revenue quarter" }) }
      }),
    )

    expect(result.file.kind).toBe("xlsx")
    expect(result.file.index).toBe("indexed")
    expect(result.file.chunks.length).toBeGreaterThan(0)
    expect(result.hits.some((hit) => hit.id === result.file.id)).toBe(true)
  })

  test("indexes an uploaded CSV", async () => {
    const file = await run(directory(), upload("pipeline.csv", encoder.encode("stage,owner\nbuild,Ada\n")))
    expect(file.kind).toBe("csv")
    expect(file.index).toBe("indexed")
    expect(file.text).toContain("build,Ada")
  })
})

describe("KnowledgeBase duplicate detection", () => {
  test("refuses the same bytes twice in the same scope and names the existing document", async () => {
    const result = await run(
      directory(),
      Effect.gen(function* () {
        const knowledge = yield* KnowledgeBase.Service
        const first = yield* upload("runbook.md", encoder.encode("# Runbook\n\nRestart the worker.\n"))
        const duplicate = yield* Effect.flip(
          upload("runbook-copy.md", encoder.encode("# Runbook\n\nRestart the worker.\n")),
        )
        return { first, duplicate, files: yield* knowledge.files() }
      }),
    )

    expect(result.duplicate.message).toContain("already saved")
    expect(result.duplicate.message).toContain("runbook.md")
    expect(result.files).toHaveLength(1)
    expect(result.first.hash).toBeDefined()
  })

  test("keeps identical content when it belongs to a different scope", async () => {
    const result = await run(
      directory(),
      Effect.gen(function* () {
        const knowledge = yield* KnowledgeBase.Service
        const bytes = encoder.encode("# Shared\n\nSame text.\n")
        const globalFile = yield* upload("shared.md", bytes)
        const projectFile = yield* knowledge.upload({
          name: "shared.md",
          data: Buffer.from(bytes).toString("base64"),
          scope: "project",
          projectID: ProjectV2ID.make("prj_alpha"),
        })
        return { globalFile, projectFile }
      }),
    )

    expect(result.projectFile.id).not.toBe(result.globalFile.id)
  })
})
