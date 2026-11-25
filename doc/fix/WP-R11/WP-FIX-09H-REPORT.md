# WP-FIX-09H — Knowledge, Document and Visualization Closure

**Branch:** `fix/OB-knowledge-document-visualization-closure`
**Base:** `origin/main` at `fe43117c` (merge of PR #192)
**Implementation commit:** `a6392b8b` — `feat(knowledge): index Excel and CSV documents and refuse duplicate uploads`

## What was actually missing

This work started from the shipped source, not from the historical gap reports. Two concrete gaps were
found in the Knowledge Base document pipeline:

1. **Spreadsheet ingestion did not exist.** `KnowledgeText.detect` accepted only `pdf`, `docx`, `txt` and
   `markdown`, so an uploaded `.xlsx`, `.xlsm`, `.csv` or `.tsv` was rejected with "Unsupported file
   format" and its content could never be indexed or retrieved. Word, PDF and text ingestion already
   worked.
2. **Uploads had no identity.** Nothing compared uploaded bytes, so the same document could be stored
   repeatedly and every retrieval result carried duplicate passages.

Everything else in the requested surface already existed in the repository and was re-verified against
the source rather than rebuilt. That includes the note store, chunking and keyword retrieval, the context
orchestrator and its knowledge provider, DOCX/PDF authoring and verification, the ExcelJS workbook writer,
the Mermaid package and the ECharts visualization components.

## Implementation

- `packages/schema/src/knowledge.ts`
  - `FileKind` gains `xlsx` and `csv`.
  - `File` gains an optional `hash` (SHA-256 of the uploaded bytes). It is optional so documents written
    before this change still decode.
- `packages/core/src/knowledge-text.ts`
  - `detect` recognises `.xlsx`/`.xlsm` and `.csv`/`.tsv`.
  - `extractXlsx` reads the package directly with the existing ZIP reader: sheet names from
    `xl/workbook.xml`, shared strings from `xl/sharedStrings.xml`, and cells from each
    `xl/worksheets/sheetN.xml`. Shared strings, inline strings, booleans and numeric values are resolved,
    and a sparse cell is padded to the column its `r` attribute names, so a row keeps its real shape.
    Each sheet becomes a `## <sheet name>` section of tab-separated rows.
  - CSV and TSV reuse the existing plain-text path, because the delimiters already carry the table shape.
  - Extraction stays dependency-free and synchronous: no new package, no async ripple through the upload
    path.
- `packages/core/src/knowledge-base.ts`
  - Upload computes a SHA-256 of the bytes and refuses bytes already saved in the same scope
    (`scope` + `projectID`), naming the existing document. Identical content in a different project is
    still allowed, so project isolation is unchanged.
- `packages/core/src/context-orchestrator.ts` — the knowledge provider advertises `xlsx` and `csv`, so the
  retrieved context describes what it can actually return.
- `packages/protocol/src/groups/knowledge.ts` — the upload endpoint description names Excel and CSV and
  documents the duplicate refusal. `packages/protocol/openapi.json` was regenerated; `check:generated`
  passes.
- `packages/app/src/knowledge/{model,screen,picker}.tsx` — the file picker accepts the new extensions and
  the validation message matches the server. `lint:changed` requires a touched GUI file to be wholly clean,
  so the pre-existing anti-slop debt in these three files was cleared at the same time: blank-line spacing,
  conditional empty-object spreads replaced by a base object plus a whole-object ternary, and the two nested
  ternaries in `model.ts` rewritten with `Match`.

## Verification

| Check | Command | Result |
| --- | --- | --- |
| New + existing knowledge suites | `bun test test/knowledge-spreadsheet.test.ts test/knowledge-base-upload.test.ts test/knowledge-text-encoding.test.ts test/context-orchestrator.test.ts` (from `packages/core`) | 27 pass, 0 fail |
| Knowledge, store, document, spreadsheet suites | `bun test test/knowledge.test.ts test/knowledge-store.test.ts test/schedule-knowledge-text.test.ts test/document.test.ts test/spreadsheet.test.ts` | 49 pass, 0 fail |
| Full lint, namespace and typecheck | `bun run check` (repository root) | 34/34 tasks, exit 0 |
| Generated OpenAPI is current | `bun run check:generated` (from `packages/protocol`) | exit 0 |
| Anti-slop scan of changed GUI files | `bun run lint:changed origin/main` | 0 problems in 3 changed files |
| Local CI mirror | `bun run verify:local` | FAILED on 3 steps; see below |

The Excel test builds a workbook with the repository's own `Spreadsheet.build` writer and then extracts it
with `KnowledgeText.extract`, so the reader is exercised on a real XLSX package rather than a hand-written
XML fixture.

## Status of the requested surface

| Area | Status | Evidence |
| --- | --- | --- |
| Word (DOCX) ingestion | VERIFIED | existing extractor, `knowledge-base-upload` test |
| PDF ingestion (text PDFs) | VERIFIED | existing extractor, `knowledge-base-upload` test |
| PDF ingestion (image-only) | PARTIAL | reports "needs OCR" instead of indexing nothing |
| Excel (XLSX/XLSM) ingestion | VERIFIED | new extractor, `knowledge-spreadsheet` test |
| CSV / TSV ingestion | VERIFIED | new extractor, `knowledge-spreadsheet` test |
| Duplicate upload detection | VERIFIED | new hash check, `knowledge-spreadsheet` test |
| Chunking and keyword retrieval | VERIFIED | existing `KnowledgeText.chunk`/`score`, tests |
| Automatic context retrieval | VERIFIED | `context-orchestrator` tests |
| Project-scoped isolation in retrieval | VERIFIED | `knowledge-base-upload`, `context-orchestrator` tests |
| Credential material kept out of model context | VERIFIED | `context-orchestrator` sensitive-hit test |
| DOCX authoring and reopen verification | VERIFIED | `document.test.ts`, `document-tool` |
| PDF authoring | PARTIAL | Latin-1 only; text outside Latin-1 is replaced |
| Spreadsheet authoring | PARTIAL | native charts are refused by design, not silently substituted |
| Mermaid rendering | VERIFIED | existing `packages/mermaid` package |
| ECharts visualization | VERIFIED | existing `packages/session-ui` visualization components |
| OCR for scanned documents | DEFERRED | would need a new native dependency |
| Semantic / embedding retrieval | DEFERRED | current retrieval is term-frequency scoring |
| GraphRAG-style traversal | DEFERRED | not present; out of P0 scope |
| Production Electron verification | NOT TESTED | not run in this work package |

## Deferred and why

The deferred items above are P1. Each needs a new dependency or a new subsystem (an OCR engine, an
embedding model and vector store, a graph index) rather than a correction to existing code, so they were
kept out of this branch instead of delaying the spreadsheet and duplicate-detection fixes.

## `verify:local` failures, and which are ours

`bun run verify:local` exited 1. It ran to completion (685.9 s) and passed dependencies, typecheck,
integration tests and the security suite. Three steps failed:

| Step | Failure | Ownership |
| --- | --- | --- |
| `lint-changed` | 73 pre-existing anti-slop problems in `picker.tsx` and `screen.tsx`, surfaced because the branch touches those files | **Fixed on this branch** — `lint:changed` now reports 0 problems |
| `unit-tests` | `@openbots/schema` `task-plan-status.test.ts`: 2 failures, "settled work never moves again" | **Pre-existing** — `git diff --stat origin/main` for the task-plan source and test is empty, so the failing code is byte-identical to `origin/main` |
| `environment` (preflight) | `bun script/environment-doctor.ts --json` exited 1 | **Pre-existing / environmental** — unrelated to this change; the doctor inspects the host toolchain |

`bun run check` (lint, namespace check and typecheck across 34 tasks) passes on this branch, and
`lint:changed` was re-run after the fixes and passes.

## Known limitations

- `extractXlsx` probes worksheets as `sheet1.xml` … `sheet64.xml` in package order and pairs them with the
  names in `xl/workbook.xml`. A workbook whose parts are numbered differently still yields its cell text,
  but the section headings fall back to `Sheet N`.
- The reader extracts cell text for retrieval. It does not preserve formulas, styling, comments, merges or
  pivot tables, which are not needed for search.
