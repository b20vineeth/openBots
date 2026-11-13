import { describe, expect, it } from "bun:test"
import ExcelJS from "exceljs"
import { Spreadsheet } from "../src/spreadsheet/workbook.js"

const load = async (bytes: Uint8Array) => {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(Buffer.from(bytes) as unknown as Parameters<ExcelJS.Workbook["xlsx"]["load"]>[0])
  return workbook
}

describe("Spreadsheet workbook", () => {
  it("writes several sheets with rows, formulas and merges that read back intact", async () => {
    const bytes = await Spreadsheet.build({
      sheets: [
        {
          name: "Summary",
          columns: [
            { header: "Metric", key: "metric", width: 28 },
            { header: "Count", key: "count", width: 12, numFmt: "0" },
          ],
          rows: [
            ["Passed", 128],
            ["Failed", 4],
            [{ formula: "SUM(B2:B3)", result: 132 }],
          ],
          freeze: { column: 0, row: 1 },
          autoFilter: true,
        },
        {
          name: "Cases",
          columns: [
            { header: "Id", key: "id" },
            { header: "Title", key: "title" },
          ],
          rows: [["OB-1", "login"], ["OB-2", "logout"]],
        },
      ],
    })

    const inspected = await Spreadsheet.inspect(bytes)
    expect(inspected.sheets.map((sheet) => sheet.name)).toEqual(["Summary", "Cases"])
    expect(inspected.sheets[0]?.rows).toEqual([
      ["Metric", "Count"],
      ["Passed", "128"],
      ["Failed", "4"],
      ["=SUM(B2:B3)"],
    ])
    expect(inspected.sheets[0]?.formulas).toEqual([{ cell: "A4", formula: "SUM(B2:B3)" }])
    expect(inspected.sheets[1]?.rowCount).toBe(3)

    const workbook = await load(bytes)
    const summary = workbook.getWorksheet("Summary")
    expect(summary?.getRow(1).font?.bold).toBeTrue()
    expect(summary?.views?.[0]).toMatchObject({ state: "frozen", ySplit: 1 })
    expect(summary?.autoFilter).toBeDefined()
    // The formula keeps its definition; the cached result is what Excel shows before recalculating.
    expect(summary?.getCell("A4").value).toMatchObject({ formula: "SUM(B2:B3)", result: 132 })
  })

  it("merges a range and reports it", async () => {
    const bytes = await Spreadsheet.build({
      sheets: [{ name: "Merged", rows: [["Report title"], ["body"]], merges: ["A1:B1"] }],
    })
    const inspected = await Spreadsheet.inspect(bytes)
    expect(inspected.sheets[0]?.merges).toContain("A1:B1")
    expect(inspected.sheets[0]?.rows[1]).toEqual(["body"])
  })

  it("applies header styling and alternating banding", async () => {
    const bytes = await Spreadsheet.build({
      sheets: [
        {
          name: "Banded",
          columns: [{ header: "Id", key: "id" }],
          rows: [["a"], ["b"], ["c"]],
          header: { bold: true, fill: "#DC2626", height: 22 },
          banding: { fill: "#F5F5F5" },
        },
      ],
    })
    const worksheet = (await load(bytes)).getWorksheet("Banded")
    expect(worksheet?.getRow(1).height).toBe(22)
    expect(worksheet?.getRow(1).fill).toMatchObject({ fgColor: { argb: "FFDC2626" } })
    expect(worksheet?.getRow(2).fill).toMatchObject({ fgColor: { argb: "FFF5F5F5" } })
    expect(worksheet?.getRow(3).fill).toBeUndefined()
  })

  it("refuses native charts instead of substituting an image", async () => {
    await expect(
      Spreadsheet.build({ sheets: [{ name: "Chart", rows: [[1]], charts: [{ type: "bar" }] }] }),
    ).rejects.toThrow("Native Excel charts are not supported")
  })

  it("refuses sheets Excel cannot address", async () => {
    await expect(Spreadsheet.build({ sheets: [{ name: "A/B", rows: [[1]] }] })).rejects.toThrow("character Excel refuses")
    await expect(
      Spreadsheet.build({ sheets: [{ name: "Same", rows: [[1]] }, { name: "same", rows: [[2]] }] }),
    ).rejects.toThrow("Duplicate worksheet name")
    await expect(Spreadsheet.build({ sheets: [{ name: "M", rows: [[1]], merges: ["not-a-range"] }] })).rejects.toThrow(
      "A1 notation",
    )
    await expect(Spreadsheet.build({ sheets: [] })).rejects.toThrow("at least one worksheet")
  })

  it("updates one sheet while leaving the others untouched", async () => {
    const original = await Spreadsheet.build({
      sheets: [
        { name: "Keep", rows: [["kept"]] },
        { name: "Edit", rows: [["before"]] },
      ],
    })
    const updated = await Spreadsheet.update(original, { sheets: [{ name: "Edit", rows: [["after"], ["second"]] }] })
    const inspected = await Spreadsheet.inspect(updated)
    expect(inspected.sheets.find((sheet) => sheet.name === "Keep")?.rows).toEqual([["kept"]])
    expect(inspected.sheets.find((sheet) => sheet.name === "Edit")?.rows).toEqual([["after"], ["second"]])
  })

  it("exports a worksheet as CSV with quoting", async () => {
    const bytes = await Spreadsheet.build({
      sheets: [{ name: "Rows", rows: [["plain", 'has,comma', 'has"quote']] }],
    })
    expect(await Spreadsheet.toCsv(bytes)).toBe('plain,"has,comma","has""quote"')
    await expect(Spreadsheet.toCsv(bytes, "Missing")).rejects.toThrow("Worksheet not found")
  })

  it("writes a large sheet without losing rows", async () => {
    const rows = Array.from({ length: 5_000 }, (_, index) => [index, `row-${index}`, { formula: `A${index + 1}*2` }])
    const bytes = await Spreadsheet.build({ sheets: [{ name: "Large", rows }] })
    const inspected = await Spreadsheet.inspect(bytes)
    expect(inspected.sheets[0]?.rowCount).toBe(5_000)
    expect(inspected.sheets[0]?.formulas).toHaveLength(5_000)
  })
})
