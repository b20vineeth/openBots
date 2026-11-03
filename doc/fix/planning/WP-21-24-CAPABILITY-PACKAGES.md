# OpenBots Capability Work Packages: WP-21 to WP-24
## Execution Plan: Todo Management, LSP, AST Code Outline, and Doc Retrieval

**Date:** 2026-10-27  
**Repository Target:** `D:\app\proj\openbots-dev`  
**Baseline Commit:** `d158a4b` ("chore: land WP-02 ripgrep reliability work with pending app changes")  
**Target Environment:** Windows 10/11 x64, 4 GB RAM Constraint  
**Tracking System:** Integrated into `doc/fix/planning/PLANNING-QUEUE.md` and `doc/fix/OpenBots_Implementation_Plan.md`

---

## 1. Executive Summary & Sequence Roadmap

Following the complete capability and security audit of OpenBots and the recent landing of `WP-02` (ripgrep reliability, provider CLI, and project-first sidebar), four specific developer capability packages are formalized below.

```mermaid
flowchart LR
    WP21["WP-21: Todo Management (P1)<br/>• Audit & Settings Toggle<br/>• Persistence & Project Isolation<br/>• UI Timeline Card"] --> WP22["WP-22: LSP Diagnostics & Symbols (P1)<br/>• Lazy-Loaded LSP Client<br/>• JSON-RPC Stdio Lifecycle<br/>• Diagnostics & Symbols Tools"]
    WP22 --> WP23["WP-23: AST Code Outline (P2)<br/>• LSP DocumentSymbol Re-use<br/>• WASM Tree-sitter Fallback<br/>• Outline API & CLI/UI Tree"]
    WP23 --> WP24["WP-24: Doc Retrieval (P2)<br/>• Section-Aware Chunking<br/>• Lightweight BM25 / FTS5<br/>• Agent Documentation Tools"]
```

### Allocation Summary
| Work Package | Feature / Capability | Priority | Current Status | Primary Architectural Domain | Memory Target (4 GB RAM Budget) |
|---|---|---|---|---|---|
| **WP-21** | Todo Management (`todowrite`) | **P1** | Implemented, disabled by default | `packages/core/src/tool/plugin/todo.ts` + `session-ui` | $\le 2\text{ MB}$ (SQLite metadata) |
| **WP-22** | LSP Diagnostics & Symbols | **P1** | Partially implemented (schema only) | `packages/core/src/lsp/` + `schema/config/lsp.ts` | $\le 180\text{ MB}$ (single lazy server, auto-stop) |
| **WP-23** | AST Code Outline | **P2** | Missing | `packages/core/src/outline/` + `web-tree-sitter` | $0\text{ MB}$ (via LSP) / $\le 15\text{ MB}$ (WASM fallback) |
| **WP-24** | Documentation-Specific Retrieval | **P2** | Missing | `packages/core/src/docs/` + SQLite FTS5 | $\le 15\text{ MB}$ (embedded SQLite virtual index) |

---

## 2. Detailed Work Package Specifications

### WP-21: Todo Management (P1)
**Feature:** Task Tracking & Todo Management (`todowrite`)  
**Current Status:** Implemented in [`packages/core/src/tool/plugin/todo.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/todo.ts), but gated behind `experimental.todo: true`.

#### Objectives & Requirements:
1. **Audit & Expose Setting:** Expose a user toggle in Desktop Settings (`packages/app/src/settings/general/general.tsx`) and configure `todo: true` as a recognized feature flag in `packages/schema/src/config.ts`.
2. **Session Persistence & Projection:**
   - In [`packages/core/src/session/projector.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/session/projector.ts), project `todowrite` tool results directly onto the session metadata (`session_v2.metadata.todos`).
   - Verify that session forking (`session-fork.ts`) and compaction (`compaction.ts`) maintain task list integrity across multi-step execution.
3. **Project Isolation:** Ensure todos are strictly scoped to the active project session and cannot leak across project worktrees or parent-child session trees.
4. **UI Timeline Card:**
   - Add a dedicated visual renderer in [`packages/session-ui/src/tools/tool-renderer.tsx`](file:///d:/app/proj/openbots-dev/packages/session-ui/src/tools/tool-renderer.tsx) for tool `todowrite`.
   - Render tasks with states: `pending` (empty checkbox), `in_progress` (active spinner), `completed` (checked), `cancelled` (strikethrough).

---

### WP-22: LSP Diagnostics & Symbols (P1)
**Feature:** Language Server Protocol Lifecycle, Diagnostics & Symbol Navigation  
**Current Status:** Schema defined in [`packages/schema/src/config/lsp.ts`](file:///d:/app/proj/openbots-dev/packages/schema/src/config/lsp.ts), UI settings in [`packages/app/src/settings/workspaces/project-lsp.ts`](file:///d:/app/proj/openbots-dev/packages/app/src/settings/workspaces/project-lsp.ts), but core execution engine is missing.

#### Objectives & Requirements:
1. **Lazy Server Lifecycle:**
   - Servers must **never spawn on app startup**.
   - Spawn server processes on demand via stdio JSON-RPC when an agent calls an LSP tool or when a matching file extension is loaded.
   - Implement an **idle shutdown timer (10 minutes)** to kill inactive servers and reclaim 80–180 MB of RAM.
   - Enforce a strict **single active server limit** on Windows systems with $\le 4\text{ GB RAM}$.
2. **Stdio JSON-RPC Client:**
   - Implement `packages/core/src/lsp/client.ts` (`LspClient.Service`) with Content-Length framed stdio communication.
   - Support standard methods: `initialize`, `textDocument/didOpen`, `textDocument/didClose`, `textDocument/documentSymbol`, `workspace/symbol`, and `textDocument/definition`.
3. **Diagnostics Buffer:**
   - Capture `textDocument/publishDiagnostics` notifications into a memory-bounded cache in `packages/core/src/lsp/diagnostics.ts`.
4. **Agent Tools:**
   - `lsp_diagnostics`: Query build/lint errors and warnings by file or directory.
   - `lsp_symbols`: Search for symbols (functions, classes, interfaces) across the workspace.
   - `lsp_definitions`: Resolve source file and line definition for an identifier.

---

### WP-23: AST Code Outline (P2)
**Feature:** Hierarchical Code Outline & Symbol Tree  
**Current Status:** Missing.

#### Objectives & Requirements:
1. **LSP DocumentSymbol Reuse:**
   - When an active LSP server is running for the target file, query `textDocument/documentSymbol`. Converts `DocumentSymbol[]` with zero extra CPU or memory overhead.
2. **WASM Tree-sitter Fallback:**
   - When no LSP server is active, fallback to the bundled `web-tree-sitter` WASM runtime ([`packages/core/package.json#L131`](file:///d:/app/proj/openbots-dev/packages/core/package.json#L131)).
   - Do not spawn persistent external parser daemons. Parse the file transiently and discard AST from RAM immediately after building the outline.
3. **Agent Tool (`code_outline`):**
   - Implemented in `packages/core/src/tool/plugin/outline.ts`.
   - Input: `{ path: string, depth?: number }`.
   - Output: Compact, token-efficient hierarchical outline showing class names, methods, signatures, and line boundaries.

---

### WP-24: Documentation-Specific Retrieval (P2)
**Feature:** Section-Aware Document Chunking & Search  
**Current Status:** Missing.

#### Objectives & Requirements:
1. **Section-Aware Chunking:**
   - Split `.md`, `.mdx`, and API specs along heading boundaries (`#`, `##`, `###`) rather than naive character slicing.
   - Tag each chunk with breadcrumb hierarchy (e.g. `Architecture > Session Core > Execution Claim`).
2. **Low-Memory SQLite FTS5 Indexing:**
   - Do not bundle heavy vector databases or local neural embedding models (which would crash a 4 GB machine).
   - Use SQLite FTS5 with BM25 full-text ranking (native to `effect-drizzle-sqlite`). Total index size is $\le 15\text{ MB}$.
3. **Incremental Watcher Sync:**
   - Hook into `Watcher.Service` ([`packages/core/src/filesystem/watcher.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/filesystem/watcher.ts)) to re-index only changed documentation files.
4. **Agent Tool (`read_docs`):**
   - Implemented in `packages/core/src/tool/plugin/read-docs.ts`.
   - Input: `{ query: string, path?: string, limit?: number }`.
   - Returns top matching documentation sections with citations and file locations.

---

## 3. Verification & Governance Criteria

Each work package must satisfy these strict gates before merging to `dev`:
1. **Typecheck & Lint Gate:** Clean run of `bun run typecheck:tsc` and `bun run check`.
2. **Memory Constraint Gate:** Peak RSS memory of the OpenBots processes must not exceed **1.2 GB** during full tool execution on Windows.
3. **Offline / Security Gate:** Zero outbound calls to hosted openbots servers. All tools run locally or via user-configured direct API keys.
