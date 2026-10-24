# Model Discovery Architecture & Data Flow

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Mode:** READ-ONLY Architectural Audit  
**Citations:** Cited directly to exact file and line numbers

---

## 1. Origin of the Displayed Model List

The model list presented to the user originates from a multi-layer pipeline:

```mermaid
flowchart TD
    Bundled[Embedded Snapshot 5.9MB<br/>packages/core/src/models-dev/snapshot.txt] --> CatalogService[ModelsDev Service<br/>packages/core/src/models-dev.ts]
    KVCache[(Local KV Cache / SQLite)] --> CatalogService
    RemoteAPI[models.opencode.ai/api.json<br/>Optional Online Sync] -.-> CatalogService

    CatalogService --> ProviderPlugin[ModelsDevPlugin<br/>packages/core/src/plugin/models-dev.ts]
    
    subgraph Core Aggregation [packages/core/src/model.ts]
        ProviderPlugin --> ModelService[Model.Service]
        CustomProviders[Configured / Local Providers<br/>Ollama, LM Studio, vLLM] --> ModelService
        ConsoleSync[OpenCode Console Config<br/>packages/core/src/plugin/provider/opencode.ts] -.-> ModelService
    end

    ModelService --> ServerEndpoint[HTTP API: GET /api/model<br/>packages/server/src/handlers/model.ts]
    ServerEndpoint --> ClientStore[Client Sync & Normalizer<br/>packages/app/src/providers/catalog/providers.ts]
    ClientStore --> UISelector[Model Select Dialog<br/>packages/app/src/providers/models/select-dialog.tsx]
```

### Key Source References
1. **Catalog Core Floor:** [`packages/core/src/models-dev.ts#L303-L318`](file:///D:/app/proj/opencode-dev/packages/core/src/models-dev.ts#L303-L318) defines `bundledSnapshot` loaded from `packages/core/src/models-dev/snapshot.txt` (a 5.9 MB embedded catalog snapshot).
2. **Catalog Normalization:** [`packages/core/src/plugin/models-dev.ts#L22-L85`](file:///D:/app/proj/opencode-dev/packages/core/src/plugin/models-dev.ts#L22-L85) filters out non-text/deprecated models and maps pricing and reasoning variants into settings.
3. **Location Service Aggregation:** [`packages/core/src/model.ts#L89-L240`](file:///D:/app/proj/opencode-dev/packages/core/src/model.ts#L89-L240) aggregates models across all active providers (Anthropic, OpenAI, Ollama, OpenCode).
4. **Server API Delivery:** [`packages/server/src/handlers/model.ts#L10-L17`](file:///D:/app/proj/opencode-dev/packages/server/src/handlers/model.ts#L10-L17) exposes `model.list` returning `models.available()`.
5. **UI Rendering:** [`packages/app/src/providers/models/models.tsx#L25-L50`](file:///D:/app/proj/opencode-dev/packages/app/src/providers/models/models.tsx#L25-L50) computes `available()`, grouping models by provider and computing recency within 6 months.

---

## 2. Dynamic Discovery vs Hardcoded vs Cached

- **Is `models.opencode.ai` Required?** **NO.**
  - `packages/core/src/models-dev.ts#L390-L420` establishes a tiered lookup:
    1. Local options file (`options?.file`).
    2. Local KV cache (`loadFromCache()`).
    3. Bundled snapshot (`bundledSnapshot`).
  - If the network request fails, `Effect.catchCauseIf` logs a warning and the system proceeds using the bundled snapshot.
- **Dynamic Discovery for Local Models:**
  - Local models running on **Ollama** (`127.0.0.1:11434`) or **LM Studio** (`127.0.0.1:1234`) are registered via their respective provider plugins (`packages/core/src/plugin/provider/ollama.ts` and `lmstudio.ts`).
- **Dynamic Discovery for Cloud Providers:**
  - Providers like Azure or Copilot query instance-specific metadata when connected.
  - Standard cloud providers (OpenAI, Anthropic, OpenRouter) rely on the catalog schema entries for context length, limits, and pricing.

---

## 3. Metadata Acquisition (Context, Reasoning, Modalities, Pricing)

Metadata is mapped into the `Model.Info` record defined in [`packages/schema/src/model.ts`](file:///D:/app/proj/opencode-dev/packages/schema/src/model.ts):
- **Context Length & Output Limits:** `model.limit.context`, `model.limit.input`, `model.limit.output` from catalog definitions.
- **Reasoning Capabilities:** Detected in `packages/core/src/plugin/models-dev.ts#L150-L165` via `capabilities.reasoning` (e.g. `thinking`, `effort`, `budget_tokens`).
- **Input/Output Modalities:** Stored in `model.capabilities.input` (`["text", "image"]`) and `model.capabilities.output`.
- **Pricing:** Expressed in dollars per million tokens (`Money.USDPerMillionTokens`) in `model.cost` (including `input`, `output`, `cache_read`, `cache_write`).

---

## 4. Failure Mode Analysis

When the network is severed or `models.opencode.ai` is unreachable:
1. `ModelsDev.populate` fails to fetch the remote JSON.
2. The runtime instantly falls back to `bundledSnapshot` (`snapshot.txt`).
3. The UI continues to display all models (Claude 3.7 Sonnet, GPT-4.5, o3-mini, Gemini 2.0 Flash, DeepSeek V3/R1).
4. No error modal or crash is shown to the user.
