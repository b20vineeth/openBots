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
| `code.list_symbols` | optional | Outline one file, or list indexed project symbols without a path. |
| `code.find_imports` | optional | Imports of one file, or files importing a module specifier (index). |
| `code.find_react_components` | yes | React components, contexts, hooks, and handlers with hook/props/context metadata. |
| `code.find_spring_endpoints` | optional | Spring Boot controllers and endpoints with HTTP method and route. |
| `code.get_symbol_context` | optional | Line-numbered source around one declaration, bounded and truncatable. |
| `code.index_project` | — | Build or rebuild the index for the active project. |
| `code.get_index_status` | — | Report ready, stale, indexing, or missing state with counts. |

`code.find_references` is deliberately not exposed. The parser links imports
within a single file and does not resolve cross-file references, so a reference
tool would guess. Use `grep` for exact identifier occurrences and confirm each
hit structurally with `code.parse_file` or `code.get_symbol_context`.

## Search strategy

1. **ripgrep (`grep`)** for exact text: identifiers, string literals, config keys.
2. **Tree-sitter (`code.parse_file`, `code.list_symbols` with a path)** for structure
   in a known file, without depending on the index.
3. **SQLite index (`code.find_symbol`, `code.find_definition`, `code.find_imports`,
   `code.find_react_components`, `code.find_spring_endpoints`)** for project-wide
   symbol and framework lookup.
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
  re-export chains or path aliases.
