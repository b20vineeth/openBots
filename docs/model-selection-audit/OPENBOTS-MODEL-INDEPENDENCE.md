# OpenBots Independence & Decoupling Strategy

**Repository:** `D:\app\proj\openbots-dev`  
**Application:** OpenBots Editor  
**Mode:** READ-ONLY Architectural Audit  
**Citations:** Cited directly to exact file and line numbers

---

## 1. Capability Classification Matrix

| Editor Capability | Current Architecture | Independence Classification | Decoupling Path |
|---|---|---|---|
| **Local Coding Agent Execution** | Local Node/Bun loopback runner | **Fully Local** | No changes required. |
| **Workspace & File Tools** | In-process filesystem & terminal tools | **Fully Local** | No changes required. |
| **Local Model Execution** | Ollama & LM Studio on `127.0.0.1` | **Fully Local** | No changes required. |
| **Direct AI Cloud Providers** | Anthropic, OpenAI, Gemini, OpenRouter | **Direct External** | No changes required (pure point-to-point HTTPS). |
| **Model Catalog (Offline Base)**| 5.9MB embedded snapshot (`snapshot.txt`)| **Fully Local** | Prevent automatic background polling to `models.openbots.ai`. |
| **Model Selection Persistence**| Local SQLite DB (`userData/storage.db`) | **Fully Local** | No changes required. |
| **openbots Free Models** | Hosted openbots gateway proxy | **openbots Dependency** | Document as optional cloud service; offer free local alternatives. |
| **openbots Console Policy** | Hosted organization config sync | **openbots Dependency** | Make Console an optional plugin; default to Standalone Local Mode. |
| **openbots Web Search** | Proxied search endpoint | **openbots Dependency** | Replace with direct Brave Search / DuckDuckGo Lite adapter. |

---

## 2. What Must Be Replaced for 100% openbots Independence

To operate completely free of openbots-hosted infrastructure while preserving the entire coding agent engine:

### 1. Local-First Model Catalog Service
- Disconnect default background requests to `https://models.openbots.ai/api.json`.
- Rely on the bundled `packages/core/src/models-dev/snapshot.txt` as the offline baseline.
- Add support for user custom models via `~/.config/openbots/models.json`.

### 2. Standalone Local Default State
- Remove mandatory or default prompts to sign into openbots Console.
- Ensure the editor defaults to Standalone Local Mode on clean installation.
- Users configure their chosen AI provider directly via Settings → Providers with their own API key.

### 3. Direct Web Search Integration
- Migrate the `websearch` tool (`packages/core/src/tool/plugin/websearch.ts`) from `openbots.ai/api/websearch` to direct user-configured search APIs (Brave Search or local DuckDuckGo scraping).

---

## 3. Preserved Architectural Invariants

Throughout this decoupling, the following core strengths are preserved intact:
1. **Zero Changes to the Agent Execution Engine:** Session state machine, turn loops, tool invocation, and file diffing remain completely intact.
2. **Direct Provider Support:** Full native streaming, tool calling, prompt caching, and reasoning tokens for Anthropic, OpenAI, Gemini, DeepSeek, and OpenRouter continue working directly.
3. **Loopback Security:** Electron's per-session password injection and strict CORS validation remain active and enforced.
