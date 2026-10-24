# 04 — Local Model Catalog Architecture

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Status:** Architecture Specification  

---

## 1. Objectives

1. **Local-First Availability:** The model catalog must be 100% functional without an internet connection.
2. **Zero Mandatory Remote Fetching:** Eliminate automatic background polling of `models.opencode.ai`.
3. **Dynamic Provider Discovery:** Automatically detect models running locally in **Ollama** and **LM Studio**.
4. **User Customization:** Allow users to define custom models, context window sizes, temperature, and pricing in a local configuration file.

---

## 2. Catalog Architecture & Data Flow

```mermaid
flowchart TD
    AppStartup[OpenBots App Launch] --> LocalStore[Local Model Store]
    
    subgraph Data Sources [Data Sources]
        Bundled[Bundled Base Snapshot (packages/core/src/models-dev/snapshot.txt)]
        UserConfig[User Custom Models (~/.config/openbots/models.json)]
        OllamaProbe[Local Ollama /api/tags (127.0.0.1:11434)]
        LMStudioProbe[Local LM Studio /v1/models (127.0.0.1:1234)]
        RemoteCache[(Local SQLite / KV Cache)]
    end

    Bundled --> LocalStore
    RemoteCache --> LocalStore
    UserConfig --> LocalStore
    OllamaProbe -.->|If Ollama Running| LocalStore
    LMStudioProbe -.->|If LM Studio Running| LocalStore

    LocalStore --> ModelPicker[UI Model Selector & Composer]
```

---

## 3. Schema & Versioning

The catalog stores models using the existing typed schema in `packages/schema/src/models-dev.ts` to prevent any regressions in UI rendering or token cost calculation:

```ts
export interface OpenBotsModelDefinition {
  readonly id: string
  readonly name: string
  readonly provider: string
  readonly description?: string
  readonly context_limit: number
  readonly max_output_tokens?: number
  readonly capabilities: {
    readonly tool_calling: boolean
    readonly image_input: boolean
    readonly object_generation: boolean
    readonly reasoning: boolean
  }
  readonly cost?: {
    readonly input: number // USD per million tokens
    readonly output: number
    readonly cache_read?: number
  }
  readonly is_local: boolean
}
```

---

## 4. Local User Overrides (`~/.config/openbots/models.json`)

Users can add custom fine-tuned models, local endpoints, or private proxy models:

```json
{
  "version": 1,
  "custom_providers": [
    {
      "id": "my-local-vllm",
      "name": "Local vLLM Server",
      "baseURL": "http://127.0.0.1:8000/v1",
      "type": "openai-compatible",
      "models": [
        {
          "id": "qwen2.5-coder-32b",
          "name": "Qwen 2.5 Coder 32B Instruct",
          "context_limit": 65536,
          "capabilities": {
            "tool_calling": true,
            "image_input": false,
            "reasoning": true
          }
        }
      ]
    }
  ]
}
```

---

## 5. Offline & Network Failure Handling

1. **Air-Gapped / Offline Systems:**
   - Catalog boots instantly from the embedded snapshot in memory.
   - Zero network delay on startup.
2. **Explicit Refresh Button:**
   - The UI provides a "Check for Catalog Updates" button in Settings.
   - Updates are fetched from a user-configured URL or an OpenBots-maintained GitHub release artifact.
   - If the fetch fails (timeout or DNS failure), the application displays a non-blocking toast warning and preserves the existing catalog.
