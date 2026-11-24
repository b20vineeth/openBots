# WP-R10 — built-in intelligence, code analysis and skills

Branch `feature/OB-intelligence`, base `origin/main@8a5c2039`. Host Windows 11 x64, Bun 1.4.4.
Captured 2026-11-23. **This work package is not complete.** Gate A (audit) and one Gate E capability are
delivered; Gates B–D and F–J are not.

## 1. Audit: what already exists

The brief's prerequisites ask for an inspection of `build_verify`, code indexing and context retrieval. All three
already exist, and this package extends them instead of adding parallel implementations.

| Concern | Authoritative component | State |
|---|---|---|
| Build/test detection (Maven, Gradle, Bun, npm, pnpm, yarn, Python, .NET, Flutter, Rust, Go) | `packages/core/src/build.ts` (459 lines, pure) | Implemented, incl. `mvnw`/`gradlew` wrapper preference per platform |
| Manifest collection with bounds, canonical root, skip evidence | `packages/core/src/build/collect.ts` | Implemented |
| Command execution, cancellation, stdout/stderr/exit capture | `packages/core/src/build/{execute,run,executable}.ts` | Implemented |
| Build evidence, quoting into the transcript | `packages/core/src/build/quote.ts`, `session/verification.ts` | Implemented |
| Incremental code index (files, symbols, imports, references) | `packages/core/src/code-index.ts` (1,113 lines) + `code-index/*` | Implemented: hashes, watcher, cancel, project ownership by directory containment |
| Reference resolution (confirmed vs ambiguous) | `packages/core/src/code-index/resolve.ts` | Implemented |
| SQLite persistence and schema versioning | `code_index_metadata`, `code_file`, `code_symbol`, `code_import`, `code_reference` tables | Implemented |
| Tree-sitter parsing | `packages/core/src/parser/*` (Java, TS, Python, …) | Implemented |
| Code search / context | existing code-index queries and session context | Implemented |

What did **not** exist: any derived relationship graph. The index answers "where is this declared / who references
it", but not "who calls this method, transitively", which is what impact analysis and RCA need.

## 2. What this package changed

### Bounded caller analysis (`CodeIndex.findCallers`)

New service method over the existing symbol/reference rows — no new table, no new framework:

- Input `{ projectID, directory, name, path?, depth?, limit? }`; `name` may be qualified (`UserService.findUserById`).
- Each level reuses the existing `findReferences` resolution, so **only call sites the resolver actually
  confirmed** become edges. Ambiguous and unresolved sites are not invented into edges.
- A call site's caller is its enclosing symbol, matched by the `enclosing` qualified name the parser records and by
  line containment; a call written outside any symbol stays a file-level site with no symbol and does not extend
  the traversal.
- Bounds: depth clamped to 1..4, call sites to 500, deduplicated by `path:line:column:name`. `truncated` says when
  a bound cut the result short; `depth` reports the clamped value actually used.
- The result carries a `note` stating exactly what is and is not resolved (reflection, string keys, DI containers and
  dynamic dispatch are not followed), so a caller list is never presented as execution-flow proof.

This is the prerequisite for INT-11/INT-12: impact analysis and RCA can now ask for callers of a symbol with
source locations instead of re-deriving them per request.

## 3. Verification

| Command | Result |
|---|---|
| `packages/core`: `bun test test/code-callers.test.ts` (new) | **4 pass, 0 fail** |
| `packages/core`: `bun test test/code-index.test.ts test/code-references.test.ts test/code-callers.test.ts test/build.test.ts` | **62 pass, 0 fail** |
| `packages/core`: `bun check --no-script` | no type errors in 1,146 files |
| repo root: `bun run check` | **34/34 tasks successful** |

`code-callers.test.ts` indexes a two-file Java project against a real temporary SQLite index (the same harness
`code-references.test.ts` uses) and asserts:

- a direct caller (`findProfile`) is reported with its path, kind, call-site line and `confirmed` resolution;
- `depth: 2` adds the transitive caller (`get` in `UserController`) and nothing else;
- `depth: 99, limit: 1` clamps depth to 4, returns one site and reports `truncated: true`;
- an unknown declaration yields no target and **no** callers rather than a guess.

No existing test was weakened or skipped; `code-index` and `code-references` suites still pass unchanged.

## 4. Requirement tracker

| ID | State |
|---|---|
| INT-01 build/test/verification | **Implemented already** by the `build` subsystem (detection, wrappers, execution, cancellation, exit codes, evidence); unchanged here |
| INT-02 codebase analysis | **Partial** — index + `codebase/overview.ts`; no module/framework inventory report |
| INT-03 Java source analysis | **Partial** — syntax-level symbols/references via the index |
| INT-04 Tree-sitter | **Implemented** for the supported languages (existing parsers) |
| INT-05 Eclipse JDT LS | Not started — no language-server adapter or lifecycle |
| INT-06 incremental indexing | **Implemented** (hashes, watcher, changed-file reindex, cancel, restart status) |
| INT-07 SQLite code index | **Implemented** (versioned schema, project isolation, recovery status) |
| INT-08 lightweight code graph | **Partial** — caller edges derived on demand with confidence; no persisted graph nodes/edges |
| INT-09 symbol and reference analysis | **Implemented** |
| INT-10 dependency analysis | **Partial** — `findImports`/importers only; no module dependency graph |
| INT-11 execution flow analysis | **Partial** — bounded caller traversal only, explicitly not a flow proof |
| INT-12 impact analysis | Not started — callers are the input, no impact report |
| INT-13 Spring Boot analysis | Not started |
| INT-14 SQL query analysis | Not started |
| INT-15 database schema analysis | Not started |
| INT-16 production log analysis | Not started |
| INT-17 root cause analysis | Not started |
| INT-18 automated test generation | Not started |
| INT-19 intelligent skill selection | No second registry added; selection work not started |
| INT-20 context optimization | Not started |
| INT-21 Context7 evaluation | Not started |
| INT-22…INT-26 (semantic search, embeddings, GraphRAG, Mermaid, ECharts) | Deferred (P1) |
| INT-27 chat search, INT-28 navigation/bookmarks, INT-29 quote selection, INT-30 long conversations | Not verified in this package |
| INT-31 intelligence security | **Partial** — caller queries inherit project-ownership authorization and are project-scoped; no redaction work added |
| INT-32 cross-platform verification | **Blocked** — macOS host unavailable |

## 5. What was not executed

- Mandatory scenarios: **IT-01…IT-18 are not new here**; IT-01/IT-02 (Maven/Gradle detection) and IT-08/IT-09
  (Java/TypeScript parsing) are covered by existing suites, not by a new run for this package. IT-31 (method caller
  analysis) is the capability added, and its four tests pass. IT-19…IT-30 and IT-32…IT-60 are not implemented.
- Stress programme (§36): **0 of 650 iterations**. No indexing, traversal, JDT LS, SQL, log, build or isolation loops
  were run.
- Performance benchmarks (§33): **none measured**. No numbers are claimed.
- Real application verification (§37): the desktop application was not launched; no screenshots.
- Packaged Windows (IT-59) and macOS (IT-60): **blocked** — no packaged artefacts, no macOS host.

## 6. Next, in dependency order

1. **Gate D** — JDT LS adapter behind a bounded lifecycle, degrading to the current syntax index when unavailable;
   this is what makes Java/Spring relationships semantic rather than syntactic.
2. **Gate E** — persist graph edges (contains/imports/extends/implements/calls) derived from the same rows, with the
   `confirmed`/`inferred` classification `findCallers` already applies, then impact analysis on top.
3. **Gate F** — SQL parsing and log/exception correlation, then RCA assembled from evidence.
4. **Gate G** — skill selection wired to the existing registry (no second registry) and test generation verified
   through the existing `build` subsystem.

---

# WP-R10 continuation — caller analysis reachable from an agent (this branch)

Branch `fix/OB-code-intelligence`, worktree `.w/r10`, base `origin/main@03ace4c6`. Host Windows 11 x64,
Bun 1.4.4. Captured 2026-11-23.

## 1. Prerequisites

- PR #156 is in `main` as `cb044bee`, including the audit and the `CodeIndex.findCallers` capability
  described above.
- `packages/core/src/code-index.ts`, `code-index/schema.ts` and `test/code-callers.test.ts` exist as
  reported and are unchanged.
- WP-R07 and WP-R08 are **not complete**; the blockers recorded in their reports stand. Everything
  below is independent of them: it uses the existing index, tool registry and permission model only.

## 2. The defect

`findCallers` was implemented, bounded (depth clamped to 1–4), cycle-safe and tested — **and reachable
from nothing but its own tests.** The registered code tools were `code_find_definition`,
`code_find_references`, `code_find_imports`, `code_find_symbol`, `code_list_symbols`,
`code_get_symbol_context`, `code_find_spring_endpoints`, `code_repository_overview`,
`code_sql_analyze`, `code_index_project`, `code_get_index_status` and `code_parse_file`: no caller
tool, and no built-in agent naming one. The brief's own rule applies exactly here — a core service
method is not complete when no authorized agent execution path can reach it.

## 3. Implemented

`code_find_callers` in `packages/core/src/tool/plugin/code.ts`, built on the existing service with no
new analysis code:

- input `name` (optionally `Class.method`), optional `path`, `depth` (1–4) and `limit`;
- output carries the resolved target, every caller with its level, call site and enclosing symbol, the
  levels actually followed, and `truncated` when a bound stopped the walk;
- the description states what it cannot see (reflection, DI containers, proxies, dynamic dispatch) so an
  empty result is not read as proof that nothing calls the method;
- permission is asserted through the same `permissionFor` path as the other code tools, and project
  ownership is still enforced by `CodeIndex.authorize` (directory containment), unchanged.

The tool is also now recommended to the agents that judge impact — `coding`, `testing`, `code-review`,
`debugging`, `security`, `database`, `business-analyst` — beside `code_find_references`.

## 4. Verification

| Command (package directory) | Result |
| --- | --- |
| `packages/core`: `bun test test/tool-code.test.ts` | **11 pass, 0 fail** |
| `packages/core`: `bun test test/builtin-agent-tools.test.ts` | **3 pass, 0 fail** (registry contract) |
| `packages/core`: `bun run typecheck` | no type errors (2,140 files) |
| repo root: `bun run check` | **34/34 tasks successful**, lint 0 errors, 4,599 warnings (same baseline as `main`) |

The Spring trace fixture (controller → service → repository) now asserts the tool itself:
`code_find_callers { name: "UserRepository.find", depth: 2 }` returns `UserService.find` at level 1 and
`TraceController` at level 2, both `confirmed`, and reports "Levels followed: 2". The tool-registration
test lists `code_find_callers`, and the built-in-agent contract test proves the registry really holds
that name rather than the catalog merely naming it.

Measured on this host for the whole code-tool suite: 11 tests, ~0.9 s of reported test time on
small fixtures. That is a smoke measurement, **not** the INT-T25 large-repository benchmark, which was
not run and is not claimed.

## 5. Tracker updates

| Requirement | State |
| --- | --- |
| INT-01 Build/Test Verification | Existing implementation reused; not re-verified in this branch beyond `bun run check` |
| INT-02 codebase analysis — caller analysis | **VERIFIED** at the agent boundary (was service-only) |
| INT-08–INT-12 code graph | **PARTIALLY IMPLEMENTED** — callers/callees-by-depth and references exist; no persisted extends/implements/proxy graph, no impact set, no affected-test selection |
| INT-13 Spring Boot analysis | Existing endpoint extraction unchanged; no controller→service→repository→entity graph yet |
| INT-14–INT-16 SQL analysis | Existing `code_sql_analyze` unchanged (schema + plan, read-only); no CTE/join structure work added |
| INT-17 log analysis / INT-18 RCA | **NOT STARTED** |
| INT-19 test generation | **NOT STARTED** |
| INT-20 skill selection | Agents now name the caller tool; no intent-based capability routing added for the analysis skills |
| INT-21 context optimization | **NOT STARTED** |
| Context7 provider | **NOT STARTED** (depends on the unfinished WP-R08 contract) |
| INT-05 Eclipse JDT LS | **NOT STARTED** |
| Real Electron verification | **NOT EXECUTED** |
| macOS | **BLOCKED** — no host |

## 6. Remaining blockers

1. **WP-R08 is incomplete**, so the shared context-provider contract INT-21 and Context7 must reuse does
   not exist yet; implementing either now would create the second framework the brief forbids.
2. JDT LS, the persisted relationship graph, log analysis, RCA and test generation are each substantial
   features and remain unimplemented; the package is **not** VERIFIED.
3. No Electron workflow (A–F) was executed, and no large-repository benchmark was run.

---

# WP-R10 continuation — production log analysis and RCA (2026-11-24)

Branch `feature/OB-log-diagnostics`, base `origin/main@9c1add58`. Worktree `.w/verify`.

## 1. Confirmed gap closed

The earlier tracker correctly recorded INT-16/INT-17 and R10-07 as not started: no production-log
parser, no stack analysis, no grouped-error correlation and no evidence-based RCA existed in
`packages/core/src`. The existing verification service, build subsystem, `Investigation` hypotheses
and `SecretScrub` were reused instead of creating a parallel stack.

`code_log_analyze` is now registered in `packages/core/src/tool/plugin/code.ts`, backed by
`packages/core/src/log-analysis.ts` and the contract in `packages/schema/src/log-analysis.ts`.
The `log-diagnostics` skill is seeded and recommended to the debugging, code-review and security
agents. Full behavior and limits are documented in `doc/fix/intelligence/LOG-DIAGNOSTICS.md`.

## 2. Tracker correction

| Requirement | State on this branch | Evidence |
| --- | --- | --- |
| INT-16 production log analysis | **VERIFIED (generic infrastructure)** | Text/JSON parsing, timestamps, levels, services, IDs, redaction, grouping, correlation and bounds |
| INT-17 root cause analysis | **VERIFIED (evidence-based)** | Confirmed facts and hypotheses are separate; no cause is claimed without evidence |
| R10-07 production log RCA | **VERIFIED on branch, not yet on `main`** | `code_log_analyze`, 18 focused tests pass; core typecheck clean |

Marketplace log integrations (Kibana, CloudWatch, Splunk, etc.) remain out of scope and were not
implemented. Source lookup, reproduction and correction remain separate authorized steps; the
analysis itself is read-only.

## 3. Verification

| Command (package directory) | Result |
| --- | --- |
| `packages/core`: `bun test test/log-analysis.test.ts test/tool-code.test.ts` | **18 pass, 0 fail**, 115 assertions |
| `packages/core`: `bun run typecheck` | no type errors in 2,153 files across 2 projects |
| repo root: `bun run check` | recorded in the delivery report for this branch |

No Electron workflow was run in this worktree and macOS remains **BLOCKED** (no host). These are
not claimed as verified by the focused tests.

---

# WP-R10 continuation — agent-reachable impact analysis (2026-11-24)

Branch `feature/OB-code-impact`, base `origin/main@9c1add58`. Worktree `.w/verify`.

## 1. Confirmed gap

The earlier tracker recorded INT-12 as not started: callers and references existed, but no
agent-reachable impact set, affected-test selection or endpoint/test classification. The
`code_find_callers` tool answered "who calls this?", not "what does changing this affect?".

## 2. Implemented

`CodeIndex.analyzeImpact` composes the existing `findCallers` and `findReferences` paths and returns:

- confirmed direct and indirect callers;
- confirmed non-call references as potential impact;
- test call sites under test directories and test-file naming conventions;
- Spring Boot endpoints from parser metadata;
- importing files, unresolved counts, depth, truncation and an explicit limitation note.

The registered `code_analyze_impact` tool is recommended to the coding, testing, code-review,
debugging, security, database and business-analyst agents. The `codebase-java-analysis` skill now
starts change impact with this tool. No new database, index, scheduler or agent runtime was added.
Full behavior is documented in `doc/fix/intelligence/IMPACT-ANALYSIS.md`.

## 3. Tracker correction

| Requirement | State on this branch | Evidence |
| --- | --- | --- |
| INT-12 impact analysis | **VERIFIED (static, agent boundary)** | Direct/indirect callers, tests, endpoints and imports classified; 17 focused tests pass |
| INT-08–INT-11 graph | **PARTIAL** | Caller/reference edges are derived on demand; no persisted graph, callee traversal, overrides or implementations |
| INT-13 Spring Boot | **PARTIAL** | Existing endpoint extraction and new endpoint impact classification; no full layered flow graph |
| INT-17 log analysis / INT-18 RCA | **NOT ON THIS BRANCH** | Implemented separately on `feature/OB-log-diagnostics` (PR #177) |
| INT-19 test generation | **NOT STARTED** | No generator |
| INT-05 Eclipse JDT LS | **NOT STARTED** | No language-server adapter |
| Real Electron verification | **NOT EXECUTED** | No app launch in this worktree |
| macOS | **BLOCKED** | No host |

## 4. Verification

| Command (package directory) | Result |
| --- | --- |
| `packages/core`: `bun test test/code-callers.test.ts test/tool-code.test.ts` | **17 pass, 0 fail**, 122 assertions |
| `packages/core`: `bun test test/builtin-agent-tools.test.ts` | **3 pass, 0 fail**, 42 assertions |
| `packages/core`: `bun run typecheck` | no type errors in 2,149 files across 2 projects |

The Java fixture proves controller → service → repository caller classification, a test call site,
an endpoint and an importing file. It also proves that an unknown declaration produces no impact
instead of a guess. This does not prove runtime execution, test coverage or production behavior.
