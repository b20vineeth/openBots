# WP-FIX-08 — code intelligence, knowledge, context and documents

Windows 11 x64, 2026-11-24. Results below were produced on this host in this pass.

Like WP-FIX-07, this pass found the audited surface already implemented and passing. **No source change**
was made; inventing one would have been fabrication. The report records what the suites cover, what only
exists as code, and which approved technologies are absent.

## 1. Baseline

| Item | Value |
|---|---|
| Baseline | `origin/main` = `75f02cc7` |
| Stacked base | `fix/OB-unified-tool-discovery` @ `30b4b6ca` (PR #185, unmerged) |
| This branch | `fix/OB-code-intelligence-knowledge-documents` |
| Worktree | `.worktrees/OB-r11-fix` — reused; no install, no new worktree |

## 2. Existing components reused

| Area | Source | Size / note |
|---|---|---|
| Tree-sitter parsing | `core/src/parser/{ast,code}.ts`, `parser/extract/*` (per-language extractors incl. `go.ts`) | `web-tree-sitter@0.25.10` present; grammars installed here are `tree-sitter-bash` and `tree-sitter-powershell` |
| Code index | `core/src/code-index.ts`, `code-index/{ignore,resolve,schema,sql}.ts` | 831 lines; ignore rules, Java/JS/Go import resolution, SQL persistence schema |
| Knowledge Base | `core/src/knowledge.ts` (319), `knowledge-base.ts` (350), `knowledge-text.ts` (263) | entries, upload, text encoding |
| Documents | `core/src/document/{docx,pdf,report,zip}.ts` | 1,138 lines; `@betteroffice/docx@0.4.3`, `exceljs@4.4.0` installed |
| Context | `core/src/context-orchestrator` surface, `task-context.ts`, `knowledge-text.ts` | orchestrator plus task context |
| Codebase | `core/src/codebase/sql.ts` | graph/search persistence |
| Code intelligence tools | existing tool registry (`search-targets`, `read-filesystem`, parser-backed search) | — |

## 3. Confirmed defects

None in the audited surface. No implementation commit exists for this work package for that reason.

Approved technologies that are **absent** (recorded as gaps, not as defects in working code):

- **Eclipse JDT LS is not installed.** Java 21 (`21.0.12.1+1-LTS`) is available on this machine; no JDT LS
  distribution is present, and this work package must not download one without authorization. Java
  semantic analysis (definition, references, call hierarchy via LSP) is therefore unverified.
- **Java tree-sitter grammar is not installed** (only bash and powershell grammars are in the store), so
  syntax extraction for Java in this checkout cannot be exercised with the preferred parser.
- **Context7 has no module** anywhere in `packages/*/src` (carried over from WP-FIX-07).
- **P1 semantic search, GraphRAG and OCR are not implemented**; no embedding provider, no OCR engine.

## 4. Results

```
packages/core: code-index, document, document-tool, knowledge, knowledge-base-upload,
               knowledge-store, knowledge-text-encoding
  → 61 tests / 7 files: 61 pass, 0 fail, 2.4 s

packages/core: parser, parser-frameworks, parser-integration, search-targets, context-orchestrator
  → 60 tests / 5 files: 60 pass, 0 fail, 1.7 s

packages/core: test/parser (nested), test/codebase (nested)
  → 89 tests / 9 files: 88 pass, 1 skip, 0 fail, 1.5 s
```

Total: **209 tests, 0 failures**, covering parsing and framework detection, index ignoring/resolution,
knowledge storage/upload/encoding, document generation and the context orchestrator.

## 5. Status

| Area | Status |
|---|---|
| Project technology detection | PARTIAL — parser + framework suites; no production detection E2E |
| Source indexing, incremental indexing | PARTIAL — `code-index` suite; no production index/change/delete E2E |
| Tree-sitter | PARTIAL — parser suites; Java grammar absent here |
| Eclipse JDT LS, Java semantic analysis, call hierarchy | BLOCKED — no JDT LS distribution, no authorization to download |
| Lightweight code graph, provenance | PARTIAL — `codebase/sql` + suites |
| Symbol/reference search, change impact | PARTIAL — `search-targets`, `parser-integration`; no E2E |
| Spring Boot / SQL analysis | PARTIAL — parser framework detection; no Spring fixture run |
| Knowledge Base, provenance, context retrieval/ranking/budget/conflicts | PARTIAL — knowledge and orchestrator suites |
| Context7 | NOT IMPLEMENTED |
| Word generation, PDF, Excel | PARTIAL — DOCX/PDF unit suites; no production artifact open/validate E2E; Excel library present, generation not exercised in these suites |
| Document validation, templates | PARTIAL — report module + suites |
| Mermaid, ECharts, diagram export | NOT TESTED — no rendering/validation suite in this pass |
| Artifact Management | PARTIAL — registration paths exist; no production export run |
| Screenshot integration | PARTIAL — browser suites from earlier packages |
| Common Services SDK, multi-agent, scheduler integration | PARTIAL — through WP-FIX-05/06/07 |
| Project isolation, security regression | PARTIAL — index/ignore rules are project-scoped; no cross-project E2E |
| Production Electron E2E (scenarios A–R) | NOT TESTED in this pass |
| Semantic search, GraphRAG, OCR (P1) | DEFERRED — not implemented |
| macOS | BLOCKED — no host |

## 6. Blockers

1. JDT LS distribution and Java grammar absent; downloading them is out of scope without authorization.
2. Context7 unimplemented (dependency for scenarios H and O).
3. P1 semantic search, GraphRAG and OCR unimplemented — reported separately, not claimed.
4. macOS unavailable; GitHub Actions blocked by account billing (separate from local results).
