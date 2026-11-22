# Codebase & Java Analysis — Implementation Report

Date: 2026-11-22
Repository: `b20vineeth/openBots`
Initial branch: `feature/OB-codebase-java-analysis` (merged in PR #135, `a6cf7c09`).
Acceptance branch: `fix/OB-java-acceptance`, based on `origin/main` `f2f13afc`.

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
| **codebase-java-analysis** | **shipped** (PR #135) |
| **sql-schema-analysis** | **shipped** (PR #137) |
| dedicated profiling or live-database analysis skills | not planned; out of scope for static analysis |

## Gate J acceptance — registered tools, discovery and large repositories (2026-11-22)

This pass closes the verification gaps that the first report left open. No new skill or
analysis framework was added; the work exercises the already-registered tools and fixes
the repository walk where the acceptance fixtures exposed a gap.

### J.1 Correction

`packages/core/src/codebase/overview.ts` now excludes `generated-sources` and
`generated-test-sources`, alongside the existing `target`, `build`, `out`, `dist`,
`node_modules` and `.gradle` exclusions. A generated POM below either directory can no
longer be reported as a first-party module. The walk remains read-only and bounded.

### J.2 Registered-tool acceptance

`code_repository_overview` is advertised to seven built-in agents and resolved through
the `code` namespace. It was missing from the registered-tool suite, so it is now in the
tool-name assertion and called through `executeTool` exactly as a model would call it.

| Check | Result |
| --- | --- |
| Registration and discovery (`code_repository_overview`) | PASS |
| Input schema validation | PASS (existing suite) |
| Maven root module + nested module artifactIds | PASS |
| Gradle Kotlin DSL module | PASS |
| Build-output and generated-source exclusion | PASS |
| Configuration keys, duplicate keys, `${REFERENCE}` names | PASS |
| Configuration values and JDBC URLs absent from output | PASS |
| Junction outside the repository not followed | PASS |
| 500-key file capped at 400 without losing the file | PASS |
| Malformed YAML inventoried without throwing | PASS |
| Walk truncation reported (`maxFiles`) | PASS |
| Project authorization / external-path refusal | PASS (existing `code_*` suite) |
| Cancellation while indexing | PASS (existing `code_*` suite) |
| Controller → service → repository trace via `code_find_references` | PASS |
| Endpoint resolution via `code_find_spring_endpoints` | PASS |
| Source evidence via `code_get_symbol_context` | PASS |

Evidence command (from `packages/core`):

```
TMPDIR=<workspace>/.tmp bun test --conditions=solid \
  test/codebase/overview.test.ts test/tool-code.test.ts \
  test/skill/codebase-java-analysis.test.ts test/parser/spring.test.ts \
  test/code-index.test.ts
```

Result: **40 pass, 0 fail, 189 expectations, exit 0, 3.43 s**.

### J.3 Capability-to-implementation matrix (all twelve modes)

A mode is **Accepted (static)** only when a registered production tool produced a
result with a real file/line reference and a regression test asserts it. A mode that
depends on agent reasoning over `grep`/`read` is **Partial**: the skill instructions
exist, but no deterministic acceptance test proves the finding quality.

| # | Mode | Production implementation | Registered tools | Tests | Status |
| --- | --- | --- | --- | --- | --- |
| 1 | Repository overview | `codebase/overview.ts`; Maven/Gradle/config walk | `code_repository_overview` | 5 overview + registered-tool test | Accepted (static) |
| 2 | Symbol analysis | Tree-sitter Java parser + SQLite symbol index | `code_find_symbol`, `code_find_definition`, `code_parse_file`, `code_list_symbols`, `code_get_symbol_context` | Parser + `tool-code` context tests | Accepted (static) |
| 3 | Call flow | Cross-file reference resolver | `code_find_references`, `code_find_imports` | Java controller→service→repository trace | Accepted (static); DI through interfaces is inferred, ambiguous references are labelled |
| 4 | API analysis | Spring metadata extraction | `code_find_spring_endpoints` | 7 parser tests + registered-tool test | Accepted (static); unresolved constants are reported, never guessed |
| 5 | Business rules | Skill workflow over context/references | `code_find_symbol`, `code_get_symbol_context`, `code_find_references` | No deterministic rule extractor | Partial |
| 6 | Defect investigation | Skill workflow; no stack-trace parser | `code_find_definition`, `code_get_symbol_context`, `code_find_references` | No fixture-backed root-cause acceptance | Partial |
| 7 | Code review | Skill checklist; no dedicated analyzer | `code_list_symbols`, `read`, `grep`, `code_find_references` | No deterministic review test | Partial |
| 8 | Security analysis | Skill patterns; read-only tools | `grep`, `read`, `code_find_references` | Junction/secret/containment tests only | Partial; no sink-reachability analyzer |
| 9 | Performance analysis | Static risk guidance only | `grep`, `read`, `code_find_references` | No profiler or measured-bottleneck acceptance | Partial; runtime performance is explicitly out of scope |
| 10 | Change impact | References + imports + endpoints | `code_find_references`, `code_find_imports`, `code_find_spring_endpoints` | Java trace test | Accepted (static) |
| 11 | Git change review | Read-only `git diff` through the shell | `shell` | Existing shell tests; no Java diff acceptance | Partial |
| 12 | Database interaction | Source-level annotations/SQL only | `grep`, `read`, `code_get_symbol_context` | No live database test (by design) | Partial; no JPQL/SQL parser |

Nothing in `SKILL.md` is counted as executable functionality. Modes 5–9 and 11–12
remain agent workflows whose findings need human review; they are **not accepted** as
deterministic analysis features.

### J.4 Large-repository measurements

The opt-in benchmark is
`packages/core/test/codebase/java-large-repo.bench.test.ts`. It generates real Java
sources, walks them with `RepositoryOverview.analyze`, and indexes them with the
production SQLite `CodeIndex` (in-memory database, so the measurement is independent
of host disk pressure).

```
OPENBOTS_BENCH=1 OPENBOTS_BENCH_FILES=2000 bun test --conditions=solid \
  test/codebase/java-large-repo.bench.test.ts
```

Measured on the Windows 11 acceptance host (2,000 files):

| Measurement | Result |
| --- | --- |
| Repository discovery | 16 ms |
| Cold index | 2,421 ms |
| Incremental refresh after 20 modified files | 541 ms (20 files) |
| Deletion of 10 files | 477 ms (0 files indexed) |
| Rename of 5 files | 546 ms (5 files indexed) |
| Symbol lookup (`Service1999`) | 6 ms |
| Indexed files after deletions | 1,990 |
| Heap used after run | 126 MiB |

Test result: **1 pass, 0 fail, exit 0, 4.36 s**. Incremental update, deletion, rename,
index isolation and cancellation are also covered by `test/code-index.test.ts`
(15 tests). This is one host and one repository shape; it is not a cross-platform
performance guarantee.

### J.5 Security acceptance

- The repository walk skips symlinks and junctions and counts them; the new junction
test proves an outside POM is not discovered.
- Configuration values are never read into the result; tests assert passwords, JDBC
  URLs and generated-output values are absent from both structured and rendered output.
- The walk is bounded to 20,000 files, 256 KiB per configuration file and 400 keys /
  200 references per file.
- Analysis is read-only: no source write, no database connection, no Git mutation.
- Project scope is the active Location directory; external paths are refused by the
  existing permission assertion.

### J.6 Remaining limitations and blockers

- **Desktop Java acceptance (Gate 7): NOT TESTED.** No isolated Java fixture was
  driven through the production Electron UI in this pass. Screenshots and the
  To-Do/File Activity/Execution History evidence for a Java analysis run are still
  missing.
- **Build verification E2E: NOT TESTED** for a Java fixture. `build_verify` exists and
  is covered by its own tests, but no Maven/Gradle correction was executed end to end.
- **Modes 5–9, 11–12 are partial.** They rely on agent reasoning and do not have
  deterministic regression fixtures; no fabricated findings are claimed.
- **Cross-module type resolution** remains import-based; ambiguous references are
  labelled rather than guessed.
- **macOS: NOT TESTED.**
- **CI:** hosted GitHub Actions jobs still fail before execution because of the
  account billing restriction; local `bun run check` is green.

### J.7 Decision

Registered-tool discovery, repository traversal, Java call tracing, Spring endpoint
discovery, secret redaction and large-repository behavior are **accepted on Windows**.
The twelve-mode feature as a whole is **partially accepted**: deterministic static
modes pass, agent-reasoning modes and desktop/build E2E remain unverified.
