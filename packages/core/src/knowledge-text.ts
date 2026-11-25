export * as KnowledgeText from "./knowledge-text.js"

import type { Knowledge } from "@openbots/schema/knowledge"
import { readEntry } from "./document/zip.js"

/**
 * Text extraction, chunking, and keyword retrieval for uploaded knowledge documents.
 *
 * Extraction is dependency-free on purpose: the supported formats are read from their own bytes
 * (a DOCX is a zip with one XML part; a PDF is text between `BT`/`ET` operators). A document whose
 * text cannot be read reports a failure instead of indexing an empty document, so retrieval never
 * silently answers from nothing.
 */
export type Extraction = { readonly ok: true; readonly text: string } | { readonly ok: false; readonly message: string }

const textDecoder = new TextDecoder("utf-8")
const utf8Decoder = new TextDecoder("utf-8", { fatal: true })
const utf16leDecoder = new TextDecoder("utf-16le", { fatal: true })
const utf16beDecoder = new TextDecoder("utf-16be", { fatal: true })

const describe = (cause: unknown) => (cause instanceof Error ? cause.message : String(cause))

export function detect(name: string): Knowledge.FileKind | undefined {
  const extension = name.toLowerCase().split(".").pop()
  if (extension === "pdf") return "pdf"
  if (extension === "docx") return "docx"
  if (extension === "md" || extension === "markdown" || extension === "mdx") return "markdown"
  if (extension === "xlsx" || extension === "xlsm") return "xlsx"
  if (extension === "csv" || extension === "tsv") return "csv"
  if (extension === "txt" || extension === "text" || extension === "log") return "txt"
  return undefined
}

export function extract(kind: Knowledge.FileKind, bytes: Uint8Array): Extraction {
  if (kind === "txt" || kind === "markdown") return extractPlain(bytes)
  if (kind === "docx") return extractDocx(bytes)
  if (kind === "xlsx") return extractXlsx(bytes)
  // CSV and TSV are plain text: the delimiters already carry the table structure for retrieval.
  if (kind === "csv") return extractPlain(bytes)
  return extractPdf(bytes)
}

function extractPlain(bytes: Uint8Array): Extraction {
  const decoded = decodeText(bytes)
  if (!decoded.ok) return decoded
  // Markdown stays Markdown: headings, lists, and fences survive, only line endings are normalized.
  const text = decoded.text.replace(/\r\n?/g, "\n")
  // Tab and line breaks are the only control characters a text document may carry.
  if (/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))
    return { ok: false, message: "This file contains binary content, not text." }
  if (!text.trim()) return { ok: false, message: "This document is empty." }
  return { ok: true, text }
}

/** Reads text in the encoding its BOM names, and refuses bytes that are invalid in that encoding. */
function decodeText(bytes: Uint8Array): Extraction {
  if (bytes[0] === 0xff && bytes[1] === 0xfe) return decodeWith(utf16leDecoder, bytes.subarray(2))
  if (bytes[0] === 0xfe && bytes[1] === 0xff) return decodeWith(utf16beDecoder, bytes.subarray(2))
  if (bytes[0] === 0xef && bytes[1] === 0xbb && bytes[2] === 0xbf) return decodeWith(utf8Decoder, bytes.subarray(3))
  // Without a UTF-16 BOM, a NUL byte means the extension does not describe the content.
  if (bytes.includes(0)) return { ok: false, message: "This file contains binary content, not text." }
  return decodeWith(utf8Decoder, bytes)
}

function decodeWith(decoder: TextDecoder, bytes: Uint8Array): Extraction {
  try {
    return { ok: true, text: decoder.decode(bytes).replace(/^\uFEFF/, "") }
  } catch {
    return { ok: false, message: "This file contains invalid text encoding." }
  }
}

function extractDocx(bytes: Uint8Array): Extraction {
  let part: Uint8Array | undefined
  try {
    part = readEntry(bytes, "word/document.xml")
  } catch (cause) {
    return { ok: false, message: `This DOCX file could not be opened: ${describe(cause)}` }
  }
  if (!part) return { ok: false, message: "This DOCX file has no document text." }
  const xml = textDecoder.decode(part)
  const text = xmlToText(xml)
  if (!text.trim()) return { ok: false, message: "This DOCX file has no extractable text." }
  return { ok: true, text }
}

function xmlToText(xml: string) {
  return decodeEntities(
    xml
      .replace(/<w:tab\b[^>]*\/?>/g, "\t")
      .replace(/<w:(br|cr)\b[^>]*\/?>/g, "\n")
      .replace(/<\/w:p>/g, "\n")
      .replace(/<\/w:tc>/g, "\t")
      .replace(/<[^>]+>/g, ""),
  )
    .replace(/\r/g, "")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim()
}

function decodeEntities(text: string) {
  return text
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, code: string) => String.fromCodePoint(Number(code)))
    .replace(/&amp;/g, "&")
}

function extractXlsx(bytes: Uint8Array): Extraction {
  let workbook: Uint8Array | undefined
  try {
    workbook = readEntry(bytes, "xl/workbook.xml")
  } catch (cause) {
    return { ok: false, message: `This Excel workbook could not be opened: ${describe(cause)}` }
  }
  if (!workbook) return { ok: false, message: "This file is not an Excel workbook." }

  const names = sheetNames(textDecoder.decode(workbook))
  const sharedPart = safeEntry(bytes, "xl/sharedStrings.xml")
  const shared = sharedPart === undefined ? [] : sharedStrings(textDecoder.decode(sharedPart))
  const sheets: string[] = []
  // Worksheets are probed in workbook order, because the package names them sheet1..sheetN.
  for (let index = 1; index <= 64; index += 1) {
    const part = safeEntry(bytes, `xl/worksheets/sheet${index}.xml`)
    if (part === undefined) break
    const rows = sheetRows(textDecoder.decode(part), shared)
    if (rows.length > 0) sheets.push(`## ${names[index - 1] ?? `Sheet ${index}`}\n\n${rows.join("\n")}`)
  }
  if (sheets.length === 0) return { ok: false, message: "This Excel workbook has no readable cell text." }
  return { ok: true, text: sheets.join("\n\n") }
}

/** A missing optional part is normal; only a corrupt package is an error. */
function safeEntry(bytes: Uint8Array, name: string) {
  try {
    return readEntry(bytes, name)
  } catch {
    return undefined
  }
}

function sheetNames(xml: string) {
  const names: string[] = []
  const pattern = /<sheet\b[^>]*\bname="([^"]*)"/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(xml)) !== null) names.push(decodeEntities(match[1] ?? ""))
  return names
}

/** Shared strings hold the text of every `t="s"` cell once, in table order. */
function sharedStrings(xml: string) {
  const strings: string[] = []
  const pattern = /<si\b[^>]*?(?:\/>|>([\s\S]*?)<\/si>)/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(xml)) !== null) {
    const parts: string[] = []
    const runs = /<t\b[^>]*>([\s\S]*?)<\/t>/g
    let run: RegExpExecArray | null
    while ((run = runs.exec(match[1] ?? "")) !== null) parts.push(decodeEntities(run[1] ?? ""))
    strings.push(parts.join(""))
  }
  return strings
}

function sheetRows(xml: string, shared: ReadonlyArray<string>) {
  const rows: string[] = []
  const pattern = /<row\b[^>]*>([\s\S]*?)<\/row>/g
  let match: RegExpExecArray | null
  while ((match = pattern.exec(xml)) !== null) {
    const cells: string[] = []
    const cellPattern = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g
    let cell: RegExpExecArray | null
    while ((cell = cellPattern.exec(match[1] ?? "")) !== null) {
      const attributes = cell[1] ?? ""
      const column = columnIndex(/\br="([A-Z]+)\d+"/.exec(attributes)?.[1])
      // Padding keeps a sparse row's value in the column the workbook gave it.
      while (column !== undefined && cells.length < column) cells.push("")
      cells.push(cellText(attributes, cell[2] ?? "", shared))
    }
    const line = cells.join("\t").replace(/\t+$/, "")
    if (line.trim()) rows.push(line)
  }
  return rows
}

function cellText(attributes: string, body: string, shared: ReadonlyArray<string>) {
  const type = /\bt="([^"]+)"/.exec(attributes)?.[1]
  if (type === "s") return shared[Number(firstValue(body))] ?? ""
  if (type === "inlineStr") {
    const parts: string[] = []
    const runs = /<t\b[^>]*>([\s\S]*?)<\/t>/g
    let run: RegExpExecArray | null
    while ((run = runs.exec(body)) !== null) parts.push(decodeEntities(run[1] ?? ""))
    return parts.join("")
  }
  if (type === "b") return firstValue(body) === "1" ? "true" : "false"
  return decodeEntities(firstValue(body))
}

function firstValue(body: string) {
  return /<v\b[^>]*>([\s\S]*?)<\/v>/.exec(body)?.[1] ?? ""
}

function columnIndex(letters: string | undefined) {
  if (letters === undefined) return undefined
  return [...letters].reduce((total, letter) => total * 26 + letter.charCodeAt(0) - 64, 0) - 1
}

function extractPdf(bytes: Uint8Array): Extraction {
  // Latin-1 decoding keeps a 1:1 byte-to-character mapping, so stream offsets stay valid.
  const source = new TextDecoder("latin1").decode(bytes)
  if (!source.startsWith("%PDF")) return { ok: false, message: "This file is not a PDF." }

  const pieces: string[] = []
  let cursor = 0
  while (true) {
    const marker = source.indexOf("stream", cursor)
    if (marker < 0) break
    const dictionary = source.slice(Math.max(0, marker - 400), marker)
    let start = marker + "stream".length
    if (source[start] === "\r") start += 1
    if (source[start] === "\n") start += 1
    const end = source.indexOf("endstream", start)
    if (end < 0) break
    cursor = end + "endstream".length
    if (!dictionary.includes("/FlateDecode")) continue
    let decoded = ""
    try {
      decoded = new TextDecoder("latin1").decode(inflatePdf(bytes.subarray(start, end)))
    } catch {
      continue
    }
    pieces.push(contentStreamText(decoded))
  }

  const text = pieces
    .join("\n")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .trim()
  if (!text) return { ok: false, message: "No extractable text was found in this PDF. Image-only PDFs need OCR before upload." }
  return { ok: true, text }
}

/** Collects the strings that text-showing operators (`Tj`, `TJ`, `'`, `"`) draw. */
function contentStreamText(content: string) {
  const lines: string[] = []
  const blocks = content.includes("BT") ? content.split(/BT|ET/) : [content]
  for (const block of blocks) {
    let current = ""
    const operator = /\[((?:\\.|[^\]\\])*)\]\s*TJ|\(((?:\\.|[^\\)])*)\)\s*(?:Tj|'|")/g
    let match: RegExpExecArray | null
    while ((match = operator.exec(block)) !== null) {
      if (match[1] !== undefined) {
        const strings = /\(((?:\\.|[^\\)])*)\)/g
        let part: RegExpExecArray | null
        while ((part = strings.exec(match[1])) !== null) current += pdfString(part[1] ?? "")
      } else current += pdfString(match[2] ?? "")
      if (/(Tj|'|")\s*$/.test(match[0])) {
        lines.push(current)
        current = ""
      }
    }
    if (current) lines.push(current)
  }
  return lines.filter((line) => line.trim()).join("\n")
}

/** PDF FlateDecode streams are zlib-wrapped; older fixtures may hold raw DEFLATE. */
function inflatePdf(bytes: Uint8Array) {
  const copy = new Uint8Array(bytes)
  try {
    return Bun.inflateSync(copy, { windowBits: 15 })
  } catch {
    return Bun.inflateSync(copy, { windowBits: -15 })
  }
}

function pdfString(input: string) {
  return input.replace(/\\(n|r|t|b|f|\(|\)|\\|\d{1,3})/g, (_, escape: string) => {
    if (/^\d+$/.test(escape)) return String.fromCharCode(Number.parseInt(escape, 8))
    const named: Record<string, string> = { n: "\n", r: "\r", t: "\t", b: "\b", f: "\f" }
    return named[escape] ?? escape
  })
}

export type ChunkOptions = { readonly size?: number; readonly overlap?: number }

/** Splits text into overlapping chunks on paragraph and word boundaries. */
export function chunk(text: string, options: ChunkOptions = {}): Knowledge.Chunk[] {
  const size = options.size ?? 1_400
  const overlap = options.overlap ?? 150
  const chunks: Knowledge.Chunk[] = []
  let start = 0
  while (start < text.length) {
    let end = Math.min(text.length, start + size)
    if (end < text.length) {
      const boundary = lastBoundary(text, start, end)
      if (boundary > start + size / 2) end = boundary
    }
    const body = text.slice(start, end).trim()
    if (body) chunks.push({ index: chunks.length, text: body, offset: start })
    if (end >= text.length) break
    const next = Math.max(start + 1, end - overlap)
    start = next <= start ? end : next
  }
  return chunks
}

function lastBoundary(text: string, start: number, end: number) {
  const window = text.slice(start, end)
  const paragraph = window.lastIndexOf("\n\n")
  if (paragraph > 0) return start + paragraph
  const sentence = Math.max(window.lastIndexOf(". "), window.lastIndexOf("! "), window.lastIndexOf("? "))
  if (sentence > 0) return start + sentence + 1
  const space = window.lastIndexOf(" ")
  return space > 0 ? start + space : end
}

const STOP_WORDS = new Set(["a", "an", "and", "are", "as", "at", "be", "by", "for", "from", "in", "is", "it", "of", "on", "or", "that", "the", "to", "was", "were", "what", "when", "where", "which", "with"])

export function tokens(text: string): string[] {
  return text
    .toLowerCase()
    .split(/[^a-z0-9_+#.-]+/)
    .filter((token) => token.length > 1 && !STOP_WORDS.has(token))
}

/** Term-frequency score with a title boost and an exact-phrase bonus. */
export function score(query: ReadonlyArray<string>, title: string, body: string): number {
  if (query.length === 0) return 0
  const haystack = body.toLowerCase()
  const heading = title.toLowerCase()
  const length = Math.max(1, tokens(haystack).length)
  let total = 0
  for (const token of query) {
    let count = 0
    let index = haystack.indexOf(token)
    while (index >= 0) {
      count += 1
      index = haystack.indexOf(token, index + token.length)
    }
    const inTitle = heading.includes(token)
    if (count === 0 && !inTitle) continue
    total += count === 0 ? 1 : 1 + Math.log(count)
    if (inTitle) total += 2
  }
  const phrase = query.join(" ")
  if (phrase.length > 3 && haystack.includes(phrase)) total += 3
  return total / Math.sqrt(length)
}

/** A short window around the first query term so the caller sees why the hit matched. */
export function snippet(body: string, query: ReadonlyArray<string>, width = 220): string {
  const lower = body.toLowerCase()
  const index = query
    .map((token) => lower.indexOf(token))
    .filter((position) => position >= 0)
    .sort((left, right) => left - right)[0]
  if (index === undefined) return body.slice(0, width).trim()
  const start = Math.max(0, index - width / 3)
  const end = Math.min(body.length, start + width)
  return `${start > 0 ? "…" : ""}${body.slice(start, end).trim()}${end < body.length ? "…" : ""}`
}
