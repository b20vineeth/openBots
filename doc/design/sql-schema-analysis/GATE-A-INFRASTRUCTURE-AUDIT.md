# SQL Query & Schema Analysis — Gate A: infrastructure audit and architecture

Status: **design only; awaiting Gate A approval.** No code, dependency, database connection or skill
registration exists yet. Branch `docs/OB-sql-schema-analysis`, based on `origin/main` at `51733042`.

## Preconditions

| Precondition | Result |
|---|---|
| Previous approved gates complete | **Partially.** Build, Test & Verification is merged (`main` = `51733042`, PR #114) but its own acceptance says BLOCKED: five npm integration tests still time out, Maven needs a per-user JDK, Desktop E2E has no configured provider. The blockers record (PR #115) is still open. |
| Codebase & Java Analysis skill (§3, §8 dependency) | **Does not exist.** Its Gate A stopped on the same Gate B precondition and was never approved, so the Java/Spring integration below is a forward dependency, not an integration with an existing skill. |

## 1. Existing database capabilities

- **Storage layer only.** `packages/core/src/database/*` with `sqlite.{workerd,bun,node}.ts` conditional
  exports and Drizzle ORM. This is OpenBots' own persistence (sessions, credentials, evidence). No client
  for an external engine exists: no `pg`, `mysql2`, `oracledb`, `tedious` or `better-sqlite3` in any
  package.
- **Credential management** — `packages/core/src/credential.ts` (`ID`, `Key`, `OAuth`, `External`,
  `Value`, `Service`) backed by `credential/keystore.ts`, `credential/envelope.ts`, `credential/sql.ts`.
  Secrets are encrypted at rest and are not returned in plain text to prompts.
- **OB-ENV** — a first-class concept: `plugin/management.ts` rejects secret-looking plugin options with
  "Use an OB-ENV variable and reference its name instead"; the app surfaces it as "Environments (OB-ENV)".
- **Environment service** — `packages/core/src/environment/*` (`driver`, `files`, `local`, `memory`,
  `unavailable`): a sandboxed exec/FS abstraction, not a connection-profile store. It is the only correct
  way to read DDL, migration and entity files inside a project.
- **MCP** (`mcp/{client,stdio,socket-client,oauth}`) and **UTCP** (`utcp/{connection,manual,runtime}`) —
  the existing route to external integrations.
- **Mermaid** — rendered by `packages/session-ui` (`visualization/model.ts` bounds diagrams at 40 000
  characters, 500 lines and rejects `%%{` directives) and by `packages/merman` for the TUI. Seeded
  diagram skills already exist: `diagram-generator`, `architecture-diagram-generator`, `chart-generator`.
- **Approval, sandbox, audit** — `Permission`, `ShellAuthorize`, the sandbox launcher, `ChangeSet`
  command dedupe and `task-context` evidence.
- **Tool plugins** — `src/tool/plugin/*` (build, shell, grep, glob, read, todo, mcp-resource, …).
- **Agents** — `builtin-agent.ts` already registers `database`, `debugging`, `code-review`, `coding`,
  `security`, `testing`.
- **Skill registry** — built-ins are seeds (`src/skill/seed.ts` plus `src/skill/seed/<id>/SKILL.md`),
  copied into the user skill folder by `skill/import.ts` on first use and then owned by the user, covered
  by `test/skill-seed.test.ts`.

## 2. Missing capabilities

1. A SQL parser or CST for any dialect (no dependency exists).
2. External database drivers and a connection abstraction.
3. A connection-profile model (name, engine, environment class, host/port/database/schema, SSL,
   credential reference, timeouts) and its storage.
4. Read-only execution: statement classification, read-only session, timeouts, row caps, cancellation.
5. Schema introspection and DDL/migration ingestion (Flyway, Liquibase, JPA entities).
6. Execution-plan capture and analysis.
7. Entity ↔ table ↔ column mapping and query tracing (blocked on the Java skill).
8. ER, dependency and data-flow diagram generation from verified metadata.
9. Result redaction and per-project audit of database access.
10. The skill itself.

## 3. Reusable infrastructure

| Need | Reuse |
|---|---|
| Skill packaging and registration | `SkillSeed`, `SkillImport`, `skill-seed.test.ts` |
| Tool exposure | `src/tool/plugin/*` registration and `@openbots/schema/tool` schemas |
| Authorization prompts | `Permission.Service` and the `ShellAuthorize` pattern for external resources |
| Project scoping | `Location`/`FileAccess`; profiles keyed by project ID |
| Secrets | `Credential.Service` referenced by ID, plus OB-ENV variable references |
| Project file access | `Environment.Service` (sandboxed, project-rooted) |
| External tool protocols | MCP and UTCP instead of new transports |
| Diagrams | The Mermaid pipeline and existing seed conventions; `packages/merman` for the TUI |
| Evidence and checklist | `task-context` evidence rules, the `todo` tool, `build_verify` when changes are authorized |
| Agent routing | The existing `database`, `debugging` and `code-review` agents |

## 4. Proposed parser and database adapters

Per-dialect adapter interface. Regex is acceptable only for classifying non-SQL artefacts, never for
semantics:

```
SqlDialect = {
  id
  parse(text) -> CST | Diagnostic[]
  classify(cst) -> StatementKind[]
  hazards(cst) -> Hazard[]
  explains(kind) -> boolean
  quoteIdent(name) -> string
}
```

- **Parsers.** `sql-parser-cst` covers PostgreSQL, MySQL and SQLite with a CST that carries ranges, which
  is what line-accurate evidence needs. Oracle and T-SQL have no production-grade JavaScript parser, so
  those adapters use a lexer plus statement splitter and report `parse: "partial"`; they can never claim
  semantic verification. **A Gate B spike must confirm the package's version, dialect coverage and
  licence before adoption** — nothing was installed for this audit.
- **Drivers (Phase 1).** `pg` (PostgreSQL), `mysql2` (MySQL), `better-sqlite3` (SQLite), `tedious`
  (SQL Server), `oracledb` (Oracle). `oracledb` needs Oracle client libraries and may be unverifiable on
  this machine; that is exactly the "implemented" versus "implemented and verified" distinction the
  support matrix must keep.
- **No driver is enabled by default.** A profile names an engine and the adapter is loaded dynamically.

## 5. Security and permission architecture

Capability scopes, each its own `Permission` assertion: `sql.schema.discover`, `sql.metadata.inspect`,
`sql.analyze` (offline, always allowed), `sql.execute.read`, `sql.plan.inspect`, `sql.data.modify`,
`sql.schema.modify`.

Controls, layered so that no single check is trusted alone:

1. **Offline by default** — parsing and DDL analysis never open a socket.
2. **Execution is an explicit request.** `EXPLAIN ANALYZE`, `SELECT … FOR UPDATE`, `CALL` and writable
   CTEs are classified as execution, not analysis.
3. **Server-side enforcement** — a read-only transaction or session for the read scope, read-only
   credentials preferred, statement timeout and row cap applied by the engine where it supports it.
4. **Static gate** — a single statement, classified `SELECT`/`WITH`, no DML or DDL anywhere in the tree,
   no side-effecting function from a per-dialect table.
5. **Never keyword matching alone** — classification comes from the CST; a keyword pass can only deny.
6. **Production refused by default** — the `production` environment class needs a separate per-session
   approval naming the profile.
7. **Redaction and audit** — result rows are redacted by column policy before they reach the model, and
   every attempt, allowed or denied, is recorded with profile, statement hash, scope and outcome.
8. **Project isolation** — profiles are project-scoped and a session can only use its own project's
   profiles, which are not enumerable across projects.

## 6. Proposed skill folder structure

```
packages/core/src/skill/seed/sql-schema-analysis/
  SKILL.md
  references/sql-analysis.md
  references/schema-and-migrations.md
  references/performance.md
  references/safety.md
```

Registered in `seed.ts` as `{ id: "sql-schema-analysis", title: "SQL Query & Schema Analysis", files: … }`
following the existing `with { type: "text" }` import pattern.

## 7. Files expected to change

| File | Change |
|---|---|
| `packages/core/src/skill/seed/sql-schema-analysis/*` | new skill seed and references |
| `packages/core/src/skill/seed.ts` | register the seed |
| `packages/core/test/skill-seed.test.ts` | assert the seed loads and imports |
| `packages/core/src/sql/*` (new) | dialect adapters, statement splitter, hazard table |
| `packages/core/src/database/external/*` (new) | profile model, driver registry, read-only executor |
| `packages/core/src/tool/plugin/sql.ts` (new) | `sql_analyze`, `schema_analyze`, `sql_execute_read`, `sql_plan` |
| `packages/core/src/tool/plugin/sql-connection.ts` (new) | profile CRUD and connection test without secret echo |
| `packages/core/src/permission.ts` and the schema package | new capability scopes |
| `packages/core/src/config/*` | connection-profile config module, following the self-export pattern |
| `packages/core/src/builtin-agent.ts` | route the `database` and `debugging` agents to the skill |
| `packages/core/test/fixture/sql/*` (new) | fixtures: plain SQL, Spring JPA, Flyway, Liquibase, multi-module Maven/Gradle, broken SQL |
| `doc/design/sql-schema-analysis/*` | user documentation, support matrix, security review |

## 8. Architecture

```mermaid
flowchart TD
  U[User request / stack trace / Jira] --> A[Agent: database, debugging, code-review]
  A --> S[sql-schema-analysis skill]
  S --> T1[sql_analyze offline]
  S --> T2[schema_analyze offline]
  S --> T3[sql_execute_read]
  S --> T4[sql_plan]
  S --> T5[diagrams Mermaid]

  T1 --> P[SqlDialect adapters]
  T2 --> P
  T2 --> DDL[DDL / Flyway / Liquibase / JPA readers]
  DDL --> ENV[Environment.Service sandboxed reads]
  T3 --> PERM[Permission sql.execute.read]
  T4 --> PERM
  PERM --> POOL[Connection pool per profile]
  POOL --> D1[(PostgreSQL)]
  POOL --> D2[(Oracle)]
  POOL --> D3[(MySQL / SQL Server / SQLite)]
  POOL --> AUD[Audit and redaction]
  T5 --> MER[Mermaid pipeline]
  S -.-> BCV[build_verify, only when changes are authorized]
  S -.-> TODO[To-Do checklist evidence]
```

## 9. Implementation plan

- **Gate B — offline analysis.** Dialect spike, statement splitter, CST classification and hazards,
  DDL/migration ingestion through `Environment.Service`, JPA file mapping, fixtures. Exit: analysis tools
  produce line-accurate evidence on fixtures with no connection opened.
- **Gate C — connectivity.** Profile model with credential references, drivers behind dynamic import,
  connection test, read-only executor with timeouts, row caps, cancellation, audit and redaction, against
  disposable local databases only.
- **Gate D — Java and performance.** Blocked on the Java Analysis skill; plan analysis can start from
  imported plan text, with the Java mapping left as a documented gap.
- **Gate E — skill and agents.** Seed registration, routing for `database`, `debugging` and
  `code-review`, checklist and `build_verify` hand-off.
- **Gate F — security and release.** Production-interface tests, desktop verification, performance on a
  large schema (at least 5 000 tables), security review, documentation.

## 10. Acceptance criteria for Gate A approval

1. No new indexing service, no second secret store, no duplicate diagram renderer.
2. Offline analysis is the default and opens no connection.
3. Every finding carries engine, schema.table, statement, file path, line, confidence and verification
   class (`static`, `metadata-verified`, `executed`, `recommendation`).
4. No statement executes unless it is parsed, classified read-only and authorized by `sql.execute.read`;
   `EXPLAIN ANALYZE` counts as execution.
5. Production profiles are refused without explicit per-session approval; credentials never appear in
   prompts, logs or results.
6. Java/Spring integration is described as a forward dependency and never claimed as implemented.
7. The support matrix distinguishes **implemented**, **implemented and verified**, and **not supported**
   for each of PostgreSQL, Oracle, MySQL, SQL Server and SQLite.

## Open decisions

1. Approve Gate B on a `feature/OB-sql-schema-analysis` branch.
2. Accept that Java/Spring tracing (Gate D) stays blocked until the Java Analysis skill exists.
3. Decide whether Oracle (`oracledb`, which needs Oracle client libraries) can be verified here.
4. The Gate B npm P0 and PR #115 from the previous work package are still outstanding.
