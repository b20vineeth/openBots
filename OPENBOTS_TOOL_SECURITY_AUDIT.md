# OpenBots Tool Security & Execution Safety Audit

**Audit Date:** October 2026  
**Repository Target:** `D:\app\proj\opencode-dev`  
**Host Environment Evaluated:** Windows 10/11 x64, 4 GB RAM Constraint

---

## 1. Security Architecture & Threat Vectors

### 1.1 Permission Enforcement Layer
- **Centralized Guard:** Every tool call passes through [`Permission.Service`](file:///d:/app/proj/opencode-dev/packages/core/src/permission.ts) via `permission.assert(...)`.
- **Policy Rulesets:**
  - Evaluated in last-matching-wins order.
  - Supports wildcard patterns (`*`, `*.env*`, specific shell commands).
  - Effects: `"allow"`, `"deny"`, `"ask"`.
  - When `"ask"` triggers, execution halts until an interactive user confirmation is delivered via `Form.Service` ([`packages/core/src/form.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/form.ts)).
- **Subagent Confinement:** Subagents have their permissions strictly narrowed from the parent session ([`packages/core/src/tool/plugin/subagent.ts#L125-L135`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/subagent.ts#L125-L135)). Subagents cannot escalate privileges beyond the parent.

### 1.2 Path Traversal & Filesystem Confinement
- **FileAccess Service:** Located in [`packages/core/src/file-access.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/file-access.ts).
- All paths supplied to `read`, `write`, `edit`, `patch`, and `glob` must resolve within the active project workspace root or be authorized via `external_directory` rules.
- Relative paths are resolved against the project workspace, and path normalization prevents directory traversal exploits (e.g. `../../../../Windows/System32`).
- Sensitive patterns like `*.env` and `*.env.*` are configured with `ask` permissions by default across all agents ([`packages/schema/src/agent.ts#L48-L51`](file:///d:/app/proj/opencode-dev/packages/schema/src/agent.ts#L48-L51)), preventing accidental exfiltration of API keys.

### 1.3 Code Mode Sandbox Confinement
- **Confined JavaScript Environment:** [`packages/core/src/codemode/tool.ts#L71-L78`](file:///d:/app/proj/opencode-dev/packages/core/src/codemode/tool.ts#L71-L78) executes code in a restricted JavaScript sandbox.
- Direct filesystem APIs (`node:fs`, `Bun.file`), process spawning, timers, and dynamic `import(...)` are blocked inside the sandbox.
- Network access from sandbox code is mediated via a wrapped `fetch` with SSRF safeguards. All tool invocations must route through the `tools` object, ensuring permission checks are executed for every individual call.

---

## 2. Windows-Specific Execution Safety

### 2.1 Shell Execution & Path Resolution
- **Shell Selection:** [`packages/core/src/shell/select.ts#L98-L104`](file:///d:/app/proj/opencode-dev/packages/core/src/shell/select.ts#L98-L104) systematically detects available shells on Windows:
  1. `pwsh.exe` (PowerShell Core)
  2. `powershell.exe` (Windows PowerShell 5.1)
  3. Git Bash (`bash.exe` via Git for Windows)
  4. `%COMSPEC%` (`cmd.exe` as fallback)
- **Path Separator Handling:** [`packages/util/src/fs-util.ts`](file:///d:/app/proj/opencode-dev/packages/util/src/fs-util.ts) and [`FSUtil.windowsPath`](file:///d:/app/proj/opencode-dev/packages/core/src/shell/select.ts#L65) normalize POSIX slashes (`/`) and Windows backslashes (`\`), preventing path truncation errors in shell argument parsing.
- **Process Spawning Flags:** In [`packages/core/src/shell.ts#L315`](file:///d:/app/proj/opencode-dev/packages/core/src/shell.ts#L315), the `detached` process option is explicitly set to `process.platform !== "win32"` to prevent broken process-group handles on Windows.

### 2.2 Ripgrep Windows Packaging
- Ripgrep binary resolution is managed in [`packages/core/src/ripgrep/binary.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/ripgrep/binary.ts).
- Supports bundled `rg.exe` for Windows architectures (`x64`, `arm64`) as well as system PATH lookup.
- Git commit `ba76e99` ("fix(ripgrep): bundle verified offline search assets") ensures ripgrep works completely offline on Windows without requiring network downloads.

---

## 3. Hosted Dependency & Telemetry Audit

### 3.1 Verification Against Hosted OpenCode Services
- **Audit Requirement:** Verify that no tool requires hosted OpenCode endpoints or telemetry gateways.
- **Audit Findings:**
  1. **Core Tools:** Zero core tools (`read`, `write`, `edit`, `patch`, `shell`, `glob`, `grep`, `subagent`, `skill`, `question`, `todowrite`) communicate with OpenCode servers. All file operations, searches, and process executions are strictly local.
  2. **Web Search:** [`packages/core/src/plugin/websearch/`](file:///d:/app/proj/opencode-dev/packages/core/src/plugin/websearch/) communicates directly with the respective third-party search provider endpoints (`https://mcp.exa.ai`, `https://mcp.firecrawl.dev`, `https://api.tavily.com`, `https://search.parallel.ai`, `https://agent.tinyfish.ai`). It never routes through an intermediate OpenCode proxy.
  3. **Web Fetch:** [`packages/core/src/tool/plugin/webfetch.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/webfetch.ts) issues direct HTTP requests to the target URL. The only reference to `opencode.ai` is in the default `User-Agent` identification header string ([`webfetch.ts#L60`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/webfetch.ts#L60)).
  4. **Desktop Updates:** The only external OpenCode URLs in the entire codebase are in [`packages/desktop/electron-builder.config.ts#L267-L283`](file:///d:/app/proj/opencode-dev/packages/desktop/electron-builder.config.ts#L267-L283) for optional binary update manifests (`https://opencode.ai/update/...`).
  5. **Verdict:** OpenBots operates completely autonomously on local hardware or direct provider keys. No tool depends on hosted OpenCode cloud infrastructure.

---

## 4. Resource Profile & 4 GB RAM Compatibility

Running an Electron desktop app with an embedded local background server on a **4 GB RAM Windows machine** requires careful resource management.

### 4.1 Memory Footprint Breakdown

| Subsystem / Process | Typical Footprint (Idle) | Active Run Peak | Mitigation / Constraint Strategy |
|---|---|---|---|
| **Electron Desktop UI** (Chromium Main + Renderer) | ~150 MB – 250 MB | ~350 MB | Native tabs were removed in favor of project-first sidebar navigation ([`commit a131cae`](file:///d:/app/proj/opencode-dev)); minimizes multi-view GPU allocation. |
| **OpenBots Background Server** (Bun runtime) | ~70 MB – 110 MB | ~200 MB | Process-local SQLite database (`effect-drizzle-sqlite`). Low idle memory. |
| **Tool Execution: Ripgrep (`grep`, `glob`)** | 0 MB (transient) | ~20 MB – 50 MB | Native Rust binary; terminates immediately upon query completion. Output stream is bounded. |
| **Tool Execution: Persistent Shell / PTY** | ~15 MB per session | ~40 MB | Automatically collects outputs into bounded temporary files ([`packages/core/src/shell.ts#L289`](file:///d:/app/proj/opencode-dev/packages/core/src/shell.ts#L289)); does not buffer massive logs in RAM. |
| **Tool Output Normalizer** | < 10 MB | ~30 MB | Strips and downsizes heavy base64 images ([`packages/core/src/tool.ts#L74-L100`](file:///d:/app/proj/opencode-dev/packages/core/src/tool.ts#L74-L100)); protects LLM context window and heap from runaway bloat. |
| **Context History & Compaction** | ~10 MB | ~50 MB | Automated compaction engine ([`packages/core/src/session/compaction.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/session/compaction.ts)) prunes and summarizes long conversation history in SQLite. |
| **Total Estimated System Footprint** | **~250 MB – 400 MB** | **~650 MB – 850 MB** | Well within the ~1.5 GB free budget of a 4 GB RAM Windows system. |

### 4.2 Recommendations for 4 GB RAM Windows Systems
1. **Disable Unnecessary Background Compaction:** Keep compaction synchronous (`experimental.background_compaction: false`) to avoid concurrent LLM summarization fibers consuming RAM while tool calls run.
2. **Limit MCP Server Instances:** Each local MCP server spawned via `npx` or `node` consumes 50–150 MB. On a 4 GB machine, limit active stdio MCP servers to 1 or 2 at a time.
3. **Prefer Lightweight Shell:** Use PowerShell Core (`pwsh`) or Git Bash over heavy Windows PowerShell 5.1 startup sessions where possible.
4. **Use Streaming Truncation:** Rely on OpenBots' default tool output limits (2,000 lines for file reads, automatic pagination) rather than loading entire repositories into memory.
