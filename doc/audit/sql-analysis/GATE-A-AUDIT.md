# Gate A — SQL Query & Schema Analysis: audit, corrections and design

Status: **Gate A complete, implementation not started.** Audit output plus a proposed design. No production
code, no drivers installed, no database connection opened. Base: `origin/main` at `904f6f5d`, branch
`feature/OB-sql-analysis`.

Reviewed first: the earlier audit at
`.worktrees/OB-sql-analysis/doc/design/sql-schema-analysis/GATE-A-INFRASTRUCTURE-AUDIT.md` (based on
`51733042`). Most of it still holds; three of its findings are now stale and corrected in §1.

## 1. Existing infrastructure (verified against `904f6f5d`)

| Area | Where | State |
| --- | --- | --- |
| SQL grammar and DDL extraction | `parser/grammar-wasm*`, `parser/grammars/tree-sitter-sql.wasm`, `parser/extract/sql.ts` | New since the earlier audit. Bundled tree-sitter-sql (PostgreSQL-flavoured WASM from a prebuild). Extracts `CREATE TABLE/VIEW/INDEX/TRIGGER/TYPE/SCHEMA` as symbols, and reports constructs it cannot represent (`AUTO_INCREMENT`, `DELIMITER`, `CREATE PROCEDURE`, `ON CONFLICT`, `ENGINE=`) through `unsupported` rather than guessing |
| Code index, SQL language | `code-index.ts`, `parser/symbol.ts` | `sql` is a first-class language: tables, views, indexes and triggers are indexed with content-hash incrementality, grammar-version invalidation and project authorisation; queryable through `find_symbol`, `list_symbols`, `get_symbol_context` |
| Model-facing code tools | `tool/plugin/code.ts` | `parse_file`, `find_symbol`, `find_definition`, `find_references`, `list_symbols`, `find_imports`, `get_symbol_context`, `index_project`, `get_index_status` — none SQL-specific, all usable for DDL |
| Database agent | `builtin-agent.ts:321` | Exists and is auto-routed (`sql`, `postgres`, `mysql`, `oracle`, `schema`, `migration` keywords). It declares `sql`, `schema-inspection`, `query-plan`, `migrations` as tools, and **none of those four is registered anywhere**, so it effectively has `read`, `grep`, `glob` and `shell` |
| External drivers | every `package.json` | None. Only `drizzle-orm` for OpenBots' own SQLite persistence. No `pg`, `mysql2`, `oracledb`, `tedious`, `better-sqlite3`, and no SQL parser package |
| Credentials | `credential.ts` with `credential/{keystore,envelope,sql}.ts` | Encrypted at rest; `all/get/create/activate/update/remove`, and a distinct-secret set used to scrub output that might echo one |
| OB-ENV | `environment/*` | Profiles plus `environment_variable`, `environment_default`, `environment_access_grant`; plugins already reject secret-looking options with "Use an OB-ENV variable and reference its name instead" |
| MCP and UTCP | `mcp/{client,stdio,socket-client,oauth,instructions}`, `tool/mcp.ts`, `utcp/{connection,manual,runtime}` | Generic external-tool protocols exist; the sanctioned route to a database server without a new transport |
| Database client safety | `permission/critical.ts`, `app/src/session/requests/permission-card-model.ts:571` | Database clients (`psql`, `mysql`, `sqlite3`, `sqlcmd`, `mongosh`, `redis-cli`) are detected for the permission card and some are critical actions — a prompt hint, not a security boundary |
| Reporting | `tool/plugin/spreadsheet.ts`, `spreadsheet/workbook.ts` | XLSX authoring exists; a formula cell is an explicit `{ formula }` object, distinct from a string cell |
| Diagrams | `packages/merman` (flowchart, gantt, gitgraph; `MAX_DIAGRAM_CELLS = 250_000`) plus the seed diagram skills | Mermaid render and export exist |
| Skills | `skill/seed.ts` and `skill/seed/*` | Folder-based seed registration through the normal importer |
| Sandbox, approval, audit | `Shell`, `ShellAuthorize`, `Permission` (audit, risk, fingerprint), `ChangeSet`, `task-context` | Reusable for any executable path |

Corrections to the earlier audit:

1. "No SQL parser or CST for any dialect" is **stale**: DDL-level parsing exists. What is still missing is a
   query-level CST (SELECT, JOIN, CTE, window) and any dialect-aware parser.
2. "Mermaid bounds live in `packages/session-ui/src/visualization` at 40 000 characters" is **stale**:
   that directory does not exist; Mermaid is `packages/merman`, bounded by `MAX_DIAGRAM_CELLS`.
3. "The Java skill does not exist" remains true for implementation; a Gate A audit now exists (PR #122), so
   the forward dependency is documented but unchanged.

## 2. Capability matrix

| Dialect | Offline DDL parse | Offline query analysis | Schema model | Read-only execution | Plan analysis |
| --- | --- | --- | --- | --- | --- |
| PostgreSQL | Yes (bundled grammar) | No | DDL only, no constraint inference | Not implemented | Not implemented |
| MySQL | Partial — dialect markers rejected | No | DDL only | Not implemented | Not implemented |
| SQL Server | Partial — T-SQL rejected | No | DDL only | Not implemented | Not implemented |
| Oracle | No — PL/SQL not in the grammar | No | No | Not implemented | Not implemented |
| SQLite | Yes (within the grammar's subset) | No | DDL only | Not implemented | Not implemented |

Rule for the skill: implemented, verified and supported are three different states. Only PostgreSQL DDL is
verified today.

## 3. Confirmed gaps

1. No query-level SQL analysis: nothing parses join structure, CTEs, window functions or subqueries into
   evidence; `extract/sql.ts` outlines DDL only.
2. No dialect detection or dialect-aware parsing; the grammar rejects MySQL, T-SQL and Oracle constructs
   instead of analysing them.
3. No dialect adapters, no drivers, no connection abstraction, no profiles, no read-only executor.
4. No schema model beyond symbols: no columns, keys, constraints or indexes as relationships, and no
   ingestion from migrations or entities.
5. The Database Agent's four declared tools do not exist.
6. No statement classification, so nothing distinguishes a read from a write or rejects multiple
   statements, writable CTEs, `SELECT INTO` or side-effecting functions.
7. No result handling policy: no row caps, masking, redaction, pagination or managed result artifacts.
8. No execution-plan ingestion or analysis.
9. No Java/entity mapping (blocked on the Java skill).
10. No reconciliation toolkit and no scheduled read-only diagnostics.
11. No CSV export path; a new exporter must not turn a data value into a formula.

## 4. SQL parser options

| Option | Verdict |
| --- | --- |
| Bundled tree-sitter-sql | Keep for DDL outline and table references. Its CST can also be walked for query structure, at no new dependency cost — the honest first choice for Gate B |
| `sql-parser-cst` | Candidate for real per-dialect query CSTs (PostgreSQL, MySQL, SQLite); licence and coverage must be verified in a Gate B spike, and it is not installed |
| `node-sql-parser` | Broader dialect list including T-SQL, weaker ranges; only if the spike above fails |
| Oracle and T-SQL | No production-grade JavaScript parser. Those adapters stay "lexer plus statement splitter, `parse: partial`" and may never claim semantic verification |

Every finding states which parse level produced it: `ddl-outline`, `query-cst` or `partial`.

## 5. Database adapter options

- Adapter interface per engine: `classify(cst)`, `hazards(cst)`, `explain(kind)`, `quoteIdent`, and
  `capabilities { readOnlyTxn, statementTimeout, rowCap, planFormat }`.
- Drivers if approved: `pg`, `mysql2`, `tedious`, `oracledb`, `better-sqlite3` or `bun:sqlite`. `oracledb`
  needs Oracle client libraries and will likely be unverifiable here, so it is reported as implemented but
  not verified, or not supported — decided explicitly.
- MCP-first alternative: a database MCP server reached through the existing client needs no new driver in
  the repository and inherits the MCP tool boundary. For Gate C this is the lower-risk default; native
  adapters are justified only where MCP cannot express read-only classification, cancellation or plan
  capture.
- No driver is enabled by default; a profile names an engine and the adapter is loaded dynamically.

## 6. MCP integration

`mcp/client.ts` with stdio and socket transports, plus `tool/mcp.ts`, already surface MCP tools to agents, so
a database MCP server arrives as ordinary tools under the same `Permission` assertions. The skill must map
a profile to a configured server, refuse profiles whose server is absent, and treat the server's own
read-only claim as unverified unless it reports one — local statement classification still runs first.

## 7. OB-ENV integration

A profile is metadata only: `{ id, name, engine, environment: local|development|qa|uat|production, host,
port, database, schema, username, credentialRef, tls, connectTimeoutMs, readOnly, allowedSchemas[], maxRows,
statementTimeoutMs }`. The password is a `credentialRef` resolved through `Credential.Service`, or an OB-ENV
variable name. Nothing in the skill folder, chat, logs or project configuration holds a plaintext secret,
and the credential store's secret set scrubs output. Profiles are project-scoped and not enumerable across
projects.

## 8. Read-only security architecture

Six independent layers, none trusted alone:

1. Offline by default: analysis tools never open a socket.
2. Classification from the CST, never keywords; a keyword pass may only deny, never allow. Refused:
   multiple statements, DML/DDL/MERGE/`CALL`, writable CTEs, `SELECT INTO`, `FOR UPDATE`, side-effecting
   functions from a per-dialect table, dynamic SQL, and anything that fails to parse.
3. Server-side enforcement: read-only transaction or session, least-privilege read account preferred,
   statement timeout and row cap applied by the engine where supported.
4. Scope checks: project plus profile plus allowed schemas plus `sql.execute.read`; production requires a
   separate per-session approval naming the profile.
5. Result policy: row cap, column selection, aggregate summaries, masking from the profile, full results
   only to a retained artifact, redaction before anything reaches the model.
6. Audit, cancellation and cleanup: every attempt recorded with profile, statement hash, scope and outcome;
   cancellation through the driver; connections closed on every exit path.

If a dialect cannot be classified safely, execution is denied and only offline analysis is offered.
Production writes are not implemented at all.

## 9. Proposed tool schemas

| Tool | Purpose | Notes |
| --- | --- | --- |
| `sql_analyze` | Offline: purpose, tables, columns, joins, filters, grouping, result shape, risks | No connection; line-accurate evidence plus parse level |
| `sql_validate` | Offline: syntax versus logic findings, dialect hazards | Confirmed syntax errors separated from potential logic problems |
| `sql_schema_model` | Schema graph from DDL, migrations, entities and optional metadata | Provenance per edge: declared, metadata or inferred |
| `db_query_readonly` | Execute one classified-READ statement against an authorised profile | Timeouts, row caps, masking, cancellation, audit |
| `db_explain` | Fetch and analyse a plan, estimated by default | `EXPLAIN ANALYZE` counts as execution and is refused on production |
| `db_compare` | Reconciliation: counts, keys, field differences, duplicates, referential integrity | Offline on supplied extracts, or read-only across two authorised profiles |

Each tool defines input and output schemas, authorisation scope, dialects, error taxonomy, timeout, output
limits, evidence format and security policy. No unrestricted "run any SQL" tool is proposed.

## 10. Architecture

```text
skill: sql-schema-analysis (SKILL.md and references/*)
  |
  +-- offline path (default, no socket)
  |     sql_analyze, sql_validate, sql_schema_model, db_compare(offline)
  |        -> SQL dialect adapters (tree-sitter-sql today; sql-parser-cst only after a spike)
  |        -> DDL, migration and entity readers through Environment.Service
  |        -> CodeIndex sql language for table and view symbols
  |
  +-- execution path (explicit, authorised)
  |     db_query_readonly, db_explain
  |        -> statement classifier (CST) -> Permission(sql.execute.read, profile, schema)
  |        -> driver registry (dynamic import) or MCP database server via mcp/client
  |        -> read-only transaction, timeout, row cap, cancellation
  |        -> redaction, audit, retained artifact
  |
  +-- rendering: Mermaid ER and dependency diagrams, spreadsheet and CSV export
  +-- evidence: To-Do checklist, task-context, build_verify only for authorised changes
```

No second credential store, index, renderer or executor.

## 11. Desktop integration

Reuse Skills, Settings, Environment and File Activity. Add a connection selector with an environment badge
(production visually distinct and never pre-selected), a read-only indicator, execution status with
duration and row count, paginated preview, CSV and XLSX export with masking, cancellation, and an approval
card showing engine, profile, environment, statement hash and the classified statement kind. The approval
must display the classified statement rather than only the raw text, so approving a "SELECT" cannot
unknowingly approve a CTE write. No database IDE in the first phase.

## 12. Expected files to change

**Core:** new `sql/{dialect,classify,hazards,split,explain}.ts`, `sql/adapters/{postgres,mysql,mssql,oracle,sqlite}.ts`,
`database/external/{profile,registry,executor,redact,audit}.ts`, `tool/plugin/sql.ts`,
`tool/plugin/sql-connection.ts`, `config/plugin/sql.ts`, `builtin-agent.ts` (remove the phantom tool names,
route the skill), permission capability scopes, `skill/seed/sql-schema-analysis/{SKILL.md,references/*}`,
`skill/seed.ts`.
**Schema:** connection profile schema, capability scope names, tool input and output types.
**Tests:** `packages/core/test/sql-*.test.ts` with synthetic fixtures per dialect and a disposable SQLite
file database; never production data.
**Docs:** support matrix and security review.

## 13. Implementation phases

- **Gate B — offline analysis.** Dialect spike (tree-sitter CST walk versus `sql-parser-cst`), statement
  splitter, classification and hazards, DDL and migration ingestion, ER graph with provenance, fixtures per
  dialect.
- **Gate C — connectivity.** Profiles with credential references, driver registry or MCP server path,
  read-only executor with timeout, row cap, cancellation, audit and redaction, verified only against
  disposable local databases.
- **Gate D — advanced analysis.** Performance analysis from supplied or captured plans, `db_compare`, Java
  mapping (blocked on the Java skill), change impact.
- **Gate E — integration.** Skill seed, Database Agent repair and routing, desktop surfaces, report export,
  checklist evidence.
- **Gate F — security verification.** Production refusal, bypass attempts (multi-statement, writable CTE,
  `SELECT INTO`, side-effecting function), redaction and masking, large-schema performance, Windows results;
  macOS recorded per engine and path.

## 14. Acceptance criteria

1. SQL is analysed with zero connections opened, and the skill never claims a database was inspected when
   only text was read.
2. The dialect is detected or explicitly reported as unknown; Oracle SQL is never silently analysed as
   PostgreSQL.
3. Every finding carries dialect, object, file or statement range, parse level and confidence.
4. Only a parsed, classified-READ statement reaches a driver; every bypass attempt in §8 is refused with a
   named reason.
5. Production profiles are refused without explicit per-session approval, and no write statement is
   executable at all.
6. No credential appears in a prompt, tool result, artifact, log or exported report.
7. Large results are capped, masked and stored as artifacts; the model receives a summary and references.
8. Schema relationships distinguish declared constraints from inferred ones.
9. `db_compare` produces deterministic, reproducible discrepancies for supplied fixtures.
10. The Database Agent's four phantom tool names are gone and every declared tool exists.
11. `bun run check` and the affected suites pass on Windows, with macOS stated as verified or unverified per
    engine and path.

## 15. Dependencies on unresolved runtime defects

- **PR #120 (open)** fixes sandbox scratch paths, which matters as soon as analysis runs an executable or
  writes large artifacts through the sandbox.
- **Maven and the JDK are blocked**, which blocks Java-side verification of entity-to-table mapping (Gate D)
  but not SQL parsing.
- **Java skill not implemented** (PR #122 is a Gate A audit only), so §13 stays a forward dependency.
- **`script_execute` not implemented** (PR #121 is documentation only), so large comparisons must work
  without authorised Python; `db_compare` cannot depend on it.
- **Context compaction not implemented**, so large-result safety rests on caps, masking and artifacts.
- **macOS** has no confinement driver for executables; offline analysis is platform-neutral, execution paths
  are unverified there.
- **No database server is provisioned on this machine**; Gate C verification needs a disposable local
  database, and SQLite is the only engine that needs neither a server nor an install.
