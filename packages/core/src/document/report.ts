/**
 * Format-neutral report generation. DOCX and PDF share one validated section model, so the tool
 * validates content before either writer runs and reads the result back through the same model.
 */
export * as Document from "./report.js"

import { Docx } from "./docx.js"
import { Pdf } from "./pdf.js"

export type DocumentFormat = "docx" | "pdf"

export type Align = "left" | "center" | "right" | "justify"

export type Run = {
  readonly text: string
  readonly bold?: boolean
  readonly italic?: boolean
  readonly underline?: boolean
  /** Only http, https and mailto links are written. */
  readonly href?: string
}

export type Paragraph = string | { readonly runs: ReadonlyArray<Run>; readonly align?: Align }

export type Table = {
  readonly columns: ReadonlyArray<string>
  readonly rows: ReadonlyArray<ReadonlyArray<string>>
}

export type Section = {
  readonly heading?: string
  readonly headingLevel?: 1 | 2 | 3 | 4
  readonly paragraphs?: ReadonlyArray<Paragraph>
  readonly bullets?: ReadonlyArray<string>
  readonly numbered?: ReadonlyArray<string>
  readonly table?: Table
  readonly pageBreakBefore?: boolean
  /** A paragraph that introduces the section, before its list and table. */
  readonly note?: string
}

export type Margins = {
  /** Inches. Each edge defaults to one inch. */
  readonly top?: number
  readonly right?: number
  readonly bottom?: number
  readonly left?: number
}

export type Spec = {
  readonly title: string
  readonly subtitle?: string
  readonly author?: string
  readonly subject?: string
  readonly keywords?: ReadonlyArray<string>
  readonly header?: string
  readonly footer?: string
  /** Defaults to true; the PDF writer always draws its footer text when one is given. */
  readonly pageNumbers?: boolean
  readonly margins?: Margins
  /** ISO 8601 timestamp stored in document metadata. Defaults to the current time. */
  readonly created?: string
  readonly sections: ReadonlyArray<Section>
}

export type Metadata = {
  readonly title?: string
  readonly author?: string
  readonly subject?: string
  readonly keywords?: ReadonlyArray<string>
}

export type Heading = { readonly level: number; readonly text: string }
export type ListItem = { readonly text: string; readonly ordered: boolean }
export type Link = { readonly text: string; readonly href: string }
export type InspectedTable = { readonly columns: number; readonly rows: ReadonlyArray<ReadonlyArray<string>> }

type CommonInspection = {
  readonly title?: string
  readonly metadata: Metadata
  readonly headings: ReadonlyArray<Heading>
  readonly paragraphs: ReadonlyArray<string>
  readonly lists: ReadonlyArray<ListItem>
  readonly tables: ReadonlyArray<InspectedTable>
  readonly hyperlinks: ReadonlyArray<Link>
  readonly headers: ReadonlyArray<string>
  readonly footers: ReadonlyArray<string>
  readonly warnings: ReadonlyArray<string>
  readonly unsupported: ReadonlyArray<string>
}

export type DocxInspection = CommonInspection & {
  readonly format: "docx"
  readonly images: ReadonlyArray<string>
}

export type PdfInspection = CommonInspection & {
  readonly format: "pdf"
  readonly pageCount: number
  readonly text: string
}

export type Inspection = DocxInspection | PdfInspection

export type VerificationCheck = { readonly name: string; readonly ok: boolean; readonly detail?: string }
export type Verification = { readonly ok: boolean; readonly checks: ReadonlyArray<VerificationCheck> }

const MAX_SECTIONS = 200
const MAX_TEXT = 20_000
const MAX_ROWS = 1_000
const MAX_COLUMNS = 20
const LINK = /^(https?:|mailto:)/i
const CONTROL = /[\u0000-\u0008\u000b\u000c\u000e-\u001f]/

export function paragraphText(paragraph: Paragraph): string {
  return typeof paragraph === "string" ? paragraph : paragraph.runs.map((run) => run.text).join("")
}

/** Refuses content that cannot be written faithfully instead of emitting a partial document. */
export function validate(spec: Spec) {
  if (!spec.title.trim()) throw new Error("A document needs a title")
  if (spec.title.length > 200) throw new Error("The document title is longer than 200 characters")
  for (const [label, value] of [
    ["subtitle", spec.subtitle],
    ["author", spec.author],
    ["subject", spec.subject],
    ["header", spec.header],
    ["footer", spec.footer],
  ] as const) {
    if (value !== undefined && value.length > MAX_TEXT) throw new Error(`The ${label} is too long`)
    if (value !== undefined && CONTROL.test(value)) throw new Error(`The ${label} contains a control character`)
  }
  if (spec.created !== undefined && Number.isNaN(Date.parse(spec.created)))
    throw new Error("The document creation time is not a valid ISO 8601 timestamp")
  if (spec.keywords !== undefined) {
    if (spec.keywords.length > 50) throw new Error("A document cannot have more than 50 keywords")
    for (const keyword of spec.keywords) {
      if (keyword.length > 200) throw new Error("A keyword is longer than 200 characters")
      if (CONTROL.test(keyword)) throw new Error("A keyword contains a control character")
    }
  }
  for (const [edge, inches] of Object.entries(spec.margins ?? {})) {
    if (typeof inches !== "number" || !Number.isFinite(inches) || inches < 0.25 || inches > 3)
      throw new Error(`The ${edge} margin must be between 0.25 and 3 inches`)
  }
  if (spec.sections.length > MAX_SECTIONS) throw new Error(`A document cannot have more than ${MAX_SECTIONS} sections`)
  for (const [index, section] of spec.sections.entries()) {
    const position = `Section ${index + 1}`
    if (section.heading !== undefined && (section.heading.length > 500 || CONTROL.test(section.heading)))
      throw new Error(`${position} has an invalid heading`)
    if (section.headingLevel !== undefined && ![1, 2, 3, 4].includes(section.headingLevel))
      throw new Error(`${position} has an unsupported heading level`)
    if (section.note !== undefined && (section.note.length > MAX_TEXT || CONTROL.test(section.note)))
      throw new Error(`${position} has an invalid note`)
    for (const paragraph of section.paragraphs ?? []) {
      const text = paragraphText(paragraph)
      if (text.length > MAX_TEXT) throw new Error(`${position} has a paragraph longer than ${MAX_TEXT} characters`)
      if (CONTROL.test(text)) throw new Error(`${position} has a paragraph with a control character`)
      if (typeof paragraph !== "string")
        for (const run of paragraph.runs) {
          if (run.text.length > MAX_TEXT) throw new Error(`${position} has a text run that is too long`)
          if (run.href !== undefined && !LINK.test(run.href))
            throw new Error(`${position} has a link that is not http, https or mailto`)
        }
    }
    for (const item of [...(section.bullets ?? []), ...(section.numbered ?? [])]) {
      if (item.length > MAX_TEXT) throw new Error(`${position} has a list item that is too long`)
      if (CONTROL.test(item)) throw new Error(`${position} has a list item with a control character`)
    }
    if (section.table !== undefined) {
      if (section.table.columns.length === 0) throw new Error(`${position} has a table without columns`)
      if (section.table.columns.length > MAX_COLUMNS)
        throw new Error(`${position} has a table with more than ${MAX_COLUMNS} columns`)
      if (section.table.rows.length > MAX_ROWS) throw new Error(`${position} has more than ${MAX_ROWS} table rows`)
      for (const cell of [...section.table.columns, ...section.table.rows.flat()]) {
        if (cell.length > MAX_TEXT) throw new Error(`${position} has a table cell that is too long`)
        if (CONTROL.test(cell)) throw new Error(`${position} has a table cell with a control character`)
      }
    }
  }
}

export function build(spec: Spec, format: DocumentFormat): Uint8Array {
  validate(spec)
  return format === "docx" ? Docx.build(spec) : Pdf.build(spec)
}

export function inspect(bytes: Uint8Array, format: DocumentFormat): Inspection {
  return format === "docx" ? Docx.inspect(bytes) : Pdf.inspect(bytes)
}

/** Structural checks only: the file reopened and every requested text block is present. */
export function verify(spec: Spec, inspected: Inspection): Verification {
  const checks: VerificationCheck[] = []
  const text =
    inspected.format === "pdf"
      ? inspected.text
      : [
          inspected.title ?? "",
          ...inspected.headings.map((heading) => heading.text),
          ...inspected.paragraphs,
          ...inspected.lists.map((item) => item.text),
          ...inspected.tables.flatMap((table) => table.rows.flat()),
          ...inspected.headers,
          ...inspected.footers,
        ].join("\n")
  const normalize = (value: string) =>
    value
      .replace(/[\u2018\u2019]/g, "'")
      .replace(/[\u201c\u201d]/g, '"')
      .replace(/[\u2013\u2014]/g, "-")
      .replace(/[\u2022\u00b7]/g, "-")
      .replace(/\u00a0/g, " ")
      .replace(/\s+/g, " ")
      .trim()
  const searchable = normalize(text)
  const present = (needle: string) => searchable.includes(normalize(needle))

  checks.push({ name: "document title", ok: inspected.title === spec.title || present(spec.title) })
  for (const [index, heading] of spec.sections.flatMap((section) => (section.heading ? [section.heading] : [])).entries()) {
    checks.push({ name: `heading ${index + 1}`, ok: present(heading), detail: heading })
  }
  for (const [index, paragraph] of spec.sections
    .flatMap((section) => section.paragraphs ?? [])
    .map(paragraphText)
    .entries()) {
    checks.push({ name: `paragraph ${index + 1}`, ok: present(paragraph) })
  }
  for (const [index, cell] of spec.sections
    .flatMap((section) => section.table?.rows.flat() ?? [])
    .entries()) {
    checks.push({ name: `table cell ${index + 1}`, ok: present(cell), detail: cell })
  }
  if (spec.header) checks.push({ name: "header", ok: present(spec.header) })
  if (spec.footer) checks.push({ name: "footer", ok: present(spec.footer) })
  if (inspected.format === "pdf") checks.push({ name: "page count", ok: inspected.pageCount > 0 })
  if (inspected.format === "docx" && inspected.unsupported.length > 0)
    checks.push({ name: "unsupported content", ok: false, detail: inspected.unsupported.join(", ") })
  return { ok: checks.every((check) => check.ok), checks }
}
