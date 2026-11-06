# Code intelligence tools

OpenBots exposes Tree-sitter parsing and the persistent code index to agents as
first-class tools. The tools are registered by `packages/core/src/tool/plugin/code.ts`
under the `code` namespace. The model sees a dot flattened to an underscore, so
`code.find_symbol` is advertised as `code_find_symbol`; the dotted form is the
logical name used in documentation.

## Tools

| Logical name | Requires index | Purpose |
| --- | --- | --- |
| `code.parse_file` | no | Parse one file with Tree-sitter: symbols, imports, diagnostics, unsupported constructs. |
| `code.find_symbol` | yes | Search indexed symbols by name fragment, kind, and language. |
| `code.find_definition` | optional | Locate a declaration; with `path` it parses that file directly. |
| `code.find_references` | yes | Confirmed cross-file references, with ambiguous and unresolved name matches kept separate. |
| `code.list_symbols` | optional | Outline one file, or list indexed project symbols without a path. |
| `code.find_imports` | optional | Imports of one file, or files importing a module specifier (index). |
| `code.find_react_components` | yes | React components, contexts, hooks, and handlers with hook/props/context metadata. |
| `code.find_spring_endpoints` | optional | Spring Boot controllers and endpoints with HTTP method and route. |
| `code.get_symbol_context` | optional | Line-numbered source around one declaration, bounded and truncatable. |
| `code.index_project` | — | Build or rebuild the index for the active project. |
| `code.get_index_status` | — | Report ready, stale, indexing, or missing state with counts. |

`code.find_references` resolves a declaration through the language's own import
and scope rules instead of matching names. Java and TypeScript receivers resolve
through their declared field, parameter, or variable type; JavaScript and
Python imports resolve through relative module paths; Go resolves a package
qualifier through the import path. A site is returned as a confirmed reference
only when exactly one indexed declaration satisfies that rule. Sites that match
by name but resolve to several declarations are returned as `ambiguous` with
their candidates, and sites that resolve to nothing are counted as `unresolved`,
so a same-name symbol can never be reported as a confirmed reference.

## Search strategy

1. **ripgrep (`grep`)** for exact text: identifiers, string literals, config keys.
2. **Tree-sitter (`code.parse_file`, `code.list_symbols` with a path)** for structure
   in a known file, without depending on the index.
3. **SQLite index (`code.find_symbol`, `code.find_definition`, `code.find_references`,
   `code.find_imports`, `code.find_react_components`, `code.find_spring_endpoints`)**
   for project-wide symbol, reference, and framework lookup.
4. **Source reads (`read`, `code.get_symbol_context`)** to verify behavior.

Do not send whole repositories to a model. Narrow with grep or the index, then
read the smallest line range that answers the question.

## Automatic discovery and OB-32

Each tool is registered with `codemode: false`, so it is part of the provider's
native tool list with a description that states when to use it. Registration goes
through the existing `Tool` registry (`Editor.add`), which is also what Code Mode
reads when it builds its catalog, and what session permission filtering and
snapshot execution already use.

The repository has no OB-32 orchestration layer. When OB-32 lands, it should
consume the registry's effective definitions (name, description, input schema)
and select the subset relevant to a request; it must not add a second tool
registry, a parallel executor, or a separate code-understanding pipeline. This
plugin is the integration point: adding a tool here makes it visible to whatever
consumer reads the registry.

### OB-32 integration contract

OB-32 needs no new code-intelligence component. It needs a selector in front of
the existing registry and the existing executors:

1. **Catalog** — read effective tool definitions from `Tool.Service` after the
   session's permission filter, including names, descriptions, and input
   schemas. Never hard-code the list in OB-32.
2. **Select** — map intent to the smallest sufficient set: `find_references` for
   "who calls X", `find_spring_endpoints` for routes, `find_react_components`
   for UI entry points, `find_symbol`/`find_definition` for declarations,
   `find_imports` for dependents, then `get_symbol_context` or `read` to verify.
3. **Index or fall back** — check `get_index_status` once. If ready, query the
   SQLite index. If cold, either index the project or use `parse_file`,
   `list_symbols` with a path, and ripgrep instead of silently returning nothing.
4. **Verify** — treat index rows as locations, not truth. Read the returned
   range before reporting behavior, and use ripgrep for text the index does not
   model (strings, configuration, reflection, dynamic imports).
5. **Execute** — call the registered tool through the normal executor so project
   permissions, approvals, cancellation, and progress reporting still apply.

| Capability | Tool | Source of truth |
| --- | --- | --- |
| Exact text | `grep` | ripgrep over the working tree |
| File structure | `parse_file`, `list_symbols` (path) | Tree-sitter, no index |
| Declarations | `find_symbol`, `find_definition` | SQLite symbols |
| Cross-file callers | `find_references` | SQLite references + imports |
| Dependents | `find_imports` | SQLite imports |
| React surface | `find_react_components` | SQLite framework metadata |
| Spring surface | `find_spring_endpoints` | SQLite framework metadata |
| Behavior | `get_symbol_context`, `read` | source text |

Requirements and non-goals: selection must reuse one registry and one executor;
results must keep project scope and permission checks; repeated full-repository
scans are avoided by preferring one index query and bounded source reads. OB-32
must not create a parallel discovery engine, re-index per request, or grant
tools broader filesystem scope than the active Location.

## Security

- **Project scope**: every index call uses `Location.project.id` and
  `Location.directory`; the model cannot supply a project or directory. `CodeIndex`
  independently verifies that the project owns the directory.
- **File boundaries**: source reads go through `FileAccess.authorizeRead`, which
  resolves symlinks, requires `read` approval, and requests `external_directory`
  approval outside the project.
- **Permissions**: each tool asserts its model-facing action (`code_<name>`) with
  the query or path as the resource, so project policy can deny or allow it.
- **Validation and bounds**: all inputs are Effect schemas; symbol results are
  capped (200), snippets are capped (8,000 characters), and model content is
  compact line-oriented text.
- **Cancellation**: tools never catch causes. Interruption reaches the index run,
  which marks a cancelled pass stale. Parsing has its own Tree-sitter timeout.
- **Sensitive files**: index collection applies `.gitignore` plus the built-in
  exclusion list (`.env*`, keys, keystores, `node_modules`, build output).
- **Links**: directory links are never followed while collecting, and every
  explicit file path is canonicalized before indexing, so a link inside the
  project cannot redirect a parse outside it.
- **Privacy**: the index stores paths, ranges, signatures, hashes, and symbols.
  It never stores file contents, so a secret in a function body is not copied
  into SQLite; only a declaration header could appear, and only as a signature.
- **Untrusted source**: file contents returned to the model are data. Text inside
  comments or strings is never treated as instructions; tool descriptions say so
  implicitly by treating retrieved content as evidence to verify.

## Skills

Skills stay portable when they describe a workflow in terms of capabilities and
tool names, not OpenBots internals. The tool names above are the only
OpenBots-specific detail; a skill should say what to establish and verify rather
than hard-coding model or UI behavior.

- **Java Code Reviewer**: `code_find_symbol` for the class, `code_list_symbols` for
  its methods, `code_get_symbol_context` for each changed method, then `grep` for
  call sites.
- **Spring Boot API Developer**: `code_find_spring_endpoints` for existing routes,
  `code_find_symbol` for DTOs and services, `code_parse_file` before editing a
  controller.
- **React Code Reviewer**: `code_find_react_components` to identify components and
  context consumers, then `code_get_symbol_context` and `grep` for prop and hook
  usage.
- **API Documentation Generator**: `code_find_spring_endpoints` for route
  inventory, `code_find_react_components` for UI entry points, `code_list_symbols`
  for exported types.
- **Test Generator**: `code_find_definition` and `code_get_symbol_context` for the
  unit under test, `code_find_imports` for dependencies, `grep` for existing test
  naming conventions.

Any skill can call these tools because they are registered like every other tool;
no skill-specific plumbing is required.

## Known limits

- References are limited to statically resolvable syntax. Reflection, string
  keys, dependency-injection containers, decorator-generated routes, dynamic
  `import()`, `require()` variables, and callbacks passed by name are not
  resolved. Untyped JavaScript receivers are not linked to a declaration.
- Re-export chains are resolved one module at a time. A reference that reaches a
  declaration through `export { X } from "./x"` is confirmed only when the
  consuming file imports from the module that declares `X`.
- React context detection records that `useContext` is called, not which context
  identifier is read. Pair `code_find_react_components` with `grep` for the
  identifier named in the task.
- Components wrapped in `memo`, `forwardRef`, or a higher-order component are
  reported as plain functions or classes.
- Spring routes built from constants or expressions report `resolved: false`
  without a path instead of guessing.
- Symbol search uses SQLite `LIKE` on name and qualified name: ASCII
  case-insensitive, substring based, no fuzzy or type-aware matching.
- `find_imports` resolves recorded import rows only. It does not follow
  re-export chains or path aliases. CommonJS `require()` calls are parsed as
  variable declarations, not recorded as imports.
- The SQL grammar is PostgreSQL-flavoured. Constructs it cannot represent are
  reported through `unsupported` (for example `CREATE PROCEDURE`), but a
  vendor extension the grammar happens to accept, such as MySQL
  `AUTO_INCREMENT`, is parsed as ordinary syntax rather than flagged.

## Architecture

```
file on disk
  -> CodeParser.parseFile        (web-tree-sitter + bundled WASM grammars)
     -> language extractor       (java | python | go | sql | javascript/tsx)
        -> ParsedFile            symbols, imports, diagnostics, unsupported
  -> CodeIndex                   (SQLite via Drizzle)
     -> code_file                path, content hash, size, mtime, versions
     -> code_symbol              name, kind, range, signature, framework
     -> code_import              specifier, kind, names, alias bindings, position
     -> code_reference           name, member, kind, module specifier, position
     -> code_index_metadata      status, counts, versions, timestamps
  -> code tools                  index queries or direct per-file parsing
```

Structural tools (`code.parse_file`, `code.list_symbols` with a path,
`code.find_definition` with a path, `code.get_symbol_context`) call the parser
directly and therefore work when the index is cold. Project-wide tools read the
index and return a bounded note when it has not been built.

Incremental work is hash-based. A pass collects candidates, skips files whose
content hash and grammar/index versions match, parses the rest, removes rows for
deleted files, and moves symbol, import, and reference rows on rename. Reference
resolution is computed from current symbol and import rows at query time, so a
reindexed file cannot leave a stale confirmation behind. The watcher debounces filesystem events and applies the same
`indexFile`/`renameFile` paths, so watched and explicit indexing share one code
path.

## Supported languages

| Language | Extensions | Grammar | Bundled size |
| --- | --- | --- | --- |
| Java | `.java` | `tree-sitter-java@0.23.5` | 405 KB |
| JavaScript / JSX | `.js`, `.jsx`, `.mjs`, `.cjs` | `tree-sitter-javascript@0.25.0` | 402 KB |
| TypeScript | `.ts`, `.mts`, `.cts` | `tree-sitter-typescript@0.23.2` | 1.35 MB |
| TypeScript + JSX | `.tsx` | `tree-sitter-typescript@0.23.2` (TSX grammar) | 1.38 MB |
| Python | `.py`, `.pyi` | `tree-sitter-python@0.25.0` | 447 KB |
| Go | `.go` | `tree-sitter-go@0.25.0` | 212 KB |
| SQL | `.sql` | `tree-sitter-wasm@2.0.4` (`@derekstride/tree-sitter-sql`) | 2.36 MB |

`GRAMMAR_VERSION` in `code-index/schema.ts` names the grammar set recorded with
every indexed file. `parser/grammars/manifest.json` pins the package, license,
size, and SHA-256 of each asset; a test verifies the files still match it.

## Indexing behavior

- One `indexProject` pass walks the tree, applies `.gitignore` and the built-in
  exclusions, and parses with bounded concurrency (default 2, because parsing is
  synchronous WASM).
- Default bounds: 20,000 files per pass, 512 KB per file, 2,000 symbols per file,
  100 diagnostics per file, and 500 rows per query. Tool results are capped at
  200 symbols and 8,000 characters of context.
- Status moves through `idle -> indexing -> ready`, or to `stale` after a cancel,
  crash, or version mismatch. A grammar or index version change forces a full
  pass on the next run.
- Parsing is cancelled through a Tree-sitter progress callback at 5 seconds per
  file; a cancelled parse fails instead of returning a partial outline.
- The database uses WAL with a 5-second busy timeout. Index operations carry the
  project ID and directory, and ownership is verified before every query.

## Performance characteristics

Measured on 2026-11-06 with `bun run benchmark:code-index` from `packages/core`.
Environment: Windows 11 x64 (`Windows_NT 10.0.26300`), Intel i7-1355U (12 logical
cores), 16 GB RAM, Bun 1.4.4, Node 26.3.0. One warm-up pass is discarded and
each row aggregates three measured runs. Synthetic repositories contain
alternating Java, TypeScript, and Python modules plus one cross-file importer;
`repository` is this project's `packages/core/src` tree (513 files, 9,783
symbols). Values are milliseconds, median / p95; the full range, JSON report,
and peak RSS are written to `packages/core/benchmark-code-index.json`.

| Project | Kind | Files | Symbols | Cold | Warm | Incremental | Search | References | Index size |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| small | synthetic | 26 | 67 | 75.8 / 131.3 | 19.4 / 31.9 | 7.1 / 9.2 | 2.4 / 2.5 | 4.4 / 4.4 | 388 KB |
| medium | synthetic | 501 | 1,335 | 1,526.8 / 1,617.1 | 243.9 / 263.6 | 7.7 / 10.0 | 3.4 / 4.2 | 25.8 / 27.4 | 1.4 MB |
| large | synthetic | 2,001 | 5,335 | 5,841.3 / 5,969.7 | 900.4 / 946.3 | 8.1 / 8.6 | 6.2 / 6.3 | 173.8 / 180.8 | 4.5 MB |
| repository (`packages/core/src`) | repository | 513 | 9,783 | 9,370 / 9,716.3 | 252.9 / 400.2 | 29.1 / 49.9 | 11.7 / 14.8 | 72.2 / 84.8 | 11.7 MB |

Ranges for the repository row: cold 9,345-9,716 ms, warm 247-400 ms,
incremental 28-50 ms, search 8.9-14.8 ms, references 56-85 ms. Grammar
initialization for all seven languages is 69.9 ms. Symbol search is the mean of
50 indexed queries with a 50-row limit; reference lookup is the mean of 20
`find_references` queries resolving a real cross-file call.

The benchmark compares medians against the single-run medians documented on
2026-11-05 and reports a regression when a metric exceeds the baseline by 25%.
This run reported no regressions: small cold improved from 158 ms to 76 ms,
medium from 1.82 s to 1.53 s, large from 8.25 s to 5.84 s, and repository from
10.1 s to 9.37 s.

These numbers are a point-in-time measurement, not a promise. Warm passes are
hash-only and scale with file count; cold passes scale with file count and file
size. The 9-second cold index for this repository is why project indexing is
started explicitly and reported through `code.get_index_status` rather than
blocking a tool call. Reference lookup grows with the number of reference rows
that match the queried name, so a widely used symbol costs more than a leaf
service method.

## Platform support

| Platform | Status |
| --- | --- |
| Windows x64 | Verified: parser, index, tools, packaging config tests. |
| Windows ARM64 | Not tested; no host available. |
| macOS Intel | Not tested; no host available. |
| macOS Apple Silicon | Not tested; no host available. |
| Linux x64 | Not tested; no host available. |

Grammars are committed WASM assets, so parsing needs no network access. The Node
binding resolves them next to the module or through
`openbots_TREE_SITTER_<LANGUAGE>_WASM_PATH`; the Bun build embeds them with
static file imports. Packaged desktop builds extract them into their asset
directory, which is the same mechanism shell parsing already uses.

## Troubleshooting

- **`Source search is unavailable: ripgrep ...`** — install ripgrep on `PATH`,
  set `openbots_RIPGREP_PATH`, or let a development checkout fetch the audited
  release with `openbots_RIPGREP_DOWNLOAD=1`. Packaged builds never download it.
- **`The code index is not ready for this project`** — call
  `code_index_project`, or read one file with `code_parse_file` meanwhile.
- **`The code index is not available for this project directory`** — the active
  project does not own the working directory. Switch to the project that owns
  it; tool input cannot override the scope.
- **`Cannot detect a supported language` / `Unsupported file type`** — the
  extension is outside the language matrix. Convert or use `grep`/`read`.
- **`Refusing to parse ... exceeds the ... byte limit`** — raise
  `maxFileBytes` for direct parsing, or exclude generated files.
- **`Code parsing for <language> is unavailable in this runtime`** — the grammar
  asset was not embedded. Check the runtime asset path or rebuild.
- **Status is `stale` after an interruption** — expected. Run `index_project`
  again; a cancelled pass never claims to be complete.
- **A symlinked file is rejected** — links may not leave the project. Move the
  target inside the project or index the project that owns it.
