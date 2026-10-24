# 03 — OpenCode Hosted Services Replacement Architecture

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Status:** Architecture Specification  

---

## 1. Deep Dive into OpenCode-Hosted Endpoints

### 1. Model Catalog: `models.opencode.ai/api.json`
- **Consumer:** [`packages/core/src/models-dev.ts`](file:///D:/app/proj/opencode-dev/packages/core/src/models-dev.ts#L300-L375)
- **Calling Code:**
  ```ts
  const defaultSource = "https://models.opencode.ai"
  const fetchApi = Effect.fn("ModelsDev.fetchApi")(function* () {
    return yield* HttpClientRequest.get(`${source}/api.json`).pipe(...)
  })
  ```
- **Analysis:**
  - OpenCode already includes a bundled 5.9 MB snapshot at `packages/core/src/models-dev/snapshot.txt`.
  - When offline or unreachable, `models-dev.ts` catches network errors and gracefully falls back to `bundledSnapshot`.
  - However, on startup it unconditionally attempts a background fetch with a 5-minute cache TTL.
- **Replacement:**
  - Introduce an OpenBots local catalog service.
  - Disable unsolicited network polling by default; only refresh when user explicitly clicks "Check for new models" or updates OpenBots.
  - Support user-defined models in a local `models.json` file.

---

### 2. OpenCode Console: `opencode.ai/console` & `api/v2/config`
- **Consumer:** [`packages/core/src/plugin/provider/opencode.ts`](file:///D:/app/proj/opencode-dev/packages/core/src/plugin/provider/opencode.ts#L33-L175)
- **Calling Code:**
  ```ts
  const defaultServer = "https://opencode.ai/console"
  // Device flow:
  `${server}/auth/device/code`
  `${server}/auth/device/token`
  // Config & Policy sync:
  `${serverUrl(value)}/api/v2/config`
  ```
- **Analysis:**
  - This endpoint connects the user's desktop to OpenCode's hosted teams/enterprise console for shared billing, organization policy, and managed model access.
  - It is **not required** for individual users who have direct API keys for Anthropic, OpenAI, OpenRouter, or local models.
- **Replacement:**
  - Rename the provider plugin from "OpenCode Console" to an optional "Team Cloud Sync" plugin.
  - Set the application default state to **Standalone Local Mode** with no console requirement.
  - Store all policies, custom instructions, and permissions locally in SQLite.

---

### 3. OpenCode Hosted Inference: `opencode.ai/inference/systemone/v1`
- **Consumer:** [`packages/ai/src/providers/opencode.ts`](file:///D:/app/proj/opencode-dev/packages/ai/src/providers/opencode.ts#L6)
- **Calling Code:**
  ```ts
  const baseURL = "https://opencode.ai/inference/systemone/v1"
  ```
- **Analysis:**
  - This is a hosted proxy service providing access to models for users paying OpenCode directly.
  - Independent users provide their own keys directly to OpenAI, Anthropic, Gemini, DeepSeek, or OpenRouter.
- **Replacement:**
  - Maintain the provider adapter as an optional third-party service if users have existing credits, but remove it as a default or suggested provider.
  - OpenBots default providers: Direct API Keys (Anthropic / OpenAI / Gemini / OpenRouter) and Local (Ollama / LM Studio).

---

### 4. Web Search Proxy: `opencode.ai/api/websearch`
- **Consumer:** [`packages/core/src/plugin/provider/opencode.ts`](file:///D:/app/proj/opencode-dev/packages/core/src/plugin/provider/opencode.ts#L418)
- **Calling Code:**
  ```ts
  const request = yield* HttpClientRequest.post(`${server}/api/websearch`).pipe(
    HttpClientRequest.schemaBodyJson(WebSearch.Input)({ query: input.query, numResults: 8 })
  )
  ```
- **Analysis:**
  - The `websearch` tool routes queries through the OpenCode Console backend when signed in.
  - If signed out, websearch is disabled unless a provider provides native search (e.g., Perplexity or Gemini search grounding).
- **Replacement:**
  - Implement direct web search providers in `@opencode/core`:
    - **Brave Search API** (`https://api.search.brave.com/res/v1/web/search`) using user API key.
    - **Tavily Search API** (`https://api.tavily.com/search`).
    - **DuckDuckGo HTML / Lite parser** for free, zero-credential local searches.
    - Allow disabling web search completely with one setting.

---

### 5. Update Endpoints: `opencode.ai/update/api/*`
- **Consumers:**
  - Electron Builder: [`packages/desktop/electron-builder.config.ts`](file:///D:/app/proj/opencode-dev/packages/desktop/electron-builder.config.ts#L262-L278)
  - CLI Updater: [`packages/cli/src/services/updater.ts`](file:///D:/app/proj/opencode-dev/packages/cli/src/services/updater.ts#L37)
- **Analysis:**
  - Electron uses `electron-updater` generic provider targeting OpenCode update endpoints.
  - CLI queries `https://opencode.ai/update/api/${channel}/${artifact}` and `https://opencode.ai/v2/install`.
- **Replacement:**
  - Design an OpenBots update release manifest infrastructure using GitHub Releases (`api.github.com/repos/openbots/openbots-editor/releases`) or an OpenBots-owned HTTPS static bucket.
  - Support manual offline installers (`.msi` / `.exe`) with signature validation.
