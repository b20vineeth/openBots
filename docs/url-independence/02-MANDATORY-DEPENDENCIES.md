# 02 — Mandatory vs. Optional External Dependencies

**Repository:** `D:\app\proj\openbots-dev`  
**Application:** OpenBots Editor  
**Status:** Audit & Architecture  

---

## 1. Classification Groups

### Group A: Mandatory Core Dependencies
**Total: 0 Remote Endpoints.**
- The application boots locally via Electron and spawns a local sidecar process (`packages/desktop/src/main/service/background-service.ts`) over `127.0.0.1:0x0c0c` or `127.0.0.1:4096`.
- Workspace discovery, session coordination, local SQLite persistence, file viewing, and terminal multiplexing require zero external network connectivity.

### Group B: Feature-Dependent External Endpoints (Direct User Choice)
These endpoints are only contacted when a specific feature or provider is selected by the user.

| Provider / Feature | Endpoint | Calling File | Behavior if Unavailable | Replacement Needed? |
|---|---|---|---|---|
| **Anthropic Claude** | `https://api.anthropic.com/v1` | `packages/ai/src/providers/anthropic-messages.ts` | Request fails with network error | No (Direct user provider) |
| **OpenAI / Codex** | `https://api.openai.com/v1` | `packages/ai/src/providers/openai-chat.ts` | Request fails with network error | No (Direct user provider) |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta` | `packages/ai/src/providers/gemini.ts` | Request fails with network error | No (Direct user provider) |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `packages/ai/src/providers/openrouter.ts` | Request fails with network error | No (Direct user provider) |
| **AWS Bedrock** | `https://bedrock-runtime.<region>.amazonaws.com` | `packages/ai/src/providers/amazon-bedrock.ts` | Request fails with network error | No (Direct user provider) |
| **Azure OpenAI** | `https://<resource>.openai.azure.com/openai` | `packages/ai/src/providers/azure.ts` | Request fails with network error | No (Direct user provider) |
| **Ollama (Local)** | `http://127.0.0.1:11434` | `packages/core/src/plugin/provider/ollama.ts` | Displays offline warning | No (Local service) |
| **LM Studio (Local)**| `http://127.0.0.1:1234` | `packages/core/src/plugin/provider/lmstudio.ts` | Displays offline warning | No (Local service) |
| **vLLM (Local)** | `http://127.0.0.1:8000` | `packages/core/src/plugin/provider/vllm.ts` | Displays offline warning | No (Local service) |
| **GitHub Copilot Auth**| `https://github.com/login/device/code` | `packages/core/src/plugin/provider/github-copilot.ts` | OAuth authentication fails | No (Official GitHub endpoint) |

### Group C: Optional External Services

| Service | Endpoint | Calling File | Purpose | Default Behavior |
|---|---|---|---|---|
| **Sentry Telemetry** | Configured via `VITE_SENTRY_DSN` | `packages/desktop/src/renderer/startup/sentry.ts` | Crash reporting | **Disabled if DSN is unset** |
| **Tree-sitter WASM**| `https://github.com/tree-sitter/...` | `packages/tui/src/parsers-config.ts` | TUI syntax highlighting | Downloads on demand if language encountered |

### Group D: openbots-Owned Hosted Services (Migration Required)

| Service | Endpoint | Source Location | Calling Function | Purpose | Migration Strategy |
|---|---|---|---|---|---|
| **Model Catalog** | `https://models.openbots.ai/api.json` | `packages/core/src/models-dev.ts:300` | `ModelsDev.fetchApi` | Fetches live model catalog & pricing | Switch to OpenBots local-first catalog with cached fallback |
| **Console Config**| `https://openbots.ai/console/api/v2/config` | `packages/core/src/plugin/provider/openbots.ts:537` | `fetchConfig` | Cloud policy & organization sync | Make Console integration strictly optional; default to standalone local |
| **Web Search** | `https://openbots.ai/api/websearch` | `packages/core/src/plugin/provider/openbots.ts:418` | `execute` | Proxied Google/Brave search | Implement configurable direct providers (Brave, DuckDuckGo, Tavily) |
| **Desktop Updates**| `https://openbots.ai/update/api/...` | `packages/desktop/electron-builder.config.ts:262` | `publish` | Auto-update manifests | Replace with OpenBots GitHub releases or dedicated feed |
| **CLI Upgrades** | `https://openbots.ai/update/api/...` | `packages/cli/src/services/updater.ts:37` | `version` | CLI version checks | Point to OpenBots release channels |
| **Installer** | `https://openbots.ai/v2/install` | `packages/cli/src/services/updater.ts:88` | `upgrade` | CLI installation script | Host OpenBots standalone installer |
| **MCP Client Meta**| `https://openbots.ai/oauth/openbots/client.json` | `packages/core/src/mcp/oauth.ts:29` | `CLIENT_METADATA_URL` | OAuth client metadata for MCP | Decouple or point to local/OpenBots metadata |

### Group E: Documentation & Test Fixtures (No Migration Needed)
- 640 `github.com/anomalyco/openbots` links in docs/markdown.
- Mock URLs in unit tests (`example.com`, `http://192.168.1.10:3002`).
- SVG XML namespaces (`http://www.w3.org/2000/svg`).
