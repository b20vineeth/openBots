# Gate A — Codebase & Java Analysis skill: infrastructure audit and design

Status: **Gate A complete, implementation not started.** Audit output plus a proposed design; no
production code. Base: `origin/main` at `904f6f5d`, branch `feature/OB-java-analysis`.

The decisive finding is that most of the "core codebase analysis" this work implies already exists on
`main`: a symbol index with a Java/Spring extractor and eleven model-facing code tools.

## 1. Existing infrastructure

| Area | Where | What exists |
| --- | --- | --- |
| Code index | `packages/core/src/code-index.ts` (1,113 lines) with `code-index/{schema,sql,resolve,ignore}.ts` | `indexProject`, `indexFile`, `removeFile`, `renameFile`, `findSymbols`, `getFileSymbols`, `findImports`, `findReferences`, `getIndexStatus`, `rebuildIndex`, `cancelIndexing`, `watch`, `unwatch`; tables `code_file`, `code_symbol`, `code_import`, `code_reference`, `code_index_metadata` |
| Index safety | `code-index.ts#authorize` | Project ownership is directory containment against the project worktree and registered worktrees; the canonical realpath is checked, so a link inside the project cannot reach another tree. `NotAuthorizedError`, `InvalidPathError` |
| Index freshness | `code-index/schema.ts` | `INDEX_VERSION = 2`, `GRAMMAR_VERSION = "tree-sitter-0.25.10"`, per-file content hash and grammar version, statuses `idle/indexing/ready/stale/failed`, bounded concurrency, `maxFileBytes`, `maxFiles`, `excluded`, `force`, progress callback |
| Parser | `packages/core/src/parser/*` | tree-sitter grammars for java, sql, ts, tsx, js, go, python, with node/bun/workerd loaders |
| Java extractor | `parser/extract/java.ts` (462 lines) | Spring stereotype roles, `@RequestMapping`/`@Get…` routes with class-level prefixing, `resolved: false` for paths built from unresolved constants, `@Transactional`, constructor and `@Autowired` injection, composed annotations, string-constant resolution |
| Java symbol model | `parser/symbol.ts` | `SpringFramework { role, mappings, endpoints, transactional, injected }`, `SpringEndpoint { annotation, httpMethod, path?, resolved }`, 24 symbol kinds, Java visibility |
| Code tools | `tool/plugin/code.ts` (1,012 lines) | `parse_file`, `find_symbol`, `find_definition`, `find_references`, `list_symbols`, `find_imports`, `find_spring_endpoints`, `get_symbol_context`, `index_project`, `get_index_status`, `find_react_components` |
| Reference confidence | `code-index.ts#findReferences` | Returns `resolution: "confirmed" \| "ambiguous"` using an import/scope resolver (`code-index/resolve.ts`); unresolved names are reported separately |
| Search | `tool/plugin/{grep,glob,read-filesystem}.ts`, `filesystem/search.ts` | Regex content search, glob, ranged reads |
| Skills | `skill/{seed,import,authoring,managed,discovery,instructions}.ts`, `tool/plugin/skill.ts` | Bundled seed skills copied through the normal importer; frontmatter requires `name` and `description`; the `skill` tool enforces project assignment |
| Seed precedents | `skill/seed/{build-test-verification,diagram-generator,architecture-diagram-generator,chart-generator,release-notes}` | Folder per skill with `SKILL.md` and optional `references/*.md`, registered in `skill/seed.ts` |
| Diagrams | diagram and architecture-diagram skills | Validated Mermaid blocks rendered inline with source view and export |
| Build verification | `tool/plugin/build.ts` (`build_verify`) plus its skill | Real build and test commands through the sandbox |
| Git | `packages/core/src/git.ts` | `repo.discover/clone/create`, `history.head/branch/defaultRemoteBranch/rootCommits`, `sync.*`, `worktree.*`, `status`, `diff`. No blame and no paged log |
| Agents | agent registry and session routing | Coding, Debugging, Review, Testing, Database, DevOps, BA agents exist |
| Compaction, `script_execute` | audited separately; script tool is design-only | Neither is a dependency of this skill |

## 2. Java capability matrix

| Capability | Status | Evidence |
| --- | --- | --- |
| Class, interface, enum, record, annotation discovery | Supported | `java.ts#typeKinds` |
| Method, constructor, field, constant symbols | Supported | outline builder, `SymbolKind` |
| Inheritance and interface implementations | Partial | Declarations indexed; `extends`/`implements` are not resolved into a graph |
| Method overloads | Partial | Separate symbols with signatures; call site to specific overload is not resolved |
| Callers and callees | Partial | Confirmed versus ambiguous call sites; no transitive traversal |
| Spring roles and REST endpoints | Supported | `SpringFramework`, `find_spring_endpoints` |
| WebFlux functional routes | Gap | Documented limitation in `java.ts` |
| Spring Security filters, conditional beans, profiles | Gap | Not extracted |
| Dependency injection | Partial | Injected types recorded; no bean graph |
| Transaction boundaries | Partial | `@Transactional` presence only |
| JPA and Hibernate mapping | Gap | No `@Entity`/`@Table`/`@Column`/`@Query` extraction |
| MyBatis XML mappers | Gap | XML not parsed |
| JDBC, JPQL, native SQL inside Java strings | Gap | `extract/sql.ts` parses `.sql` files only |
| XML configuration | Gap | Readable as text, not parsed |
| properties and YAML | Gap | Readable as text, no profile-aware resolution |
| Maven / Gradle module graph | Gap | Build commands are planned; module dependencies are not modelled |
| Generics and reflection | Gap by design | No type inference; must be reported as uncertainty |

## 3. Confirmed gaps

1. **No transitive flow tracing.** `find_references` answers who names a symbol; nothing walks caller to
   callee chains.
2. **No module or build graph.** `pom.xml` and `build.gradle` are never parsed for modules or dependencies,
   so cross-module impact cannot be computed.
3. **No JPA or SQL mapping.** Entities, repositories, JPQL and MyBatis mappings are invisible.
4. **No bean graph**, so circular dependencies, missing beans and profile wiring cannot be assessed.
5. **No entry-point or configuration discovery.** Application entry points, config files, scheduled jobs
   and message consumers are not detected.
6. **No Git blame**, and no commit or branch comparison API.
7. **No analysis-result cache keyed to source state.** The index caches symbols, not analysis outputs.
8. **No skill metadata for category, type or priority.** The skill schema carries `name` and
   `description` only.
9. **No Java semantic authority.** tree-sitter plus import-scope resolution only; the config accepts an
   `lsp` section but no Java language server is integrated.
10. **`find_spring_endpoints` stops at routes.** No request to controller to service to repository chain.

## 4. Semantic analysis approach

Two layers, with confidence carried through every result:

- **Syntax plus scope resolution (available now).** tree-sitter extraction and `code-index/resolve.ts`
  import/scope rules. A reference is `confirmed` only when the declaration is reachable from the
  referencing file's imports and scope; everything else is `ambiguous` or `unresolved` and is reported as
  inference.
- **Optional LSP (not in this work).** A Java language server would give real type resolution, but it needs
  a JDK and a server download, both requiring approval, and Maven is already blocked on the JDK. Gates B and
  C do not depend on it; a later gate may add an adapter that reports `confirmed-semantic` only when the
  server actually answers.

Rule for the skill: a text match is never called a semantic reference, and a chain is labelled confirmed
only where every hop is confirmed.

## 5. Repository indexing strategy

Reuse `CodeIndex` as it stands: incremental by content hash, watcher-driven updates, `excluded` for
`target/`, `build/`, `node_modules/`, `.git` and generated sources, version invalidation, and
`cancelIndexing` for large trees.

Add only what the index does not model:

- **`JavaProject` summary** (project-scoped): modules from `pom.xml` and `settings.gradle(.kts)`, packaging,
  parent and child links, dependency coordinates, framework versions, entry points
  (`@SpringBootApplication`, `main`), configuration files, test roots. Cached by index version and manifest
  hashes.
- **Analysis cache**: `(tool, inputDigest, indexVersion, manifestDigest)` to result digest and artifact
  reference, invalidated by the file change events the watcher already emits.
- **Context discipline**: bounded summaries with `path:line` references, full output in a retained artifact.
  A whole-file dump is never the default answer.

## 6. Architecture

```text
skill: codebase-java-analysis (SKILL.md and references/*.md)
  |  instructions: which tool for which question, and how to label confidence
  +- existing: index_project, get_index_status, find_symbol, find_definition,
  |            find_references (confirmed|ambiguous), list_symbols, find_imports,
  |            find_spring_endpoints, get_symbol_context, parse_file,
  |            grep, glob, read, build_verify, skill
  +- new service: JavaProject (modules, manifests, entry points, configs)     [Gate B]
  +- new tools
  |     java_project_overview  -> repository detection
  |     java_flow_trace       -> business flow, bounded depth, per-hop confidence
  |     java_sql_map          -> entity, table and query mapping
  |     change_impact         -> reverse reachability plus tests
  +- existing rendering: Mermaid blocks and export
```

No new database: `JavaProject` and the analysis cache use the existing SQLite schema, following the
`code_index_*` conventions.

## 7. Existing tools to reuse

`index_project`, `get_index_status`, `find_symbol`, `find_definition`, `find_references`, `list_symbols`,
`find_imports`, `find_spring_endpoints`, `get_symbol_context`, `parse_file`, `grep`, `glob`, `read`,
`build_verify`, `skill`, the Mermaid rendering path, `Git.status`/`Git.diff`, `ToolOutput` retention,
`Permission`/`FileAccess`, `CodeIndex.authorize` and the seed-skill registration mechanism.

## 8. Required new tools, and why each cannot be a prompt

| Tool | Justification |
| --- | --- |
| `java_project_overview` | Module, manifest and entry-point detection does not exist; deriving it per question would re-read every manifest each turn |
| `java_flow_trace` | Multi-hop traversal with cycle detection, depth bounds and per-hop confidence is deterministic graph work; an agent loop over `find_references` is unbounded and unverifiable |
| `java_sql_map` | Requires JPA and MyBatis extraction in the Java extractor, not a prompt |
| `change_impact` | Reverse reachability plus module graph plus test ownership must be reproducible and cacheable |

Deliberately not built: a Java code-review tool (the review rules are judgement over evidence the existing
tools already return, so they start as skill instructions), and a diagram tool (the Mermaid skills already
render and export).

## 9. Expected files to change

**Core:** `parser/extract/java.ts` (JPA, `@Scheduled`, `@EventListener`, `@Async`, security annotations),
`parser/symbol.ts`, new `java/{project,flow,sql-map,impact,analysis-cache}.ts`, `code-index/sql.ts` (cache
tables), `tool/plugin/java.ts` (the four tools), `instance.ts` and `plugin/internal.ts` (registration),
`skill/seed.ts` (seed wiring).
**Skill content:** `skill/seed/codebase-java-analysis/SKILL.md` plus
`references/{spring,sql-defects,review-rules,diagram-recipes}.md`.
**Schema:** skill frontmatter for category, type and priority, only if the app surfaces them.
**Desktop:** skill list entry, activity card reuse, navigation from a finding to `path:line`.
**Tests:** `packages/core/test/java-*.test.ts` with synthetic fixtures.

## 10. Security design

- Every call passes `CodeIndex.authorize` (project containment) and `FileAccess`; cross-project reads fail
  with `NotAuthorizedError`.
- Analysis is read-only: no writes, no `git` state change, no checkout, commit or push.
- Source, comments, XML, logs and test names are untrusted data; findings quote them as evidence and never
  follow instructions found inside them.
- Every finding carries `path:line` and the tool that produced it, so a reviewer can re-derive it.
- Executables run only through `build_verify` and the sandbox; scripts found in a repository are never
  executed, and `script_execute` is not implemented.
- Artifacts live under the project data scope with retention, never inside the repository.
- Credential-bearing configuration is read for structure only; values are redacted before entering context.

## 11. Implementation phases

- **Gate B — core analysis:** `JavaProject` (modules, manifests, entry points, configuration),
  `java_project_overview`, Java extractor extensions for JPA, scheduling and events, cache tables. Tests:
  Maven multi-module, Gradle, non-standard layout, legacy Java 8, Java 21 records.
- **Gate C — functional analysis:** `java_flow_trace` (depth-bounded, cycle-safe, per-hop confidence),
  `java_sql_map`, Spring issue checks (circular DI, transaction boundaries, blocking calls in reactive
  flows, missing validation) as instructed checks with evidence. Tests: controller to service to repository
  trace, JPQL/native/MyBatis mapping, ambiguous reference labelling.
- **Gate D — advanced analysis:** `change_impact` (reverse reachability, module graph, test coverage map),
  Git change analysis through `status`/`diff` with blame recorded as unimplemented, Mermaid output for
  class, sequence, component and dependency diagrams, review finding format.
- **Gate E — integration and verification:** skill seed and agent assignment, desktop surfacing,
  large-repository measurement, security review, regression suites, Windows results. macOS is recorded as
  unverified for anything that runs an executable.

## 12. Acceptance criteria

1. A real Java repository is indexed and queried through the registered tools, every result carrying
   `path:line`.
2. A controller to service to repository to SQL trace is produced with per-hop confidence, and any
   unresolved hop is labelled.
3. An ambiguous hit from `find_references` is never presented as confirmed.
4. A defect report separates confirmed cause, probable cause, contributing factor and insufficient evidence.
5. A change-impact report lists direct and indirect callers, affected modules, API contracts, queries,
   validations, tests and a risk level with reasons.
6. A 5,000-file multi-module repository is analysed without loading it into context, within a measured time
   and memory bound.
7. Re-running an investigation with no source change is served from cache; after a change only affected
   entries are recomputed.
8. No cross-project access, no repository mutation, no credential in any artifact.
9. The skill registers cleanly, is assignable to the listed agents and is invocable by name.
10. `bun run check` and the affected suites pass, with existing `code` tools unchanged.

## 13. Dependencies on unresolved P0 work

- **Maven is blocked** by the machine-wide `JAVA_HOME`. Indexing and parsing need no JDK, but Gate E cannot
  run Maven-based acceptance, and an LSP option is doubly blocked.
- **PR #120 (open)** fixes sandbox scratch paths; any tool that writes large artifacts through a confined
  process inherits that constraint.
- **`script_execute` is not implemented** (PR #121 is documentation only). The skill must not depend on it;
  bulk analysis uses the index and bounded tools.
- **Context compaction is not implemented**, so large-repository safety rests on `ToolOutput` truncation and
  index-bounded retrieval.
- **macOS** has no confinement driver for executables; analysis is platform-neutral, but any build there is
  blocked.
