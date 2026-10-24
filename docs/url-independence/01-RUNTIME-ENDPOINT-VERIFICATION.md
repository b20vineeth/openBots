# 01 — Runtime Endpoint Verification Report

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Date:** October 24, 2026  
**Status:** Audit & Analysis (Read-Only)

---

## 1. Inventory Validation & Correction

The previous exploratory audit (`EXTERNAL-URL-AUDIT.md` / `EXTERNAL-URL-INVENTORY.json`) scanned all source text files, test suites, documentation files, and historical data, producing:
- 2,050 unique URLs and 23,074 text references.
- 1,459 external runtime endpoints (raw classification).
- 125 local endpoints.
- 51 authentication endpoints.

### Verified Runtime Corrections

Detailed AST and call-graph inspection of the production runtime reveals that the majority of raw URL strings reside in:
1. **Documentation and Markdown Guides:** 640 references to `github.com` and hundreds of informational links in `services/www/src/docs/`.
2. **Unit Test Fixtures and Mocks:** 306 references to `example.com`, `example.test`, `api.openai.test`, and `http://192.168.1.10:3002` in `packages/server/test/cors.test.ts`.
3. **JSON Schemas and XML Namespaces:** 146 references to `www.w3.org` (SVG namespaces) and 87 references to `json.schemastore.org`.
4. **Tree-Sitter WASM Grammars:** 38 remote GitHub release downloads in `packages/tui/src/parsers-config.ts`.

### Corrected Real-World Runtime Categorization

| Category | Raw Count | Verified Actual Outbound Runtime Consumers | Verification Details |
|---|---|---|---|
| **Core Application Startup** | N/A | **0** external endpoints required | Electron and CLI background service boot entirely local-first on loopback (`127.0.0.1:0x0c0c` / `127.0.0.1:4096`). |
| **Model Catalog (`models.dev`)** | 10 | **1** service (`models.opencode.ai/api.json`) | Queried every 5 min if connected, but gracefully falls back to bundled `snapshot.txt` (5.9 MB) offline. |
| **OpenCode Console / Sync** | 15 | **4** endpoints (`/api/v2/config`, `/api/user`, `/api/orgs`, `/auth/device/*`) | Only consumed if user explicitly signs into OpenCode Console via `opencode login`. |
| **OpenCode Web Search** | 1 | **1** endpoint (`opencode.ai/api/websearch`) | Only called if web search tool is invoked without a custom search provider. |
| **Update Verification** | 19 | **2** endpoints (`opencode.ai/update/api/*`, `formulae.brew.sh`) | Triggered during CLI/desktop version check or `opencode upgrade`. |
| **Remote AI Inference APIs** | 210 | **User-Selected** (e.g. OpenAI, Anthropic, Gemini, OpenRouter) | Direct outbound HTTP requests triggered strictly when the user prompts an agent using that provider. |
| **Local Inference Endpoints** | 30 | **User-Selected** (LM Studio `127.0.0.1:1234`, Ollama `127.0.0.1:11434`, vLLM `127.0.0.1:8000`) | Direct loopback HTTP requests with zero cloud dependency. |
| **MCP Integrations** | 1 | **1** metadata URL (`opencode.ai/oauth/opencode/client.json`) + dynamic endpoints | Remote MCP OAuth flow metadata URL. Local STDIO MCP servers require 0 external URLs. |
| **Tree-Sitter WASM Grammars** | 38 | **38** static URLs (`github.com/tree-sitter/...`) | Downloaded dynamically by TUI syntax highlighter on first encounter. |

---

## 2. Mandatory vs. Optional Runtime Matrix

```mermaid
flowchart TD
    App[OpenBots Desktop Application] --> LocalSidecar[Local CLI Sidecar (127.0.0.1:0x0c0c)]
    LocalSidecar --> Engine[Agent Execution Engine]
    
    subgraph Local First Core [Completely Local & Independent]
        LocalSidecar
        Engine
        LocalDB[(Local SQLite & State)]
        BundledCatalog[(Bundled Model Snapshot 5.9MB)]
        LocalModels[Ollama / LM Studio / vLLM]
        StdioMCP[Local STDIO MCP Servers]
    end
    
    subgraph Direct User Integrations [External - Independent of OpenCode]
        Engine -->|Direct API Key| DirectAI[OpenAI / Anthropic / Gemini / OpenRouter]
        Engine -->|User Configured| CustomMCP[Remote MCP Servers]
        Engine -->|Direct OAuth| ProviderOAuth[GitHub Copilot / GitLab]
    end

    subgraph OpenCode Hosted Services [Targeted for Migration / Replacement]
        Engine -.->|Config Sync| OCConsole[opencode.ai/console]
        Engine -.->|Websearch Proxy| OCSearch[opencode.ai/api/websearch]
        Engine -.->|Online Catalog Sync| OCCatalog[models.opencode.ai]
        App -.->|Auto-Updater| OCUpdate[opencode.ai/update/api]
    end
```

### Verification Findings Summary

1. **Local Independence is High:** The coding agent core, AST parsers, session runner, file tools, Bash tools, and loopback IPC have **zero mandatory runtime dependency** on OpenCode servers.
2. **No Secret Cloud Proxying:** Direct AI provider adapters (`@opencode/ai`) send HTTPS requests directly from the client/sidecar to the respective provider (e.g., `api.anthropic.com`, `api.openai.com`) using user keys; tokens and prompts are not proxied through OpenCode unless the user explicitly selects the `opencode` provider (`opencode.ai/inference/systemone/v1`).
3. **Primary Migration Targets Identified:**
   - Catalog dynamic sync: `models.opencode.ai` → Local-first OpenBots catalog.
   - Search proxy: `opencode.ai/api/websearch` → Configurable direct search (e.g., Brave, Tavily, DuckDuckGo).
   - Update servers: `opencode.ai/update/api/` → OpenBots release feed.
   - Console account management: `opencode.ai/console` → Standalone local mode.
