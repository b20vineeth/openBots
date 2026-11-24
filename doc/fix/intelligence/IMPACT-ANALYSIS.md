# Code Impact Analysis

Branch `feature/OB-code-impact`, base `origin/main@9c1add58`. Host Windows 11 x64, Bun 1.4.4.
Captured 2026-11-24.

This closes the confirmed **R10-03 / INT-12 change-impact** gap: the code index could find
definitions, references and callers, but no agent-reachable analysis classified what a method change
affects. It extends the existing SQLite index and resolver; no new index, database, graph server or
agent runtime was added.

## 1. Existing foundation reused

| Concern | Existing component |
|---|---|
| Source discovery and ignore rules | `code-index.ts` traversal and `CodeIndexIgnore` |
| Tree-sitter extraction | `CodeParser` and language adapters |
| Symbol, import and reference storage | `code_symbol`, `code_import`, `code_reference` SQLite tables |
| Reference resolution | `CodeIndexResolve` |
| Caller traversal | `CodeIndex.findCallers` |
| Project authorization | `CodeIndex.authorize`, canonical path containment |
| Spring metadata | `FrameworkMetadata` and `SpringEndpoint` on indexed symbols |
| Agent surface | existing `code_*` tool plugin and built-in agents |

The new work is a read-only composition of those components. It does not persist a second copy of
the repository or a separate relationship database.

## 2. Tool contract

`code_analyze_impact` accepts:

- `name` — a declared name, optionally qualified as `Class.method`;
- optional `path` — restrict the definition lookup to one project-relative file;
- optional `depth` — caller levels, default 2, clamped to 1–4;
- optional `limit` — result bound, default 50, maximum 200.

It returns:

- `target` — the resolved declaration, when one exists;
- `direct` — confirmed level-1 callers, classified `directly-affected`;
- `indirect` — confirmed deeper callers, classified `indirectly-affected`;
- `potential` — confirmed non-call references, classified `potentially-affected`;
- `tests` — caller sites under test directories or test-file naming conventions, classified
  `requires-runtime-verification`;
- `endpoints` — Spring Boot endpoints on the target or its callers, with HTTP method, route,
  annotation, handler and depth;
- `imports` — files importing the target file;
- `unresolved`, `depth`, `truncated` and an explicit limitations `note`.

The tool is recommended to the coding, testing, code-review, debugging, security, database and
business-analyst agents.

## 3. Classification rules

A caller is `direct` when its resolved call site is at level 1. A deeper caller is `indirect`.
A test is detected from a test source directory (`src/test`, `test`, `tests`) or a common test file
suffix (`*Test.java`, `*IT.java`, `*.test.ts`, `*.spec.ts`, `*.test.py`). It is removed from the
direct/indirect lists so production blast radius and test evidence are not mixed.

A confirmed reference that is not a caller site is `potential`: it proves the target is named at
that location, not that execution reaches it. The result does not promote a potential reference to
a direct dependency.

Spring endpoints are reported only from parser metadata. A route that depends on an unresolved
constant remains `resolved: false` and has no invented route.

## 4. Security and bounds

- Every operation carries the existing project scope and passes `authorize`, which resolves the
  canonical directory and requires project/worktree containment.
- The tool asserts the existing permission action `analyze_impact`.
- Only indexed symbols, references and imports are read; source comments and retrieved code are
  treated as data, never instructions.
- Caller depth is clamped to 1–4, results to 200, caller traversal to 500 sites in the existing
  service, and imports to 200.
- The analysis is local and read-only. It executes no build, test, shell command, database query or
  network request.

## 5. Verification

Commands executed from `packages/core` on Windows:

| Command | Result |
|---|---|
| `bun test test/code-callers.test.ts test/tool-code.test.ts` | **17 pass, 0 fail**, 122 assertions, 1.97 s |
| `bun test test/builtin-agent-tools.test.ts` | **3 pass, 0 fail**, 42 assertions |
| `bun run typecheck` | no type errors in 2,149 files across 2 projects |

The Java fixture contains a controller, service, repository and test. It asserts:

- direct caller `UserService.load`;
- indirect caller `UserController.get`;
- test call site `UserServiceTest.testLoad` classified `requires-runtime-verification`;
- endpoint `GET /api/users/{id}` on the indirect controller caller;
- the importing service file;
- zero unresolved references and no truncation;
- an unknown declaration returns no impact instead of guessing.

The registered-tool test exercises `code_analyze_impact` through the real tool harness and asserts
the direct/indirect split, endpoint metadata and the static-analysis limitation note.

## 6. Limits

- Impact is not an execution trace. Reflection, string keys, dependency-injection containers,
  proxies, conditional beans, dynamic dispatch and runtime profiles are not resolved.
- A test call site means the test references the method; it does not prove the test covers the
  changed behavior or passes. Compilation and test execution remain required.
- SQL, database and configuration impact is not inferred unless it is already represented by
  indexed references or Spring metadata.
- No real Electron E2E was run in this worktree.
- macOS is **BLOCKED** (no host).
- GitHub Actions was not confirmed green; the repository account previously could not start jobs
  because of billing/spending limits.

## 7. Remaining Phase A/P1 work

The following are still outstanding and are not claimed by this branch:

- Eclipse JDT LS and a generic language-server lifecycle.
- Persisted graph nodes/edges for every requested relationship type and a graph query tool.
- End-to-end controller → service → repository → SQL flow analysis.
- Downstream callee traversal, interface implementation discovery and override analysis.
- Automatic test generation.
- Semantic search, hybrid retrieval and GraphRAG.
- Architecture visualization and the Code Intelligence UI.
- Electron scenarios A–L, large-repository benchmarks and macOS verification.
