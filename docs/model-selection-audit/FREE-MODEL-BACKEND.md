# Free Models Architecture & Backend Analysis

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Mode:** READ-ONLY Architectural Audit  
**Citations:** Cited directly to exact file and line numbers

---

## 1. Which Backend Powers the "Free Models"?

In OpenCode/OpenBots, models shown under "Free models provided by OpenCode" are powered by the **OpenCode Console hosted inference backend**:

- **Provider Identifier:** `opencode` (or legacy `opencode-go`).
- **Endpoint:** `https://opencode.ai/inference/systemone/v1` (defined in [`packages/ai/src/providers/opencode.ts#L6`](file:///D:/app/proj/opencode-dev/packages/ai/src/providers/opencode.ts#L6)).
- **Configuration Source:** Loaded dynamically from the Console config endpoint `https://opencode.ai/console/api/v2/config` via [`packages/core/src/plugin/provider/opencode.ts#L537`](file:///D:/app/proj/opencode-dev/packages/core/src/plugin/provider/opencode.ts#L537).

---

## 2. Direct vs Proxied Traffic

- **Traffic Flow:** Requests for free models do **NOT** connect directly to the upstream model creators (e.g. Google, DeepSeek, Zhipu/GLM).
- Instead, inference requests are sent as HTTPS POST calls to OpenCode's hosted gateway:
  ```
  Client/Sidecar ──> https://opencode.ai/inference/systemone/v1/chat/completions
  ```
- OpenCode's server terminates the TLS connection, authenticates the user/device, enforces rate limits, and forwards the request to the underlying cloud provider using OpenCode's own master API keys.

---

## 3. How the Application Determines a Model is "Free"

The frontend logic is implemented in [`packages/app/src/providers/models/models.tsx#L19-L20`](file:///D:/app/proj/opencode-dev/packages/app/src/providers/models/models.tsx#L19-L20):

```ts
export const isFreeModel = (model: { provider: { id: string }; cost?: { input: number } }) =>
  model.provider.id === "opencode" && (!model.cost || model.cost.input === 0)
```

In the core engine, free models are prioritized or filtered:
- [`packages/core/src/model.ts#L225-L230`](file:///D:/app/proj/opencode-dev/packages/core/src/model.ts#L225-L230):
  ```ts
  if (disableFree)
    for (const providerID of [Provider.ID.opencode, Provider.ID.make("opencode-go")])
      byProvider.get(providerID)?.forEach((model, id, models) => {
        if (!model.cost.some((cost) => cost.input > 0)) models.delete(id)
      })
  ```
- Free models can be disabled via the environment variable `OPENCODE_DISABLE_FREE_MODELS=true`.
- [`packages/core/src/model.ts#L292-L302`](file:///D:/app/proj/opencode-dev/packages/core/src/model.ts#L292-L302) defines the default preferred order of free models:
  ```ts
  const PREFERRED_FREE = [
    "glm-5.3-flash-free",
    "muse-spark-1.3-contributor-free",
  ]
  ```

---

## 4. Quotas, Rate Limits & Token Requirements

- **Authentication Requirement:**
  - Consuming free models requires an OpenCode authentication token (`Bearer <token>`) obtained via OAuth device flow (`/auth/device/code`) or an anonymous ephemeral device grant.
- **Quota & Rate Limit Enforcement:**
  - Rate limiting is enforced server-side by OpenCode's gateway (HTTP 429).
  - When quotas are exceeded, the server returns an error which is caught by [`packages/core/src/plugin/provider/opencode.ts#L487-L500`](file:///D:/app/proj/opencode-dev/packages/core/src/plugin/provider/opencode.ts#L487-L500) and translated into an in-session notification advising the user to reconnect or switch models.

---

## 5. What Happens if OpenCode Infrastructure is Removed?

- **Direct Consequence:** If OpenCode-hosted services (`opencode.ai`) are removed or unreachable, **these specific "Free models" will stop working**.
- **Impact on Independent Providers:** Direct providers (**OpenAI, Anthropic, Gemini, OpenRouter, Ollama, LM Studio**) are **completely unaffected**, because their requests do not pass through OpenCode infrastructure.
- **Independence Recommendation:** OpenBots must clearly identify these models as "OpenCode Cloud Hosted" and provide direct local alternatives (such as Ollama or free Gemini Flash keys) that do not depend on OpenCode infrastructure.
