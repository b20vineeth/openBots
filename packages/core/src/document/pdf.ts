/**
 * PDF report authoring with the PDF built-in fonts. Text is laid out into pages and every page is
 * written as its own content stream, so the result reopens through the same PDF reader used for
 * uploaded knowledge instead of merely carrying a .pdf name.
 */
export * as Pdf from "./pdf.js"

import { KnowledgeText } from "../knowledge-text.js"
import type { PdfInspection, Spec, Table } from "./report.js"
import { paragraphText } from "./report.js"

const PAGE_WIDTH = 595.28
const PAGE_HEIGHT = 841.89
const BODY = 11
const LINE = 15
const TABLE = 9.5
const TABLE_LINE = 12
const decoder = new TextDecoder("latin1")

type Page = { readonly lines: string[]; y: number }

export function build(spec: Spec): Uint8Array {
  const margins = spec.margins ?? {}
  const top = (margins.top ?? 1) * 72
  const right = (margins.right ?? 1) * 72
  const bottom = (margins.bottom ?? 1) * 72
  const left = (margins.left ?? 1) * 72
  const width = PAGE_WIDTH - left - right
  const pages: Page[] = []
  let page = startPage(top)
  const nextPage = () => {
    pages.push(page)
    page = startPage(top)
  }
  const ensure = (height: number) => {
    if (page.y - height < bottom + 24) nextPage()
  }
  const line = (text: string, size: number, bold: boolean, x: number) => {
    page.lines.push(
      `BT /${bold ? "F2" : "F1"} ${size} Tf 1 0 0 1 ${number(x)} ${number(page.y)} Tm (${pdfString(text)}) Tj ET`,
    )
    page.y -= size * 1.35
  }
  const wrapped = (text: string, size: number, bold: boolean, maxWidth: number) =>
    wrap(text, size, bold, maxWidth)

  for (const paragraph of [spec.title, spec.subtitle].filter((value): value is string => Boolean(value))) {
    const size = paragraph === spec.title ? 22 : 13
    const lines = wrapped(paragraph, size, paragraph === spec.title, width)
    ensure(lines.length * size * 1.35 + 16)
    for (const text of lines) line(text, size, paragraph === spec.title, left)
    page.y -= paragraph === spec.title ? 10 : 18
  }

  for (const section of spec.sections) {
    if (section.pageBreakBefore) nextPage()
    if (section.heading) {
      const size = [0, 18, 14, 12, 11][section.headingLevel ?? 1] ?? 18
      page.y -= 10
      for (const text of wrapped(section.heading, size, true, width)) {
        ensure(size * 1.35 + 6)
        line(text, size, true, left)
      }
      page.y -= 4
    }
    if (section.note) drawParagraph(section.note, left, width, BODY, false, ensure, line)
    for (const item of section.paragraphs ?? []) {
      const text = paragraphText(item)
      const bold = typeof item === "string" ? false : item.runs.some((run) => run.bold === true)
      drawParagraph(text, left, width, BODY, bold, ensure, line)
      page.y -= 4
    }
    let number = 0
    for (const item of section.bullets ?? []) {
      const text = `•  ${item}`
      const lines = wrapped(text, BODY, false, width - 16)
      ensure(lines.length * LINE + 2)
      for (const part of lines) line(part, BODY, false, left + 14)
    }
    for (const item of section.numbered ?? []) {
      number += 1
      const lines = wrapped(`${number}.  ${item}`, BODY, false, width - 18)
      ensure(lines.length * LINE + 2)
      for (const part of lines) line(part, BODY, false, left + 16)
    }
    if (section.table) drawTable(page, section.table, left, width, ensure, line, nextPage)
  }
  pages.push(page)

  const footerText = spec.footer ?? ""
  const pageNumbers = spec.pageNumbers ?? true
  for (const [index, current] of pages.entries()) {
    if (spec.header)
      for (const text of wrap(spec.header, 9, false, width).slice(0, 2))
        current.lines.push(
          `BT /F1 9 Tf 1 0 0 1 ${number(left)} ${number(PAGE_HEIGHT - top + 14)} Tm (${pdfString(text)}) Tj ET`,
        )
    if (footerText || pageNumbers) {
      const label = `${footerText}${footerText && pageNumbers ? "  ·  " : ""}${pageNumbers ? `Page ${index + 1} of ${pages.length}` : ""}`
      current.lines.push(
        `BT /F1 9 Tf 1 0 0 1 ${number(left)} ${number(bottom - 18)} Tm (${pdfString(label)}) Tj ET`,
      )
    }
  }

  return serialize(spec, pages)
}

function startPage(top: number): Page {
  return { lines: [], y: PAGE_HEIGHT - top - 12 }
}

function drawParagraph(
  text: string,
  x: number,
  width: number,
  size: number,
  bold: boolean,
  ensure: (height: number) => void,
  line: (text: string, size: number, bold: boolean, x: number) => void,
) {
  const lines = wrap(text, size, bold, width)
  ensure(lines.length * size * 1.35 + 4)
  for (const value of lines) line(value, size, bold, x)
}

function drawTable(
  page: Page,
  table: Table,
  x: number,
  width: number,
  ensure: (height: number) => void,
  line: (text: string, size: number, bold: boolean, x: number) => void,
  nextPage: () => void,
) {
  const columns = table.columns.length
  const columnWidth = width / columns
  const rows: ReadonlyArray<ReadonlyArray<string>> = [
    table.columns,
    ...table.rows.map((row) => Array.from({ length: columns }, (_, index) => row[index] ?? "")),
  ]
  for (const [index, row] of rows.entries()) {
    const cellLines = row.map((cell) => wrap(cell, TABLE, index === 0, columnWidth - 8))
    const height = Math.max(...cellLines.map((cell) => cell.length)) * TABLE_LINE + 8
    ensure(height + 4)
    const top = page.y + 8
    const bottom = page.y - height + 8
    if (index === 0) page.lines.push(`0.86 0.89 0.95 rg ${number(x)} ${number(bottom)} ${number(width)} ${number(height)} re f 0 g`)
    for (let column = 0; column <= columns; column += 1) {
      const edge = x + columnWidth * column
      page.lines.push(`0.65 G 0.4 w ${number(edge)} ${number(bottom)} m ${number(edge)} ${number(top)} l S 0 G`)
    }
    page.lines.push(`0.65 G 0.4 w ${number(x)} ${number(top)} m ${number(x + width)} ${number(top)} l S 0 G`)
    page.lines.push(`0.65 G 0.4 w ${number(x)} ${number(bottom)} m ${number(x + width)} ${number(bottom)} l S 0 G`)
    let textY = page.y
    for (const [column, lines] of cellLines.entries()) {
      for (const [rowIndex, value] of lines.entries()) {
        page.lines.push(
          `BT /${index === 0 ? "F2" : "F1"} ${TABLE} Tf 1 0 0 1 ${number(x + columnWidth * column + 4)} ${number(textY - rowIndex * TABLE_LINE)} Tm (${pdfString(value)}) Tj ET`,
        )
      }
    }
    page.y = bottom - 4
    if (page.y < 48) nextPage()
  }
  page.y -= 8
}

function wrap(text: string, size: number, bold: boolean, width: number): string[] {
  const result: string[] = []
  for (const paragraph of text.replace(/\r\n?/g, "\n").split("\n")) {
    if (!paragraph) {
      result.push("")
      continue
    }
    let current = ""
    for (const word of paragraph.split(/\s+/)) {
      const candidate = current ? `${current} ${word}` : word
      if (measure(candidate, size, bold) <= width) {
        current = candidate
        continue
      }
      if (current) result.push(current)
      current = ""
      if (measure(word, size, bold) <= width) {
        current = word
        continue
      }
      let part = ""
      for (const character of word) {
        if (measure(part + character, size, bold) > width) {
          if (part) result.push(part)
          part = character
        } else part += character
      }
      current = part
    }
    if (current) result.push(current)
  }
  return result.length > 0 ? result : [""]
}

function measure(text: string, size: number, bold: boolean) {
  let units = 0
  for (const character of text) {
    if (character === " ") units += 0.27
    else if (/[A-Z0-9#%&@]/.test(character)) units += 0.62
    else if (/[.,:;!'|]/.test(character)) units += 0.28
    else units += 0.52
  }
  return units * size * (bold ? 1.04 : 1)
}

function number(value: number) {
  return value.toFixed(3).replace(/\.?0+$/, "")
}

function pdfString(value: string) {
  return latin1(value)
    .replace(/\\/g, "\\\\")
    .replace(/\(/g, "\\(")
    .replace(/\)/g, "\\)")
    .replace(/\r/g, "\\r")
    .replace(/\n/g, "\\n")
}

function latin1(value: string) {
  return value
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201c\u201d]/g, '"')
    .replace(/[\u2013\u2014]/g, "-")
    .replace(/\u2022/g, "*")
    .replace(/\u00b7/g, "-")
    .replace(/\u00a0/g, " ")
    .replace(/[^\u0020-\u007e\u00a0-\u00ff]/g, "?")
}

function serialize(spec: Spec, pages: ReadonlyArray<Page>) {
  const pageIds = pages.map((_, index) => 6 + index * 2)
  const objects: Uint8Array[] = [
    ascii("<< /Type /Catalog /Pages 2 0 R >>"),
    ascii(
      `<< /Type /Pages /Kids [${pageIds.map((id) => `${id} 0 R`).join(" ")}] /Count ${pages.length} >>`,
    ),
    ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>"),
    ascii("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>"),
    ascii(
      `<< /Title (${pdfString(spec.title)}) /Author (${pdfString(spec.author ?? "OpenBots")}) /Creator (OpenBots) /Producer (OpenBots) >>`,
    ),
  ]
  for (const [index, page] of pages.entries()) {
    const content = latin1Bytes(page.lines.join("\n"))
    const compressed = zlib(content)
    const pageId = 6 + index * 2
    const contentId = pageId + 1
    objects.push(
      ascii(
        `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${PAGE_WIDTH} ${PAGE_HEIGHT}] /Resources << /Font << /F1 3 0 R /F2 4 0 R >> >> /Contents ${contentId} 0 R >>`,
      ),
      concatenate([
        ascii(`<< /Length ${compressed.length} /Filter /FlateDecode >>\nstream\n`),
        compressed,
        ascii("\nendstream"),
      ]),
    )
  }

  const parts: Uint8Array[] = [ascii("%PDF-1.4\n%\xe2\xe3\xcf\xd3\n")]
  let offset = parts[0].length
  const offsets: number[] = []
  for (const [index, object] of objects.entries()) {
    const body = concatenate([ascii(`${index + 1} 0 obj\n`), object, ascii("\nendobj\n")])
    offsets.push(offset)
    parts.push(body)
    offset += body.length
  }
  const xrefOffset = offset
  let xref = `xref\n0 ${objects.length + 1}\n0000000000 65535 f \n`
  for (const position of offsets) xref += `${String(position).padStart(10, "0")} 00000 n \n`
  xref += `trailer\n<< /Size ${objects.length + 1} /Root 1 0 R /Info 5 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  parts.push(ascii(xref))
  return concatenate(parts)
}

/** PDF FlateDecode expects a zlib wrapper; Bun's deflateSync emits raw DEFLATE. */
function zlib(content: Uint8Array) {
  const raw = new Uint8Array(Bun.deflateSync(new Uint8Array(content), { windowBits: -15 }))
  const result = new Uint8Array(2 + raw.length + 4)
  result[0] = 0x78
  result[1] = 0x9c
  result.set(raw, 2)
  const checksum = adler32(content)
  new DataView(result.buffer).setUint32(2 + raw.length, checksum)
  return result
}

function adler32(bytes: Uint8Array) {
  let a = 1
  let b = 0
  for (const byte of bytes) {
    a = (a + byte) % 65521
    b = (b + a) % 65521
  }
  return ((b << 16) | a) >>> 0
}

function ascii(value: string) {
  const result = new Uint8Array(value.length)
  for (let index = 0; index < value.length; index += 1) result[index] = value.charCodeAt(index) & 0xff
  return result
}

function latin1Bytes(value: string) {
  const result = new Uint8Array(value.length)
  for (let index = 0; index < value.length; index += 1) result[index] = value.charCodeAt(index) & 0xff
  return result
}

function concatenate(parts: ReadonlyArray<Uint8Array>) {
  const total = parts.reduce((size, part) => size + part.length, 0)
  const result = new Uint8Array(total)
  let offset = 0
  for (const part of parts) {
    result.set(part, offset)
    offset += part.length
  }
  return result
}

/** Reopens the PDF through the existing reader and counts its page objects. */
export function inspect(bytes: Uint8Array): PdfInspection {
  if (bytes.length < 5 || decoder.decode(bytes.subarray(0, 5)) !== "%PDF-") throw new Error("This file is not a PDF")
  const source = decoder.decode(bytes)
  const pageCount = (source.match(/\/Type\s*\/Page(?![s])/g) ?? []).length
  const extraction = KnowledgeText.extract("pdf", bytes)
  if (!extraction.ok) throw new Error(extraction.message)
  return {
    format: "pdf",
    pageCount,
    text: extraction.text,
    metadata: {},
    headings: [],
    paragraphs: [],
    lists: [],
    tables: [],
    hyperlinks: [],
    headers: [],
    footers: [],
    warnings: [],
    unsupported: [],
  }
}
