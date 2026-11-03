# OpenBots Tool Inventory & Registry Audit

**Audit Date:** October 2026  
**Repository Target:** `D:\app\proj\openbots-dev`  
**Baseline Snapshot:** OpenBots (derived from openbots 2.1.4 engine)  
**Status:** Read-only capability audit complete

---

## 1. Tool Subsystem Architecture

### 1.1 Tool Registry & Life Cycle
OpenBots manages its tools via an Effect-TS service layer rooted in [`Tool.Service`](file:///d:/app/proj/openbots-dev/packages/core/src/tool.ts#L65).
- **Service & Storage:** [`packages/core/src/tool.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool.ts) maintains in-memory state tracking tools, namespaces, and registration errors.
- **Registration Mechanism:** Internal plugins register capabilities via `ctx.tool.transform((editor) => editor.add({ ... }))`.
- **Code Mode vs Direct Tools:** Tools register with `options: { codemode: boolean }`.
  - When `codemode: false`, the tool is exposed as a top-level native tool definition to the LLM (e.g. `read`, `write`, `edit`, `patch`, `shell`, `grep`, `glob`, `question`, `subagent`, `skill`, `todowrite`, `webfetch`, `websearch`).
  - When `codemode: true` (or omitted), tools belong to namespaces (such as `openbots.*`, `browser.*`, or MCP server tools `server.*`). Instead of bloating the LLM prompt with dozens of individual schema definitions, these tools are grouped into the **Code Mode** JavaScript runtime exposed to the LLM via the single meta-tool **`execute`** ([`packages/core/src/codemode/tool.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/codemode/tool.ts#L80-L90)).
- **Execution Dispatcher:**
  - Runtime dispatcher is implemented in [`packages/core/src/tool.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool.ts#L264-L286) (`Snapshot.execute`).
  - Before tool execution, `PluginHooks.trigger("tool", "execute.before")` runs, allowing input normalization, validation, and repair ([`packages/core/src/plugin/tool-input-repair.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/plugin/tool-input-repair.ts)).
  - After tool execution, `PluginHooks.trigger("tool", "execute.after")` runs, normalizing output content, stripping excessive base64 images ([`packages/core/src/tool.ts#L74-L101`](file:///d:/app/proj/openbots-dev/packages/core/src/tool.ts#L74-L101)), and formatting errors into `Tool.Error`.
- **Session Runner Execution:** [`packages/core/src/session/runner/llm.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/session/runner/llm.ts#L204-L260) passes tool definitions snapshot into the LLM streaming call, handles stream events, and records settlements into durable SQLite events.

---

## 2. Complete Inventory of Built-in Tools

### 2.1 Direct / Primary Tools (`codemode: false`)

| # | Tool Name | Category | Source Path & Line | Implementation Status | Enabled / Disabled Status | Permission Action | Supported Platforms | Agent Availability |
|---|---|---|---|---|---|---|---|---|
| 1 | `read` | Filesystem | [`packages/core/src/tool/plugin/read.ts#L15`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/read.ts#L15) | Implemented and reachable | Enabled by default | `read` (asks on `*.env`) | Windows, macOS, Linux | `build`, `explore`, `plan`, custom |
| 2 | `write` | Filesystem | [`packages/core/src/tool/plugin/write.ts#L20`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/write.ts#L20) | Implemented and reachable | Enabled by default (conditionally swapped for `patch` on specific OpenAI models) | `edit` | Windows, macOS, Linux | `build`, custom (denied on `plan`, `explore`) |
| 3 | `edit` | Filesystem / Diff | [`packages/core/src/tool/plugin/edit.ts#L22`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/edit.ts#L22) | Implemented and reachable | Enabled by default (conditionally swapped for `patch` on specific OpenAI models) | `edit` | Windows, macOS, Linux | `build`, custom (denied on `plan`, `explore`) |
| 4 | `patch` | Filesystem / Diff | [`packages/core/src/tool/plugin/patch.ts#L19`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/patch.ts#L19) | Implemented and reachable | Dynamically activated when model ID includes `gpt-` (non-oss, non-gpt-4) via [`packages/core/src/tool/plugin/patch.ts#L298`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/patch.ts#L298); disables `edit`/`write` | `edit` | Windows, macOS, Linux | `build`, custom (denied on `plan`, `explore`) |
| 5 | `glob` | Search / Navigation | [`packages/core/src/tool/plugin/glob.ts#L15`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/glob.ts#L15) | Implemented and reachable | Enabled by default | `glob` | Windows, macOS, Linux | `build`, `explore`, `plan`, custom |
| 6 | `grep` | Search / Code Search | [`packages/core/src/tool/plugin/grep.ts#L15`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/grep.ts#L15) | Implemented and reachable | Enabled by default (uses bundled/system ripgrep) | `grep` | Windows, macOS, Linux | `build`, `explore`, `plan`, custom |
| 7 | `shell` | Execution / Terminal | [`packages/core/src/tool/plugin/shell.ts#L23`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/shell.ts#L23) | Implemented and reachable | Enabled by default | `shell` (supports command/path permission rules) | Windows (PowerShell/cmd/bash), macOS, Linux | `build`, `explore` (read-only expectation), custom |
| 8 | `subagent` | Orchestration | [`packages/core/src/tool/plugin/subagent.ts#L17`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/subagent.ts#L17) | Implemented and reachable | Enabled by default | `subagent` | Windows, macOS, Linux | `build`, custom (denied in `explore`, `general`) |
| 9 | `skill` | Guidance / Skills | [`packages/core/src/tool/plugin/skill.ts#L10`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/skill.ts#L10) | Implemented and reachable | Enabled by default | `skill` | Windows, macOS, Linux | `build`, `explore`, `plan`, custom |
| 10 | `question` | Interactive / UI | [`packages/core/src/tool/plugin/question.ts#L10`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/question.ts#L10) | Implemented and reachable | Enabled by default | `question` | Windows, macOS, Linux | `build`, `plan`, custom (denied in `general`, `explore`) |
| 11 | `todowrite` | Planning / Progress | [`packages/core/src/tool/plugin/todo.ts#L11`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/todo.ts#L11) | Implemented but disabled by default | Disabled unless `experimental.todo: true` is configured ([`todo.ts#L50`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/todo.ts#L50)) | `todowrite` | Windows, macOS, Linux | `build`, custom |
| 12 | `webfetch` | Web / HTTP | [`packages/core/src/tool/plugin/webfetch.ts#L13`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/webfetch.ts#L13) | Implemented and reachable | Enabled by default | `webfetch` | Windows, macOS, Linux | `build`, `explore`, `plan`, custom |
| 13 | `websearch` | Web Search | [`packages/core/src/tool/plugin/websearch.ts#L12`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/websearch.ts#L12) | Implemented and reachable | Enabled by default (prompts user for provider if unconfigured) | `websearch` | Windows, macOS, Linux | `build`, `explore`, `plan`, custom |
| 14 | `execute` | Meta-Tool / Code Mode | [`packages/core/src/codemode/tool.ts#L80`](file:///d:/app/proj/openbots-dev/packages/core/src/codemode/tool.ts#L80) | Implemented and reachable | Enabled by default unless denied by `execute` permission rule | `execute` | Windows, macOS, Linux | All agents with `execute` permission |

---

### 2.2 Code Mode Namespaced Tools (Invoked via `execute`)

#### A. openbots / Workspace Management Namespace (`openbots.*`)
Registered in [`packages/core/src/tool/plugin/openbots.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/openbots.ts#L105-L283):

| # | Tool Identifier | Category | Source Path & Line | Implementation Status | Enabled / Disabled | Permission | Description |
|---|---|---|---|---|---|---|---|
| 15 | `openbots.session_rename` | Session Control | [`openbots.ts#L111`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/openbots.ts#L111) | Implemented and reachable | Enabled | None (inherits session ownership) | Renames active or specified session |
| 16 | `openbots.session_move` | Session Control | [`openbots.ts#L130`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/openbots.ts#L130) | Implemented and reachable | Enabled | None | Changes working directory for session |
| 17 | `openbots.worktree_create` | VCS / Worktree | [`openbots.ts#L156`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/openbots.ts#L156) | Implemented and reachable | Enabled | None | Creates an isolated Git worktree |
| 18 | `openbots.worktree_list` | VCS / Worktree | [`openbots.ts#L170`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/openbots.ts#L170) | Implemented and reachable | Enabled | None | Lists git worktrees in project |
| 19 | `openbots.worktree_remove` | VCS / Worktree | [`openbots.ts#L182`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/openbots.ts#L182) | Implemented and reachable | Enabled | `edit` | Removes a git worktree directory |
| 20 | `openbots.models` | Model Discovery | [`openbots.ts#L220`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/openbots.ts#L220) | Implemented and reachable | Enabled | None | Searches available LLM models & pricing |

#### B. MCP Resource Tools (`openbots.*`)
Registered in [`packages/core/src/tool/plugin/mcp-resource.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/mcp-resource.ts#L18-L100):

| # | Tool Identifier | Category | Source Path & Line | Implementation Status | Enabled / Disabled | Permission | Description |
|---|---|---|---|---|---|---|---|
| 21 | `openbots.list_mcp_resources` | MCP / Data | [`mcp-resource.ts#L19`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/mcp-resource.ts#L19) | Implemented and reachable | Enabled | `openbots_list_mcp_resources` | Queries resource listings across MCP servers |
| 22 | `openbots.read_mcp_resource` | MCP / Data | [`mcp-resource.ts#L51`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/mcp-resource.ts#L51) | Implemented and reachable | Enabled | `openbots_read_mcp_resource` | Reads binary/text contents of an MCP resource |

#### C. Browser Automation Namespace (`browser.*`)
Registered in [`packages/plugin-browser/src/tools.ts#L34-L57`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/tools.ts#L34-L57) and defined in [`packages/plugin-browser/src/rpc.ts#L155-L490`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L155-L490):

| # | Tool Identifier | Category | Source Path & Line | Implementation Status | Status | Permission | Description |
|---|---|---|---|---|---|---|---|
| 23 | `browser.tabs.list` | Browser Tabs | [`rpc.ts#L156`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L156) | Implemented (Requires Desktop Connection) | Enabled | `browser` | List active browser tabs in Review pane |
| 24 | `browser.tabs.open` | Browser Tabs | [`rpc.ts#L162`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L162) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Open a new tab in Review pane |
| 25 | `browser.tabs.focus` | Browser Tabs | [`rpc.ts#L174`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L174) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Focus tab in Review pane |
| 26 | `browser.tabs.close` | Browser Tabs | [`rpc.ts#L180`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L180) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Close specific tab and abort requests |
| 27 | `browser.preview` | Media / Preview | [`rpc.ts#L186`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L186) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Display image, PDF, HTML, or code in pane |
| 28 | `browser.navigate` | Navigation | [`rpc.ts#L192`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L192) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Navigate tab to URL |
| 29 | `browser.back` | Navigation | [`rpc.ts#L198`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L198) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Navigate back |
| 30 | `browser.forward` | Navigation | [`rpc.ts#L199`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L199) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Navigate forward |
| 31 | `browser.reload` | Navigation | [`rpc.ts#L200`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L200) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Reload tab page |
| 32 | `browser.stop` | Navigation | [`rpc.ts#L206`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L206) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Stop page loading |
| 33 | `browser.frames` | DOM / Hierarchy | [`rpc.ts#L207`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L207) | Implemented (Requires Desktop Connection) | Enabled | `browser` | List frames in tab |
| 34 | `browser.snapshot` | DOM / Accessibility | [`rpc.ts#L216`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L216) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Take accessibility snapshot with element refs |
| 35 | `browser.find` | DOM / Search | [`rpc.ts#L228`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L228) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Find text in page accessibility tree |
| 36 | `browser.evaluate` | Execution / JS | [`rpc.ts#L234`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L234) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Run JavaScript in browser tab/frame |
| 37 | `browser.click` | Interaction | [`rpc.ts#L248`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L248) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Click element ref |
| 38 | `browser.hover` | Interaction | [`rpc.ts#L259`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L259) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Hover element ref |
| 39 | `browser.drag` | Interaction | [`rpc.ts#L260`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L260) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Drag from one ref to another |
| 40 | `browser.fill` | Interaction | [`rpc.ts#L261`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L261) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Replace input/textarea value |
| 41 | `browser.select` | Interaction | [`rpc.ts#L268`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L268) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Select option in `<select>` dropdown |
| 42 | `browser.check` | Interaction | [`rpc.ts#L274`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L274) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Check or uncheck checkbox/radio |
| 43 | `browser.press` | Interaction | [`rpc.ts#L280`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L280) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Send keystrokes / keyboard shortcut |
| 44 | `browser.scroll` | Interaction | [`rpc.ts#L286`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L286) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Scroll page or element |
| 45 | `browser.screenshot` | Media / Screen | [`rpc.ts#L292`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L292) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Capture viewport or full page PNG |
| 46 | `browser.pdf` | Media / Document | [`rpc.ts#L302`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L302) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Print page to PDF file |
| 47 | `browser.files.upload` | File Transfer | [`rpc.ts#L348`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L348) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Upload server files into file input |
| 48 | `browser.files.drop` | File Transfer | [`rpc.ts#L354`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L354) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Simulate drag and drop file into element |
| 49 | `browser.files.list` | File Transfer | [`rpc.ts#L360`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L360) | Implemented (Requires Desktop Connection) | Enabled | `browser` | List downloads/captures in tab |
| 50 | `browser.files.get` | File Transfer | [`rpc.ts#L367`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L367) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Copy downloaded browser file to server workspace |
| 51 | `browser.console` | Debugging / Logs | [`rpc.ts#L373`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L373) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Retrieve console logs & uncaught exceptions |
| 52 | `browser.network.list` | Debugging / Net | [`rpc.ts#L379`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L379) | Implemented (Requires Desktop Connection) | Enabled | `browser` | List captured network requests |
| 53 | `browser.network.get` | Debugging / Net | [`rpc.ts#L385`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L385) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Get details/body of specific HTTP request |
| 54 | `browser.trace.start` | Profiling / Trace | [`rpc.ts#L404`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L404) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Start Chromium performance trace |
| 55 | `browser.trace.stop` | Profiling / Trace | [`rpc.ts#L410`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L410) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Stop performance trace and save report |
| 56 | `browser.trace.analyze` | Profiling / Trace | [`rpc.ts#L416`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L416) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Summarize long tasks, layout shifts, paint times |
| 57 | `browser.cpu.start` | Profiling / CPU | [`rpc.ts#L427`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L427) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Start V8 CPU sampling |
| 58 | `browser.cpu.stop` | Profiling / CPU | [`rpc.ts#L433`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L433) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Stop CPU sampling and write `.cpuprofile` |
| 59 | `browser.cpu.analyze` | Profiling / CPU | [`rpc.ts#L434`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L434) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Read `.cpuprofile` and show hot functions |
| 60 | `browser.heap.snapshot` | Memory / Heap | [`rpc.ts#L444`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L444) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Take V8 heap snapshot |
| 61 | `browser.heap.summary` | Memory / Heap | [`rpc.ts#L450`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L450) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Summarize memory usage by constructor |
| 62 | `browser.heap.query` | Memory / Heap | [`rpc.ts#L456`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L456) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Search heap objects by class name |
| 63 | `browser.heap.object` | Memory / Heap | [`rpc.ts#L462`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L462) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Inspect retainers and outgoing refs of object |
| 64 | `browser.heap.compare` | Memory / Heap | [`rpc.ts#L474`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L474) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Diff two heap snapshots for leak analysis |
| 65 | `browser.lighthouse` | Audit / SEO / a11y | [`rpc.ts#L483`](file:///d:/app/proj/openbots-dev/packages/plugin-browser/src/rpc.ts#L483) | Implemented (Requires Desktop Connection) | Enabled | `browser` | Run Google Lighthouse audit on page |

---

## 3. Discovered Legacy, Incomplete, or Unreachable Tools

1. **LSP Integration (`ConfigLSP` & `LspEvent`):**
   - **Schema:** Defined in [`packages/schema/src/config/lsp.ts`](file:///d:/app/proj/openbots-dev/packages/schema/src/config/lsp.ts) and [`packages/schema/src/lsp-event.ts`](file:///d:/app/proj/openbots-dev/packages/schema/src/lsp-event.ts).
   - **Status:** **Partially implemented / Missing runtime.** While configuration parsers, schemas, and UI settings exist in [`packages/app/src/settings/workspaces/project-lsp.ts`](file:///d:/app/proj/openbots-dev/packages/app/src/settings/workspaces/project-lsp.ts), there is **no LSP client or tool in `packages/core`** that exposes symbols, definition lookup, or hover diagnostics to the agent.
2. **`todowrite` Tool:**
   - **Source:** [`packages/core/src/tool/plugin/todo.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/todo.ts).
   - **Status:** **Implemented but disabled by default.** Requires `experimental: { todo: true }` in `.openbots/config.json`.
3. **`patch` Tool vs `edit`/`write`:**
   - **Source:** [`packages/core/src/tool/plugin/patch.ts`](file:///d:/app/proj/openbots-dev/packages/core/src/tool/plugin/patch.ts).
   - **Status:** Active only for specific OpenAI GPT family models; completely disabled for Claude, Kimi, local models, etc., which use `edit` and `write`.
4. **`OpenAIToolsPlugin` & `AnthropicToolsPlugin`:**
   - **Source:** [`packages/core/src/plugin/optimize.ts#L32-L49`](file:///d:/app/proj/openbots-dev/packages/core/src/plugin/optimize.ts#L32-L49).
   - **Status:** **Legacy / Unused comment:** Comment indicates intentional disabling to preserve `grep` and `glob` rather than forcing shell-based searches.
5. **V1 Migration & Legacy Stubs:**
   - Stubs under `packages/core/src/v1/` and `packages/schema/src/v1/` handle backward compatibility for legacy openbots 1.x configurations.
