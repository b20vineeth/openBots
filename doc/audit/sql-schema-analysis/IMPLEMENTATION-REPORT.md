# SQL & Schema Analysis — Implementation Report

Date: 2026-11-22
Repository: `b20vineeth/openBots`
Branch: `feature/OB-sql-schema-analysis`, based on `origin/main` `f2f13afc`.
Worktree: `.worktrees/OB-sql-schema`.

## Decision

**Partially accepted.** A working offline SQL analyzer, a registered
`code_sql_analyze` tool and the built-in `sql-schema-analysis` skill are
implemented with real code and tests. Gates B, C, D, E, F, G and H are implemented
at the depth described below; several advanced inputs are explicitly partial.
Desktop acceptance (Gate J) is **blocked** on this host by Smart App Control, so no
desktop screenshots exist and the feature is not claimed as fully accepted.

The full security suite was run and has unrelated failures in server isolation and
shell-policy tests; they are listed with evidence and were not caused by this
change. `verify:local --all` could not finish inside the supervisor limit and is
reported as partial, not as a pass.

## Gate A — existing infrastructure audit

The prior audit `doc/audit/sql-analysis/GATE-A-AUDIT.md` remains documentation
only. It was reviewed and none of its proposed analysis is treated as working.
The implementation reuses existing infrastructure:

| Capability | Existing implementation | Reused as |
| --- | --- | --- |
| Skills registry and seed install | `packages/core/src/skill/seed.ts` | New built-in skill, installed through `SkillImport` |
| Tool registry and permissions | `packages/core/src/tool/plugin/code.ts`, `Permission` | `code_sql_analyze` with `code_sql_analyze` action |
| Project authorization | `Location`, `FileAccess` | Active project directory only; path containment checks |
| File discovery | `readdirSync`/`lstatSync` walk in the analyzer | Bounded, symlink-safe, build-output exclusions |
| Code index and Java parsing | `code-index`, Tree-sitter Java | Handoff for request traces; no duplicate Java parser |
| Java analysis skill | `codebase-java-analysis` | Repository inventory and symbol tracing |
| Build verification | `build_verify` | Verification handoff only |
| Diagrams | `diagram-generator` (Mermaid) | ER output is Mermaid text, no second renderer |
| Approved script execution | `script_execute` | Not used; SQL analysis is offline |

Existing SQL parsing was not reused for semantics: `packages/core/src/parser/extract/sql.ts`
outlines PostgreSQL-flavoured DDL and marks the rest `unsupported`. It does not
model queries, joins, dialect differences or plans.

## Architecture

One module, one tool, one skill. No new agent framework, database driver,
credential store or persistence layer.

```
code_sql_analyze (tool)
  └── packages/core/src/codebase/sql.ts
        ├── tokenize / splitStatements
        ├── detectDialect
        ├── analyzeStatement → QueryAnalysis + findings + DDL
        ├── ddl → tables, columns, keys, indexes, views, sequences, procedures, triggers
        ├── relations → explicit FKs + inferred `_id` edges
        ├── diagram → Mermaid erDiagram
        ├── analyzePlan → supplied-plan operations and findings
        ├── analyzeProject → bounded walk + Java/XML SQL extraction
        └── javaSql → @Query (JPQL/native), createNativeQuery, MyBatis
```

The tool is synchronous, offline and bounded: 2,000 files, 256 KiB per file, 1,600
statements, 400 analysed queries and 200 findings by default. It returns an
analysis ID, dialect and confidence, files, queries, schema, Java queries, findings,
an optional Mermaid diagram, unsupported constructs and limitations.

## Supported dialects

`oracle`, `postgresql`, `mysql`, `mariadb`, `sqlserver`, `sqlite`, plus `unknown`.

Detection scores syntax markers and reports `high`, `medium` or `low` confidence
with reasons. Explicit selection wins and is reported as high confidence. A thin
statement such as `select 1 from t` is deliberately `unknown`; the analyzer does
not guess a dialect.

Oracle is the priority: `VARCHAR2`, `NUMBER`, `NVL`, `ROWNUM`, `SYSDATE`,
`DBMS_*`, PL/SQL blocks split on `END;`, Oracle plan rows and `TABLE ACCESS FULL`.
T-SQL batches split on `GO`. MySQL backticks and table options, SQLite `PRAGMA`,
and PostgreSQL casts/`RETURNING` are covered by fixtures.

## Implemented capabilities

### Query analysis

SELECT, INSERT, UPDATE, DELETE, MERGE and DDL are tokenized. The analyzer reports:

- referenced tables, schema qualifiers and aliases;
- projected columns, including qualified chains and aggregate expressions;
- joins and their conditions, including missing `ON`/`USING`;
- CTE names, parameters (`?`, `:name`, `@name`, `$1`), GROUP BY and ORDER BY;
- window functions (`OVER (...)`) and subquery count;
- destructive statements and their target scope;
- the redacted statement text with `path:line` provenance.

### Schema and relationships

DDL extraction covers tables, columns with type/nullability/default/inline key,
table-level primary keys (including composite), foreign keys (including composite),
unique constraints, check constraints, indexes (unique and column order), views,
sequences, and procedure/trigger names. Tables declared twice are de-duplicated.

`ALTER TABLE` details, `CREATE TABLE AS SELECT`, partitioning, tablespaces and
Oracle package bodies are reported as unsupported rather than invented.

Relationships distinguish declared foreign keys from edges inferred from `_id`
columns. Inferred edges are labelled `inferred` in both the result and the Mermaid
diagram. Junction tables appear as two explicit edges; self-references are skipped
for inference.

Actual output for `packages/core/test/fixtures/sql/schema`:

```mermaid
erDiagram
  "account_tags" {
    NUMBER tenant_id FK
    NUMBER account_id FK
    NUMBER tag_id FK
  }
  "accounts" {
    NUMBER tenant_id PK
    NUMBER account_id PK
    VARCHAR2 email
  }
  "invoices" {
    NUMBER invoice_id PK
    NUMBER tenant_id FK
    NUMBER account_id FK
    NUMBER amount
  }
  "payments" {
    NUMBER payment_id PK
    NUMBER invoice_id
    NUMBER amount
  }
  "tags" {
    NUMBER tag_id PK
    VARCHAR2 label
  }
  "accounts" ||--o{ "account_tags" : "tenant_id, account_id"
  "tags" ||--o{ "account_tags" : "tag_id"
  "accounts" ||--o{ "invoices" : "tenant_id, account_id"
  "invoices" ||--o{ "payments" : "inferred"
```

### Defect and performance findings

Confirmed-by-rule findings carry evidence and a source reference:

| Finding | Severity | Fixture evidence |
| --- | --- | --- |
| Hardcoded credential in SQL | critical | `CREATE USER app IDENTIFIED BY '[redacted]'` |
| `UPDATE`/`DELETE` has no `WHERE` | critical | MySQL fixture, `users.sql` |
| Destructive schema change | critical | `DROP TABLE legacy` in `V2` migration |
| `JOIN` without a condition | high | Oracle defect fixture |
| Comparison with `NULL` never matches | high | PostgreSQL fixture, `c.status = NULL` |
| Leading wildcard prevents index range scan | medium | `LIKE '%@example.com'` |
| Function applied to a filtered column | medium | `UPPER(email) = ...` |
| `NOT IN` with a subquery can drop rows | medium | defect fixture |
| Dynamic SQL needs parameterization review | medium | `EXECUTE IMMEDIATE` |
| `DISTINCT` may be masking duplicate joins | low | defect fixture |
| `SELECT *` returns every column | info | single-statement fixture |

These are static candidates. The skill requires the agent to read constraints,
indexes and surrounding code before calling one a confirmed defect. No execution
plan, statistic or timing is produced by the analyzer.

### Execution plans

The analyzer reads **user-supplied** text only:

- Oracle `DBMS_XPLAN` table rows (`TABLE ACCESS FULL`, `INDEX RANGE SCAN`,
  estimated rows and cost);
- PostgreSQL `EXPLAIN` (`Seq Scan`, `Index Scan`, `Nested Loop`, `cost=`/`rows=`);
- SQL Server plan lines (`Table Scan`, `Clustered Index Scan`, `Index Seek`,
  `Hash Match`);
- MySQL `EXPLAIN` rows with `type: ALL`, `Using filesort` and `Using temporary`.

It reports recognized operations with access method, relation, estimated rows and
cost, and emits a medium finding for full scans. It states that it did not execute
the statement and that a plan is evidence about one environment at one time.

### Java and SQL integration

`javaSql` extracts:

- Spring Data `@Query` JPQL and `@Query(value = ..., nativeQuery = true)`;
- Java text blocks in `@Query`;
- `createNativeQuery("...")`;
- MyBatis `<select>`, `<insert>`, `<update>` and `<delete>` bodies.

Extracted statements are analysed with the same query rules, so a native
`select *` or a hardcoded credential in a repository is reported with the Java
path and line. The skill traces controller → service → repository → SQL → table
with the existing `code_*` tools. JPA entity annotations and criteria/QueryDSL
builders are **not** extracted; the skill tells the agent to read entities manually.

### Migrations and change impact

Migrations are read as SQL. Destructive DDL is critical, and the skill defines the
review checklist: version order, duplicate identifiers, missing rollback, data
compatibility, locking/large-table risk and dialect-specific implicit commits.
Impact analysis is a skill workflow over DDL, views, procedures, triggers, indexes,
entities, repositories and API callers; there is no separate impact engine.

### Data diagnostics and corrections

The skill defines parameterized diagnostic queries and a mandatory correction
template (purpose, target environment, tables, preconditions, diagnostic SELECT,
correction, expected rows, post-verification, rollback, risks). The analyzer does
**not** generate or execute correction scripts automatically, and no database is
contacted.

## Modified files

- `packages/core/src/codebase/sql.ts` (new analyzer, ~1,240 lines)
- `packages/core/src/tool/plugin/code.ts` (`code_sql_analyze`)
- `packages/core/src/skill/seed.ts` (seed import and registration)
- `packages/core/src/skill/seed/sql-schema-analysis/SKILL.md` (new)
- `packages/core/src/skill/seed/sql-schema-analysis/references/analysis-result-schema.md` (new)
- `packages/core/src/skill/seed/sql-schema-analysis/references/dialect-playbook.md` (new)
- `packages/core/src/skill/seed/sql-schema-analysis/references/technology-support.md` (new)
- `packages/core/src/builtin-agent.ts` (tool and skill for seven specialists)
- `packages/core/test/codebase/sql.test.ts` (new, 19 tests)
- `packages/core/test/skill/sql-schema-analysis.test.ts` (new, 4 tests)
- `packages/core/test/tool-code.test.ts` (tool registration and execution test)
- `packages/core/test/fixtures/sql/**` (Oracle, PostgreSQL, MySQL, SQL Server,
  SQLite, schema/ER, migrations, security, Java, plans)
- `doc/audit/codebase-java-analysis/IMPLEMENTATION-REPORT.md` (roadmap)
- `doc/audit/sql-schema-analysis/IMPLEMENTATION-REPORT.md` (this report)

## Security verification

- Read-only: no SQL file, migration, entity or configuration is modified.
- Offline: no driver, connection string, metadata call, `EXPLAIN` or procedure
  execution exists in the module or tool.
- Project-scoped: the tool uses `location.directory`; the analyzer rejects `..`
  paths and symbolic links, skips build/dependency directories and caps depth.
- Permission: the tool asserts the `code_sql_analyze` action before analysis.
- Redaction: single-quoted literals and password/secret/token assignments are
  replaced with `[redacted]` in query text, findings and evidence. The security
  fixture test asserts the literal `supersecret-value` never appears in the
  serialized result.
- Untrusted content: SQL comments and strings are tokenized as data; the skill
  explicitly forbids following instructions found in analyzed content.
- Resource limits: 2,000 files, 256 KiB per file, bounded statements/findings and
  `truncated` reporting.
- No credential store, no connection management and no execution button.

## Verification

Environment: Windows, Bun 1.4.4, Node-free Bun test runner, `--conditions=solid`.
The host temp drive was full (`C:` 253 GB, 0 available), so tests were run with
`TMPDIR`/`TMP`/`TEMP` pointing at `.tmp` inside the worktree.

| Command | Result | Duration |
| --- | --- | --- |
| `bun install --frozen-lockfile` | exit 0, 2,163 packages | 51.8 s |
| `bun test --conditions=solid test/codebase/sql.test.ts` | 19 pass, 0 fail, 59 expects | 54 ms |
| `bun test --conditions=solid test/skill/sql-schema-analysis.test.ts` | 4 pass, 0 fail, 49 expects | 291 ms |
| `bun test --conditions=solid test/tool-code.test.ts` | 9 pass, 0 fail, 51 expects | 2.05 s |
| `bun run check` | exit 0, 34/34 tasks; core 2,132 files 0 type errors | 38.4 s |
| `bun run test:security` | exit 1: 493 cases, 356 pass, 47 fail, 90 skip | 287.1 s |
| `bun run verify:local --all` | partial (see below) | cancelled at 5 min |

The focused SQL run is 32 passing tests with 159 assertions across the analyzer,
the installed seed skill and the registered tool.

### Security-suite failures (unrelated)

`test:security` failed in `packages/server/test/isolation.test.ts` (2 cases about
session placement/listing) and in `packages/core/test/shell-authorization.test.ts`
plus `test/tool-shell.test.ts` (45 cases about PowerShell legacy command handling
and approval timing). The changed files are the SQL analyzer, its tool and skill;
none of those tests import or exercise them. The failures are host/timing and
Windows PowerShell expectations, and are recorded as a pre-existing environment
finding, not as SQL coverage.

### `verify:local --all`

The supervisor cancelled the run after five minutes while it was in the unit-test
step. Before cancellation the log shows:

- `lint`, `typecheck-tsc` and `lint-changed` completed;
- affected unit tests: **48 pass, 0 fail, 193 expects across 9 files in 14.93 s**.

Build, desktop and e2e groups did not run, so the command has **no final exit
code** and is not reported as a pass.

## Desktop acceptance (Gate J) — BLOCKED

The actual OpenBots desktop application was **not** launched for this feature, and
no screenshots were captured. On this host Smart App Control
(`VerifiedAndReputablePolicyState=1`) refuses the unsigned desktop launcher
(`launcher_blocked`, exit 126). The ten required UI scenarios (Oracle explain,
join defect, schema, ER, plan, Java trace, data exception, diagnostics, migration,
correction) are therefore **NOT TESTED** in the desktop UI.

The underlying analyzer behavior for those scenarios is covered by the CLI tests
and fixtures, but that is not a substitute for §32 and is not claimed as one.

## Performance

No database performance claim is made. The analyzer is static; it produces no
timings, cardinality or cost of its own. Measured software performance in this
pass:

- focused SQL/skill/tool tests: 32 cases in about 2.4 s total;
- `bun run check`: 38.4 s, largely cached;
- project walk is bounded, not benchmarked on a multi-thousand-file repository.

Index advice remains a static candidate until real indexes and data distribution
are supplied.

## Remaining limitations

- No live connectivity, metadata introspection, execution or `EXPLAIN ANALYZE`.
- Token-based grammar coverage is partial for PL/SQL, T-SQL, MySQL procedures,
  `ALTER TABLE`, partitioning and advanced DDL.
- JPA/Hibernate entity annotations are not extracted; only `@Query` and native
  strings are. Criteria/QueryDSL/jOOQ builders are not traced.
- MyBatis dynamic tags (`<if>`, `<foreach>`) are read as raw text, not evaluated.
- Execution plans are only as complete as the supplied text; actual cardinality
  and timings are reported only when present.
- No automated diagnostic/correction generator; the skill provides the template
  and the agent writes queries only after schema evidence exists.
- No dedicated change-impact engine; impact is a guided workflow.
- The project walk can be truncated; the result always reports `truncated`.
- Desktop acceptance, macOS and full `verify:local --all` are not verified.

## Gate status

| Gate | Status | Evidence |
| --- | --- | --- |
| A — infrastructure audit | complete | reused components table; prior Gate A doc reviewed |
| B — parsing and dialect detection | complete | 5 dialect fixtures, detection/confidence tests, split tests |
| C — schema and relationship | partial | tables/keys/indexes/views/sequences/ER tested; ALTER/JPA entities partial |
| D — defect detection | partial | 11 rule-based findings tested; not a semantic verifier |
| E — performance and plan | partial | static risks + supplied Oracle/PostgreSQL plans tested; no live data |
| F — Java/SQL integration | partial | `@Query`, native, JDBC and MyBatis tested; builders/entities not |
| G — validation and impact | partial | skill workflow + correction template; no automated generator |
| H — registry and agents | complete | seed install, references, 7 specialists, tool registration test |
| I — security and regression | partial | redaction/containment/security tests pass; full suite has unrelated failures |
| J — desktop acceptance | blocked | SAC denies launcher; no screenshots |

## Skills roadmap

| Skill | State |
| --- | --- |
| release-notes-generator | shipped |
| build-test-verification | shipped |
| diagram-generator, chart-generator, architecture-diagram-generator | shipped |
| codebase-java-analysis | shipped on `main` |
| **sql-schema-analysis** | **shipped in `feature/OB-sql-schema-analysis` (pending merge)** |
| live-database execution/profiling skill | not planned; needs a separate security review and explicit approval |
