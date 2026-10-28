# OpenBots MCP & Skills Integration Audit

**Audit Date:** October 2026  
**Repository Target:** `D:\app\proj\opencode-dev`  
**Baseline Snapshot:** OpenBots (derived from OpenCode 2.1.4 engine)

---

## 1. Model Context Protocol (MCP) Integration

OpenBots provides comprehensive MCP client support across standard transports, authentication schemes, resource extraction, and dynamic tool exposure.

### 1.1 MCP Transports & Architecture
- **Transport Types:**
  - **Local (`stdio`):** Defined in [`packages/core/src/mcp/stdio.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/mcp/stdio.ts) and schema [`packages/schema/src/mcp.ts#L26-L39`](file:///d:/app/proj/opencode-dev/packages/schema/src/mcp.ts#L26-L39). Spawns local CLI processes with custom environment variables, working directory (`cwd`), and piped stdio JSON-RPC.
  - **Remote (`SSE` / HTTP streaming / WebSocket):** Defined in [`packages/core/src/mcp/client.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/mcp/client.ts) and [`packages/core/src/mcp/socket-client.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/mcp/socket-client.ts). Supports HTTP SSE and WebSocket transports with configurable timeouts.
- **Protocol Versions:**
  - Supports `"legacy"`, `"auto"`, and `"2026-07-28"` specifications ([`packages/schema/src/mcp.ts#L19-L25`](file:///d:/app/proj/opencode-dev/packages/schema/src/mcp.ts#L19-L25)).
- **OAuth & Authentication:**
  - Full OAuth 2.0 / OpenID Connect authorization code flow with PKCE implemented in [`packages/core/src/mcp/oauth.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/mcp/oauth.ts) and [`packages/schema/src/mcp.ts#L41-L51`](file:///d:/app/proj/opencode-dev/packages/schema/src/mcp.ts#L41-L51). Includes callback port allocation, token persistence, and automatic refresh.

### 1.2 MCP Configuration
MCP servers are declared in `.opencode/config.json` under `"mcp.servers"` ([`packages/schema/src/config/mcp.ts#L19-L22`](file:///d:/app/proj/opencode-dev/packages/schema/src/config/mcp.ts#L19-L22)):
```json
{
  "mcp": {
    "servers": {
      "github": {
        "type": "local",
        "command": ["npx", "-y", "@modelcontextprotocol/server-github"],
        "environment": {
          "GITHUB_PERSONAL_ACCESS_TOKEN": "ghp_..."
        },
        "codemode": true
      },
      "remote-db": {
        "type": "remote",
        "url": "https://mcp.internal.net/sse",
        "headers": { "Authorization": "Bearer ..." }
      }
    }
  }
}
```

### 1.3 MCP Discovery & Code Mode Namespace Injection
- **Dynamic Tool Discovery:** Handled by [`packages/core/src/tool/mcp.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/mcp.ts#L48-L80). When MCP servers connect, their advertised tools are dynamically ingested into the tool editor under namespace `<server_name>`.
- **Code Mode Grouping:** MCP tools default to `codemode: true`. They are exposed inside JavaScript Code Mode (`tools.<server_name>.<tool_name>(input)`) rather than as individual direct schemas. This keeps prompt sizes small and eliminates schema explosion.
- **MCP Resource Inspection:** OpenBots exposes two dedicated built-in tools for MCP documents:
  - `opencode.list_mcp_resources`: Lists static URIs and parameterized templates exposed by active MCP servers ([`packages/core/src/tool/plugin/mcp-resource.ts#L19`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/mcp-resource.ts#L19)).
  - `opencode.read_mcp_resource`: Fetches resource content (text, blobs, images, PDFs) with automatic truncation protection ([`packages/core/src/tool/plugin/mcp-resource.ts#L51`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/mcp-resource.ts#L51)).
- **Permissions:** MCP tool calls check permissions via `action: "<server_name>_<tool_name>"`, and resource reads check `action: "opencode_read_mcp_resource"`.

---

## 2. Skills System

OpenBots features an automated, file-driven skills subsystem that injects task-specific instructions on demand.

### 2.1 Skill Discovery & Directory Layout
Defined in [`packages/core/src/config/plugin/skill.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/config/plugin/skill.ts#L85-L135) and [`packages/core/src/config/plugin/skill-scan.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/config/plugin/skill-scan.ts):
- **Directories Scanned:**
  - Workspace `.opencode/skill/` or `.opencode/skills/`
  - Global configuration `~/.opencode/skill/` or `~/.opencode/skills/`
  - Custom directories configured in `"skills"` array in config
- **File Structure:**
  - Skills can be a standalone markdown file (`<name>.md`) or a folder with `SKILL.md` (e.g., `.openbots/skills/unit-tests/SKILL.md`).
  - Scans recursively up to a maximum directory depth of 4.
  - Watches skill directories using file watchers; changes automatically invalidate the instruction cache and notify active sessions.

### 2.2 Skill Frontmatter & Activation
Parsed by [`packages/core/src/config/plugin/skill-file.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/config/plugin/skill-file.ts#L38-L60):
- **Frontmatter Attributes:**
  - `name`: Human-readable skill name
  - `description`: Summary of when the agent should use the skill
  - `autoinvoke`: Boolean (defaults to `true`). If false or `disable-model-invocation: true`, model cannot auto-invoke.
- **Guidance Injection:**
  - [`packages/core/src/skill/instructions.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/skill/instructions.ts#L25-L64) renders an XML catalog of `<available_skills>` directly into the agent's system prompt:
    ```xml
    <available_skills>
      <skill>
        <id>unit-tests</id>
        <name>unit-tests</name>
        <description>Guidelines and best practices for running bun test</description>
      </skill>
    </available_skills>
    ```
- **Invocation via Tool:**
  - The model loads the full instructions using the `skill` tool (`{ "name": "unit-tests" }`) ([`packages/core/src/tool/plugin/skill.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/tool/plugin/skill.ts#L40)).
  - The tool outputs the markdown body wrapped in `<skill_content>`, and subsequent turns retain the instructions.

### 2.3 Remote Skill Discovery & Index Pulling
- In [`packages/core/src/skill/discovery.ts`](file:///d:/app/proj/opencode-dev/packages/core/src/skill/discovery.ts#L58-L100), OpenBots can pull remote skills from a registry URL.
- Downloads `index.json` containing an array of skill metadata, verifies path security against directory traversal (`isSafeSegment` / `isSafeRelativePath`), downloads skill assets with concurrency control (4 skills, 8 files concurrent), and places them in local managed storage.

---

## 3. UI Exposure & User Configuration

### 3.1 Settings UI
- **Desktop Settings:** In [`packages/app/src/settings/`](file:///d:/app/proj/opencode-dev/packages/app/src/settings/), users can view and configure:
  - **MCP Servers:** [`packages/app/src/settings/servers/servers.tsx`](file:///d:/app/proj/opencode-dev/packages/app/src/settings/servers/servers.tsx) provides a visual management pane to view connected/failed MCP servers, check status badges, and inspect errors.
  - **Language Server Protocols (LSP):** [`packages/app/src/settings/workspaces/project-lsp.ts`](file:///d:/app/proj/opencode-dev/packages/app/src/settings/workspaces/project-lsp.ts) exposes toggles and configuration fields for project-level LSP servers.
  - **Providers & Models:** Detailed account authentication and API key management for LLM providers.

### 3.2 Granular User Control
- Users can enable, disable, or restrict any tool, skill, or MCP server through `.opencode/config.json` policies and permissions ([`packages/schema/src/permission.ts`](file:///d:/app/proj/opencode-dev/packages/schema/src/permission.ts)):
  ```json
  {
    "permissions": [
      { "action": "shell", "resource": "rm *", "effect": "deny" },
      { "action": "websearch", "resource": "*", "effect": "deny" },
      { "action": "read", "resource": "*.env", "effect": "ask" }
    ]
  }
  ```
- No tool can execute if an explicit `deny` permission matches.
- Actions set to `ask` trigger the interactive confirmation modal or notification in the UI before execution continues.
