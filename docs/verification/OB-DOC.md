# OB-DOC: document generation

Status: **Increment 2 complete for DOCX/PDF generation and structural verification.** Excel authoring
from Increment 1 is retained. PowerPoint, OCR, document editing/comparison, templates and real
Electron E2E remain open.

## What was already in the repository

| Capability | Existing implementation |
| --- | --- |
| XLSX build, update, inspect, CSV export | `packages/core/src/spreadsheet/workbook.ts` (ExcelJS) |
| Model-facing XLSX tool | `packages/core/src/tool/plugin/spreadsheet.ts` |
| DOCX/PDF text extraction | `packages/core/src/knowledge-text.ts` |
| PDF, DOCX, XLSX and PPTX preview | `packages/gui-extensions/src/file/artifact-view.tsx` and `@betteroffice` viewers |
| Mermaid and ECharts rendering/export | `packages/session-ui/src/components/visualization/*` |
| File authorization, protection and File Activity | `FileAccess`, `Protection`, `FileMutation` used by the spreadsheet tool |
| Artifact kinds and MIME types | `packages/util/src/artifact.ts` |

The new work does not add a document runtime, artifact store or viewer. It fills the confirmed gap:
there was no Word/PDF writer and the **Document & Excel** agent had no callable document tool.

## Implemented

### Unified DOCX/PDF section model

`packages/core/src/document/report.ts`

- One `Spec` for title, subtitle, author, subject, keywords, header, footer, page numbers, margins,
  creation timestamp and ordered sections.
- Sections support headings (levels 1–4), paragraphs, inline runs (bold, italic, underline and
  http/https/mailto links), bullet and numbered lists, tables, page breaks and notes.
- `validate` bounds section/text/table sizes, rejects control characters, unsupported heading
  levels, invalid margins and non-http links before either writer runs.
- `verify` performs structural checks after read-back: title, headings, paragraphs, table cells,
  header, footer and PDF page count. It does not claim visual verification.

### Word generation and extraction

`packages/core/src/document/docx.ts` writes an OOXML package directly:

- `[Content_Types].xml`, package/document relationships, core and app properties.
- Styles for title, subtitle, headings 1–4, lists, hyperlinks, tables, headers and footers.
- Paragraph runs with bold, italic, underline and external hyperlinks.
- Bullet and decimal numbering definitions.
- Tables with a shaded, bold header row and grid borders.
- Page breaks, configurable A4 margins, header text, footer text and a `PAGE` field.
- `inspect` reads the package back into title, metadata, headings, paragraphs, lists, tables,
  hyperlinks, header/footer text, image relationship targets and unsupported-feature notes.

Supported now: title/subtitle, headings, paragraphs, lists, tables, page breaks, headers, footers,
page numbers, hyperlinks, text formatting, table formatting, margins and document metadata.

Not supported: inline images, generated table of contents fields, comments, tracked changes,
macros, embedded objects, Word editing and round-trip preservation of arbitrary existing DOCX files.
`inspect` reports tracked changes, comments and embedded objects rather than silently dropping them.

### PDF generation and extraction

`packages/core/src/document/pdf.ts` writes a multi-page PDF with built-in Helvetica fonts:

- A4 pages with portrait orientation, configurable margins and automatic paragraph/table pagination.
- Headings, paragraphs, bullet/numbered lists, tables with wrapped cells and grid borders.
- Repeated header, footer and `Page N of M`.
- PDF metadata and Flate-compressed content streams.
- `inspect` reopens the file through `KnowledgeText.extract("pdf", …)` and counts page objects.

The PDF writer uses WinAnsi-compatible text. Characters outside Latin-1 are replaced and cannot be
represented; Unicode PDF embedding needs an embedded font and is not implemented. Images and native
charts are not supported in PDF reports.

### Model-facing tool and agent integration

`packages/core/src/tool/plugin/document.ts` registers the `document` tool with:

- `.docx`/`.pdf` path and format matching, so a text file cannot be written with a document extension.
- The same `FileAccess`, `Protection`, `Permission` and `FileMutation` path as the spreadsheet tool.
- Build → reopen → `Document.verify` before the write. A failed structural check is returned as a
  tool error and no file is written.
- A compact output with format, size, heading/paragraph/table counts, PDF page count and every
  verification check.

The tool is registered in `packages/core/src/plugin/internal.ts` and listed in the built-in
**Document & Excel** agent (`packages/core/src/builtin-agent.ts`), so that agent can now call it.

### ZIP reuse

`packages/core/src/document/zip.ts` is a dependency-free ZIP reader/writer. `KnowledgeText` now uses
its reader instead of keeping a second copy of the same central-directory parser. PDF extraction now
accepts both zlib-wrapped Flate streams (the PDF specification) and older raw-DEFLATE fixtures.

## Dependencies and storage

No dependency was added. The implementation uses:

- Bun's `deflateSync`/`inflateSync` and CRC32;
- the existing `htmlparser2` XML parser;
- the existing `KnowledgeText` PDF/DOCX reader;
- the existing ExcelJS spreadsheet path and `@betteroffice` preview viewers.

Two small sample artifacts are committed as evidence, not runtime data:

| Artifact | Size | SHA-256 |
| --- | --- | --- |
| `docs/verification/documents/sample-release-report.docx` | 5,654 bytes | `f0e2288287e6bad1b68706bf3a4d774fdf1b965a3e6d4f20016327fa110c1468` |
| `docs/verification/documents/sample-release-report.pdf` | 2,196 bytes | `1bc97f501e4f48d3e3043ef7f1df5d477878d4277f171492b8e8804474396e62` |

## Verification

Run from the package directory unless noted:

| Command | Result |
| --- | --- |
| `bun test test/document.test.ts test/document-tool.test.ts test/schedule-knowledge-text.test.ts` | 22 pass, 0 fail |
| `bun test test/spreadsheet.test.ts test/spreadsheet-tool.test.ts` | 11 pass, 0 fail |
| `bun test --conditions=browser src/components/visualization` (`packages/session-ui`) | 39 pass, 0 fail |
| `bun test test/location-layer.test.ts` | 16 pass, 5 skipped, 0 fail (tool registry inventory includes `document`) |
| `bun test test/builtin-agent.test.ts` | 10 pass, 0 fail |
| `bun run typecheck` (`packages/core`) | 2,156 files, no errors |
| `bun run check` (repository root) | 34/34 tasks successful; lint reports 0 errors (existing warnings only) |
| `unzip -t docs/verification/documents/sample-release-report.docx` | no errors in compressed data |
| `pdftotext -layout sample-release-report.pdf` | title, headings, table and footer extracted |
| `pdftotext -layout -f 2 -l 2 sample-release-report.pdf` | second page and `Page 2 of 2` extracted |

The DOCX sample contains 11 package parts, 5,510 bytes of `word/document.xml`, a title, 3 headings,
bullet and numbered lists, a 3×3 table, header/footer and a page field. The PDF sample has 2 pages
and reopens in Poppler's `pdftotext`.

Not verified:

- Microsoft Word opening or visual rendering (Office is not installed on this host).
- Electron artifact preview of the generated files.
- A model-driven Document & Excel conversation.
- macOS.

## Remaining doc work

- PowerPoint generation and extraction.
- OCR and scanned-document detection.
- DOCX/PDF editing, comparison and template registration.
- Native chart/image embedding in DOCX/PDF.
- Real Electron E2E scenarios A–M and screenshots.
- Formula recalculation and visual artifact review.
