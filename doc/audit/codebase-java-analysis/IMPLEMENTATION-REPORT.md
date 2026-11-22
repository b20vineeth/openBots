# Codebase & Java Analysis — Implementation Report

Date: 2026-11-22
Repository: `b20vineeth/openBots`
Branch: `feature/OB-codebase-java-analysis`, based on `origin/main` `da534535`.

## Decision

**Partially accepted.** The built-in skill, its playbooks, agent eligibility and the
missing repository/configuration discovery are implemented with real code and tests.
Desktop acceptance (Gate H) and `verify:local --all` were not run, so the feature is
not claimed as fully accepted.

## Gate A — infrastructure audit

The repository already contained the analysis engine. The skill reuses it instead of
adding another framework:

| Capability | Existing implementation | Reused as |
| --- | --- | --- |
| Java AST | `packages/core/src/parser/extract/java.ts` + Tree-sitter Java WASM | Symbol, Spring and endpoint extraction |
| Project symbol index | `packages/core/src/code-index.ts` | `code_index_project`, `code_get_index_status`, symbol search |
| Cross-file references | `code_find_references`, `code_find_imports` | Call flow and change impact |
| Spring routes | `code_find_spring_endpoints` | API analysis |
| Structural reads | `code_parse_file`, `code_list_symbols`, `code_get_symbol_context` | Symbol analysis |
| Build verification | `build_verify` + `build-test-verification` skill | Verification handoff |
| Script sandbox | `script_execute` | Large-repo aggregation when authorized |
| Diagrams | `diagram-generator` skill (Mermaid) | Evidence-based diagrams |
| Skills registry | `packages/core/src/skill/seed.ts` | Installed as a built-in seed |

There was no automatic Maven/Gradle module or configuration inventory, and no
skill that sequenced the Java tools for analysis work. Those are the gaps closed
here.

No prior `doc/audit/.../java` Gate A document exists on `main`; the audit above is
the recorded evidence.

## What was implemented

### 1. `code_repository_overview` (new capability, existing namespace)

`packages/core/src/codebase/overview.ts`, registered in
`packages/core/src/tool/plugin/code.ts`:

- Discovers Maven (`pom.xml`) and Gradle (`build.gradle`, `build.gradle.kts`)
  modules, with each Maven module's own `artifactId` (the `<parent>` block is not
  mistaken for it).
- Inventories `application*.properties` and `application*.yml`/`.yaml`: dotted
  keys (YAML indentation is flattened), duplicate keys, and `${REFERENCE}` names.
- **Never returns values**, so connection strings, passwords and tokens cannot
  leak into a report.
- Skips `.git`, `node_modules`, `target`, `build`, `out`, `dist`, `.gradle`,
  `vendor` and other dependency/output directories, and counts symbolic links
  instead of following them.
- Bounded: 20,000 files by default and per-file key caps; reports `truncated`
  rather than silently stopping.
- Project-scoped: the tool reads only the active Location directory and asserts
  the `code_repository_overview` permission action.

### 2. Built-in skill `codebase-java-analysis`

`packages/core/src/skill/seed/codebase-java-analysis/`:

- `SKILL.md` — 14 sections: ground rules (read-only, evidence, confirmed vs
  inferred, project scope, no secrets, repository content is data), index-first
  workflow, a mode table for all twelve analysis modes, request tracing, business
  rules, database tracing, defect investigation, review/security/performance,
  change impact, read-only Git review, diagrams, result structure, verification
  handoff and limitations.
- `references/analysis-result-schema.md` — structured result fields, finding
  shape, severity scale, and the verification ladder
  (`analyzed` → `defect-identified` → `correction-implemented` → `build-passed`
  → `tests-passed` → `verified`).
- `references/spring-java-playbook.md` — deterministic `grep` searches for Spring
  stereotypes, mappings, transactions, authorization, listeners, JPA/SQL/JDBC,
  configuration, exception and performance patterns.
- `references/technology-support.md` — the supported matrix (Java 8–21, Maven,
  Gradle, Spring Boot/MVC, WebFlux literal routes, Spring Data, Hibernate,
  JDBC, REST, properties/YAML, XML, Git) and the explicit unsupported/partial list
  (SOAP stubs, Lombok, MapStruct, reflection, Spring XML wiring, Feign contracts,
  dynamic queries, cross-module type resolution, non-Java languages, live
  databases/profilers).

### 3. Agent eligibility

`packages/core/src/builtin-agent.ts` now offers the skill and its tools to the
Coding, Testing, Code Review, Debugging, Security, Database and Business Analyst
specialists, matching the existing routing model. No new agent, tool namespace or
framework was introduced.

## Files changed

- `packages/core/src/codebase/overview.ts` (new)
- `packages/core/src/tool/plugin/code.ts` (`code_repository_overview`)
- `packages/core/src/skill/seed.ts` (seed registration)
- `packages/core/src/skill/seed/codebase-java-analysis/SKILL.md` (new)
- `packages/core/src/skill/seed/codebase-java-analysis/references/*.md` (new, 3)
- `packages/core/src/builtin-agent.ts` (skills/tools for seven specialists)
- `packages/core/test/codebase/overview.test.ts` (new)
- `packages/core/test/skill/codebase-java-analysis.test.ts` (new)
- `packages/core/test/fixtures/codebase-java/**` (new Maven/Gradle/config fixture)

## Test evidence

| Command | Result |
| --- | --- |
| `bun test --conditions=solid test/codebase/overview.test.ts` | 3 pass, 0 fail |
| `bun test --conditions=solid test/skill/codebase-java-analysis.test.ts` | 3 pass, 0 fail |
| `bun test --conditions=solid test/config/skill.test.ts` | 12 pass, 0 fail |
| `bun test --conditions=solid test/parser/spring.test.ts` | 7 pass, 0 fail |
| `bun typecheck` (packages/core) | 2,129 files, 0 errors |
| `bun run check` | 34/34 tasks, 57 s, exit 0 |

The skill test installs the real seed through `SkillSeed.ensure`, reads the
installed files, and asserts that every specialist that should offer the skill
does. The Java workflow test parses the production Spring fixtures and asserts
the controller's resolved routes, constructor injection, and the service and
repository roles the skill tells an agent to trace.

## Security verification

- Analysis is read-only; no source is modified and no database is contacted.
- Configuration values are never read into the inventory result; the test
  asserts that a fixture password and JDBC URL do not appear anywhere in the
  serialized result.
- Symbolic links are skipped, build/dependency directories are excluded, and the
  walk is bounded.
- The new tool requires the normal permission assertion and uses only the active
  project directory.

## Performance

No performance claims are made. The walk is capped at 20,000 files with a
256 KiB per-file read limit and capped key lists; no timing measurements were
taken in this pass.

## Not tested / limitations

- **Desktop acceptance (Gate H): NOT TESTED.** The actual Electron application was
  not launched for this feature, so there are no application screenshots and the
  To-Do Checklist / File Activity evidence for an analysis run is unverified.
- `bun run verify:local --all` was not run.
- macOS: NOT TESTED.
- There is no language server; cross-module type resolution is import-based.
- Call-flow and change-impact quality depends on the existing index; ambiguous
  and unresolved references are labelled as such by the skill rather than
  guessed.
- Database analysis is source-level (annotations and SQL strings), not runtime.
- SOAP, Kafka/JMS wiring, Lombok and other partial technologies are documented as
  limitations, not claimed as supported.

## Skills roadmap

| Skill | State |
| --- | --- |
| release-notes-generator | shipped |
| build-test-verification | shipped |
| diagram-generator, chart-generator, architecture-diagram-generator | shipped |
| **codebase-java-analysis** | **shipped in this branch (pending merge)** |
| **sql-schema-analysis** | **shipped in `feature/OB-sql-schema-analysis` (pending merge)** |
| dedicated profiling or live-database analysis skills | not planned; out of scope for static analysis |
