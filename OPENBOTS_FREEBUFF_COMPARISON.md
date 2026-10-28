# OpenBots vs Freebuff: Complete Toolset & Architectural Comparison

**Audit Date:** October 2026  
**Target Repository:** OpenBots (`D:\app\proj\opencode-dev`)  
**Reference Benchmark:** Freebuff 37 Built-in Tools (`D:\app\proj\freebuff-main\common\src\tools\params\tool\*.ts` & `agents/types/tools.ts`)

---

## 1. Architectural Philosophy Comparison

| Dimension | OpenBots Approach | Freebuff Approach |
|---|---|---|
| **Core Architecture** | Effect-TS layered microservices with functional effects, fiber supervision, and durable SQLite event log. | TypeScript with Zod schemas, async/await handlers, and centralized JSON-RPC/API router. |
| **Tool Surface Strategy** | **Code Mode + Selective Direct Tools:** Direct tools are reserved for primary primitives (`read`, `write`, `edit`, `patch`, `shell`, `glob`, `grep`, `subagent`, `skill`, `question`, `webfetch`, `websearch`). All other tools (browser, worktree, session, MCP) run inside a JS sandbox via `execute`. | **Flat Tool Array:** 37 distinct top-level tools defined in `ToolName` union and presented directly to the LLM or agent runtime. |
| **Filesystem Mutation** | Dual strategy: unified exact text `edit` + overwrite `write` for standard LLMs, and multi-file unified `patch` for GPT family models. | Codex-style `apply_patch` or `str_replace` / `write_file` with speculative `propose_*` equivalents. |
| **Search Capabilities** | Native bundled `ripgrep` binary with structured JSON stream parsing (`grep`) and glob matching (`glob`). | Ripgrep CLI wrapper (`code_search`) + glob + AST-based subtree parsing (`read_subtree`). |
| **Browser Integration** | Rich Chromium CDP automation (43 operations: accessibility snapshots, evaluate, tracing, CPU profiling, heap dumps, Lighthouse). | Lightweight `browser_logs` and `read_url`. |
| **Cloud Independence** | **100% Local / Direct Provider Keys.** Zero proprietary cloud dependencies. | Includes proprietary platform hooks (`cloud_plan_ready`, `gravity_index`, `lookup_agent_info`). |

---

## 2. Granular Tool-by-Tool Comparison Matrix (37 Freebuff Tools)

Classification taxonomy:
- **Implemented and reachable**: Fully implemented, tested, and actively accessible in OpenBots.
- **Implemented but disabled**: Fully coded, but gated behind configuration or model heuristics.
- **Partially implemented**: Concept or schema present, but core tool execution seam missing.
- **Missing**: Not implemented in OpenBots.
- **Legacy or unused**: Present in repository but deprecated, unreferenced, or non-functional.
- **Unverified**: Implemented in code but unable to run due to external environmental dependencies.

| # | Freebuff Tool Name | Freebuff Purpose | Equivalent in OpenBots | OpenBots Status | Architectural Alignment & Differences |
|---|---|---|---|---|---|
| 1 | `add_message` | Add synthetic turn to context | [`packages/core/src/session/inbox.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/session/inbox.ts) | Implemented and reachable (System Managed) | Handled at the session engine level via durable inbox enqueuing rather than as an LLM-invoked tool. |
| 2 | `add_subgoal` | Subgoal / plan progression | None | Missing | In OpenBots, planning is either conversational in the `plan` agent or tracked in `todowrite`. |
| 3 | `apply_patch` | Codex-style multi-file patch diffs | `patch` ([`tool/plugin/patch.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/patch.ts)) | Implemented and reachable | OpenBots has a full multi-file hunk parser supporting `Add File`, `Update File`, and `Delete File`. Activated automatically for GPT models. |
| 4 | `ask_user` | Prompt user for multiple-choice input | `question` ([`tool/plugin/question.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/question.ts)) | Implemented and reachable | Renders interactive modal chips, checkboxes, and text inputs in the desktop UI and TUI. |
| 5 | `browser_logs` | Fetch browser console logs | `browser.console` ([`plugin-browser/src/rpc.ts#L373`](file:///d:/app/proj/opencode-dev/packages/plugin-browser/src/rpc.ts#L373)) | Implemented and reachable (via Code Mode) | OpenBots provides a much deeper integration including console logs, network traffic, CPU profiling, and heap snapshots. |
| 6 | `cloud_plan_ready` | Signal cloud plan completion | None | Missing (Cloud Specific) | Freebuff-specific cloud platform hook; intentionally not needed for local OpenBots editor. |
| 7 | `code_search` | Search files using ripgrep | `grep` ([`tool/plugin/grep.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/grep.ts)) | Implemented and reachable | OpenBots executes bundled ripgrep with streaming JSON parsing, line numbers, and file context. |
| 8 | `create_plan` | Create structured implementation plan | None (System / Agent level) | Missing as a Tool | OpenBots implements the dedicated `plan` agent mode ([`plugin/plan.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/plugin/plan.ts)) instead of a discrete tool call. |
| 9 | `end_turn` | Conclude agent step | LLM stream completion | Implemented and reachable (Native LLM Protocol) | OpenBots ends turns naturally via LLM output stop/EOS tokens. |
| 10 | `find_files` | Fuzzy file search by description | `glob` ([`tool/plugin/glob.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/glob.ts)) + `explore` agent | Implemented and reachable | Accomplished via `glob` pattern matching or dispatching to the `explore` subagent. |
| 11 | `glob` | Find files matching wildcard pattern | `glob` ([`tool/plugin/glob.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/glob.ts)) | Implemented and reachable | Exact functional equivalent. Matches file paths and returns sorted results. |
| 12 | `gravity_index` | Provision cloud infrastructure/APIs | None | Missing (Proprietary) | Freebuff-specific service provisioning catalog. |
| 13 | `list_directory` | List contents of folder | `read` ([`tool/plugin/read.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/read.ts)) | Implemented and reachable | OpenBots' `read` tool polymorphically handles both files and directories, returning paged line entries. |
| 14 | `lookup_agent_info` | Query agent registry | `opencode.models` + config discovery | Implemented and reachable (via Code Mode) | OpenBots exposes agent and model discovery through `tools.opencode.models`. |
| 15 | `propose_str_replace`| Speculative string replacement | None | Missing | OpenBots executes mutations directly; speculative diffs are previewed in the desktop Review pane before confirmation. |
| 16 | `propose_write_file` | Speculative file creation | None | Missing | Same as above. |
| 17 | `read_docs` | Fetch library documentation via Context7 | None | Missing | OpenBots relies on `webfetch` and `websearch` for documentation retrieval. |
| 18 | `read_files` | Read multiple files from disk | `read` ([`tool/plugin/read.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/read.ts)) | Implemented and reachable | OpenBots' `read` tool reads one target at a time with line offsets and 2,000-line limits; parallel reads are performed via concurrent tool calls in the LLM turn. |
| 19 | `read_subtree` | Read parsed AST/symbols and directory tree | None | Missing | Freebuff parses symbols using Tree-sitter. In OpenBots, AST/symbol extraction is currently missing (LSP client is not yet connected). |
| 20 | `read_url` | Fetch URL and extract text | `webfetch` ([`tool/plugin/webfetch.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/webfetch.ts)) | Implemented and reachable | Exact equivalent. Fetches HTTP/HTTPS URLs and converts HTML to clean Markdown with size caps. |
| 21 | `render_ui` | Render small UI widgets in chat | None | Missing | OpenBots renders markdown, tables, diffs, and question forms, but does not expose a generic arbitrary UI widget tool to LLMs. |
| 22 | `report_project_profile`| Record tech stack / project metadata | None | Missing | OpenBots handles project context via `AGENTS.md` and repository instructions. |
| 23 | `run_file_change_hooks` | Execute post-edit linters / formatters | [`packages/core/src/formatter.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/formatter.ts) | Implemented and reachable (Automatic) | OpenBots automatically formats files on edit/write/patch via `Formatter.Service` without requiring the LLM to call a tool. |
| 24 | `run_terminal_command` | Execute shell command | `shell` ([`tool/plugin/shell.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/shell.ts)) | Implemented and reachable | OpenBots has a rich persistent shell subsystem supporting foreground/background execution, output files, and reactive notification. |
| 25 | `set_messages` | Rewrite conversation history | None | Missing as Tool (Engine Level) | Handled by session compaction and revert engine, not exposed as an LLM tool. |
| 26 | `set_output` | Set final structured output | Handled via Tool / Subagent completion | Implemented and reachable | OpenBots passes subagent output back to parent sessions via `subagent-completion.ts`. |
| 27 | `skill` | Load skill instructions | `skill` ([`tool/plugin/skill.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/skill.ts)) | Implemented and reachable | Exact functional equivalent. Discovers `SKILL.md` files and loads instructions on demand. |
| 28 | `spawn_agents` | Parallel subagent orchestration | `subagent` ([`tool/plugin/subagent.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/subagent.ts)) | Implemented and reachable | OpenBots spawns child sessions with distinct workspaces and inherits or narrows permissions. |
| 29 | `spawn_agent_inline` | Synchronous inline subagent execution | `subagent` ([`tool/plugin/subagent.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/subagent.ts)) | Implemented and reachable | Same as above. |
| 30 | `str_replace` | Exact string replacement in file | `edit` ([`tool/plugin/edit.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/edit.ts)) | Implemented and reachable | Exact functional equivalent. Performs whitespace-resilient exact replacement with `oldString`/`newString` and `replaceAll`. |
| 31 | `suggest_followups` | Suggest clickable followup cards | None | Missing | In OpenBots, followups are generated conversationally by the assistant text. |
| 32 | `task_completed` | Explicit completion signal | None (EOS / natural turn conclusion) | Missing as discrete tool | OpenBots uses natural turn ending; subagents use durable job settlement. |
| 33 | `think_deeply` | Brainstorming / Scratchpad reasoning | Model native reasoning / thinking blocks | Implemented and reachable (Native) | OpenBots supports native provider thinking tags (e.g. Anthropic thinking, Gemini thought blocks) rather than an artificial tool call. |
| 34 | `update_subgoal` | Update plan subgoal status | None | Missing | Handled by `todowrite` when enabled. |
| 35 | `web_search` | Search web for current info | `websearch` ([`tool/plugin/websearch.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/websearch.ts)) | Implemented and reachable | OpenBots supports 5 search engines (Exa, Firecrawl, Tavily, Parallel, TinyFish) with automatic provider fallback. |
| 36 | `write_file` | Create or overwrite file | `write` ([`tool/plugin/write.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/write.ts)) | Implemented and reachable | Exact functional equivalent. Creates missing parent directories and writes entire file. |
| 37 | `write_todos` | Create or update task list | `todowrite` ([`tool/plugin/todo.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/todo.ts)) | Implemented but disabled | Fully coded with status transitions (`pending`, `in_progress`, `completed`, `cancelled`). Gated behind `experimental.todo: true`. |

---

## 3. Prioritized List of Missing Capabilities Worth Implementing

Based on this audit, here is the prioritized ranking of missing tools that would significantly enhance OpenBots:

### Priority 1: High Value & Immediately Actionable
1. **Promote `todowrite` to Default Tool Status:**
   - **Current Status:** Implemented but disabled (`experimental.todo`).
   - **Rationale:** Structured task tracking is critical for complex multi-step coding workflows. Removing the `experimental` gate and exposing `todowrite` by default matches modern coding assistants.
2. **LSP Diagnostics & Symbol Navigation Tool:**
   - **Current Status:** Partially implemented (Schemas & UI settings exist in `packages/schema/src/config/lsp.ts`, but no core execution tool exists).
   - **Rationale:** Implementing `workspace_symbols`, `find_definitions`, and `get_diagnostics` tools bridges the gap between raw text grep and semantic code intelligence.
3. **AST Subtree / Outline Tool (`read_subtree` equivalent):**
   - **Current Status:** Missing.
   - **Rationale:** For exploring large unfamiliar repositories without reading thousands of lines into context, an outline tool that lists classes, functions, and interfaces is invaluable.

### Priority 2: Medium Value Enhancements
4. **Library Documentation Fetcher (`read_docs`):**
   - **Current Status:** Missing (relies on web search).
   - **Rationale:** Direct integration with public documentation registries (MDN, Context7, or DevDocs) provides structured, up-to-date API references without noisy web search results.
5. **Interactive Followup Suggestions (`suggest_followups`):**
   - **Current Status:** Missing.
   - **Rationale:** Adds clickable quick-action chips at the end of assistant turns to accelerate common next steps (e.g. "Run tests", "Commit changes", "Deploy").

### Priority 3: Low Value / Intentional Non-Goals
6. **Speculative Change Tools (`propose_str_replace`, `propose_write_file`):**
   - **Rationale:** Redundant. OpenBots already features the interactive desktop Review pane and Git diff view for reviewing changes before committing.
7. **Cloud Provisioning Hooks (`gravity_index`, `cloud_plan_ready`):**
   - **Rationale:** Not aligned with OpenBots' open-source, local-first, zero-cloud dependency architecture.
