/**
 * XLSX authoring without a model in the loop. The tool and its tests both call these functions, so a
 * generated workbook is validated by the same parser that reads it back.
 *
 * ExcelJS writes the package itself. It cannot author native charts, so a chart request is refused
 * here instead of being replaced by a picture of a chart.
 */
export * as Spreadsheet from "./workbook.js"

import ExcelJS from "exceljs"

/** exceljs types its input against Node's `Buffer`; Bun's Buffer is the same value with a newer type. */
type LoadInput = Parameters<ExcelJS.Workbook["xlsx"]["load"]>[0]

const loadInput = (data: Uint8Array) => Buffer.from(data) as unknown as LoadInput

export type Cell = string | number | boolean | null | { readonly formula: string; readonly result?: number }

export type Column = {
  readonly header: string
  readonly key: string
  readonly width?: number
  readonly numFmt?: string
}

export type Sheet = {
  readonly name: string
  readonly columns?: ReadonlyArray<Column>
  readonly rows?: ReadonlyArray<ReadonlyArray<Cell>>
  /** A1-notation ranges, for example `["A1:D1", "A5:A5"]`. */
  readonly merges?: ReadonlyArray<string>
  readonly freeze?: { readonly column: number; readonly row: number }
  readonly autoFilter?: boolean
  readonly charts?: ReadonlyArray<unknown>
  /** Applied to the first row when the sheet declares columns. */
  readonly header?: { readonly bold?: boolean; readonly fill?: string; readonly height?: number }
  /** Alternating fill for body rows, starting with row 2 when columns are declared. */
  readonly banding?: { readonly fill: string }
}

export type Spec = { readonly sheets: ReadonlyArray<Sheet> }

export type Inspected = {
  readonly sheets: ReadonlyArray<{
    readonly name: string
    readonly rowCount: number
    readonly columnCount: number
    readonly rows: ReadonlyArray<ReadonlyArray<string>>
    readonly formulas: ReadonlyArray<{ readonly cell: string; readonly formula: string }>
    readonly merges: ReadonlyArray<string>
  }>
}

/** Refuses a spec the writer cannot honour rather than emitting a workbook that looks close enough. */
export function validate(spec: Spec) {
  if (spec.sheets.length === 0) throw new Error("A workbook needs at least one worksheet")
  const names = new Set<string>()
  for (const sheet of spec.sheets) {
    if (!sheet.name.trim()) throw new Error("Every worksheet needs a name")
    if (sheet.name.length > 31) throw new Error(`Worksheet name is longer than 31 characters: ${sheet.name}`)
    if (/[\\/?*[\]:]/.test(sheet.name)) throw new Error(`Worksheet name has a character Excel refuses: ${sheet.name}`)
    const key = sheet.name.toLowerCase()
    if (names.has(key)) throw new Error(`Duplicate worksheet name: ${sheet.name}`)
    names.add(key)
    if (sheet.charts !== undefined && sheet.charts.length > 0)
      throw new Error(
        "Native Excel charts are not supported by this writer. Report the limitation instead of embedding an image",
      )
    for (const range of sheet.merges ?? []) {
      if (!/^[A-Z]{1,3}[1-9][0-9]{0,6}(:[A-Z]{1,3}[1-9][0-9]{0,6})?$/.test(range))
        throw new Error(`Merge range is not A1 notation: ${range}`)
    }
  }
}

export async function build(spec: Spec): Promise<Uint8Array> {
  validate(spec)
  const workbook = new ExcelJS.Workbook()
  workbook.creator = "OpenBots"
  workbook.created = new Date(0)

  for (const sheet of spec.sheets) {
    const worksheet = workbook.addWorksheet(sheet.name)
    if (sheet.columns !== undefined && sheet.columns.length > 0) {
      worksheet.columns = sheet.columns.map((column) => ({
        header: column.header,
        key: column.key,
        width: column.width,
        style: column.numFmt === undefined ? undefined : { numFmt: column.numFmt },
      }))
      const header = worksheet.getRow(1)
      header.font = { bold: sheet.header?.bold ?? true }
      if (sheet.header?.fill !== undefined) header.fill = fill(sheet.header.fill)
      if (sheet.header?.height !== undefined) header.height = sheet.header.height
    }
    for (const row of sheet.rows ?? []) worksheet.addRow(row.map(cellValue))
    if (sheet.banding !== undefined) {
      const start = sheet.columns === undefined ? 1 : 2
      for (let index = start; index <= worksheet.rowCount; index += 2) worksheet.getRow(index).fill = fill(sheet.banding.fill)
    }
    for (const range of sheet.merges ?? []) worksheet.mergeCells(range)
    if (sheet.freeze !== undefined)
      worksheet.views = [{ state: "frozen", xSplit: sheet.freeze.column, ySplit: sheet.freeze.row }]
    if (sheet.autoFilter === true && worksheet.rowCount > 0)
      worksheet.autoFilter = {
        from: { row: 1, column: 1 },
        to: { row: worksheet.rowCount, column: Math.max(1, sheet.columns?.length ?? worksheet.columnCount) },
      }
  }

  return new Uint8Array(await workbook.xlsx.writeBuffer())
}

/** Applies a spec to an existing workbook, replacing only the worksheets it names. */
export async function update(existing: Uint8Array, spec: Spec): Promise<Uint8Array> {
  validate(spec)
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(loadInput(existing))
  for (const sheet of spec.sheets) {
    // Rewriting the named worksheet keeps its position, while the sheets this spec does not name are
    // left exactly as they were loaded.
    const found = workbook.getWorksheet(sheet.name) ?? workbook.addWorksheet(sheet.name)
    found.spliceRows(1, found.rowCount)
    if (sheet.columns !== undefined && sheet.columns.length > 0) {
      found.columns = sheet.columns.map((column) => ({
        header: column.header,
        key: column.key,
        width: column.width,
        style: column.numFmt === undefined ? undefined : { numFmt: column.numFmt },
      }))
    }
    for (const row of sheet.rows ?? []) found.addRow(row.map(cellValue))
  }
  return new Uint8Array(await workbook.xlsx.writeBuffer())
}

export async function inspect(bytes: Uint8Array): Promise<Inspected> {
  const workbook = new ExcelJS.Workbook()
  await workbook.xlsx.load(loadInput(bytes))
  const sheets: Inspected["sheets"][number][] = []
  workbook.eachSheet((worksheet) => {
    const rows: string[][] = []
    const formulas: { cell: string; formula: string }[] = []
    worksheet.eachRow({ includeEmpty: false }, (row) => {
      const values: string[] = []
      row.eachCell({ includeEmpty: true }, (cell) => {
        const value = cell.value
        if (value !== null && typeof value === "object" && "formula" in (value as object)) {
          const formula = String((value as { formula: string }).formula)
          formulas.push({ cell: cell.address, formula })
          values.push(`=${formula}`)
          return
        }
        values.push(value === null || value === undefined ? "" : cell.text)
      })
      rows.push(values)
    })
    sheets.push({
      name: worksheet.name,
      rowCount: worksheet.rowCount,
      columnCount: worksheet.columnCount,
      rows,
      formulas,
      merges: (worksheet.model as { readonly merges?: ReadonlyArray<string> }).merges ?? [],
    })
  })
  return { sheets }
}

/** CSV for one worksheet, quoting the values Excel would break on. */
export async function toCsv(bytes: Uint8Array, sheetName?: string): Promise<string> {
  const inspected = await inspect(bytes)
  const sheet = sheetName === undefined ? inspected.sheets[0] : inspected.sheets.find((item) => item.name === sheetName)
  if (sheet === undefined) throw new Error(`Worksheet not found: ${sheetName ?? ""}`)
  return sheet.rows
    .map((row) =>
      row
        .map((value) => (/[",\n]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value))
        .join(","),
    )
    .join("\n")
}

type CellWrite = string | number | boolean | null | { readonly formula: string; readonly result?: number }

function cellValue(cell: Cell): CellWrite {
  if (cell === null) return null
  if (typeof cell === "object") return cell.result === undefined ? { formula: cell.formula } : { formula: cell.formula, result: cell.result }
  return cell
}

function fill(color: string) {
  return { type: "pattern" as const, pattern: "solid" as const, fgColor: { argb: argb(color) } }
}

function argb(color: string) {
  const hex = color.replace("#", "").toUpperCase()
  if (!/^[0-9A-F]{6}$/.test(hex)) throw new Error(`Colour must be a six-digit hex value: ${color}`)
  return `FF${hex}`
}
