# Model API Dependency Analysis

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Mode:** READ-ONLY Architectural Audit  
**Citations:** Cited directly to exact file and line numbers

---

## 1. Catalog vs Inference Endpoint Matrix

| Endpoint | Category | Calling Location | Mandatory? | Authentication | Can Be Replaced with Local/Direct Service? |
|---|---|---|---|---|---|
| `https://models.opencode.ai/api.json` | **Catalog Metadata** | [`packages/core/src/models-dev.ts:366`](file:///D:/app/proj/opencode-dev/packages/core/src/models-dev.ts#L366) | **No** | None | **Yes** — Replace with bundled `snapshot.txt` and user `models.json`. |
| `https://opencode.ai/console/api/v2/config` | **Console Policy** | [`packages/core/src/plugin/provider/opencode.ts:537`](file:///D:/app/proj/opencode-dev/packages/core/src/plugin/provider/opencode.ts#L537) | **No** | Bearer Token | **Yes** — Make Console optional; default to Standalone Local Mode. |
| `https://opencode.ai/inference/systemone/v1` | **Hosted Inference** | [`packages/ai/src/providers/opencode.ts:6`](file:///D:/app/proj/opencode-dev/packages/ai/src/providers/opencode.ts#L6) | **No** | Bearer Token | **Yes** — Use direct provider keys or local models. |
| `https://api.anthropic.com/v1/messages` | **Direct Inference** | [`packages/ai/src/providers/anthropic-messages.ts:6`](file:///D:/app/proj/opencode-dev/packages/ai/src/providers/anthropic-messages.ts#L6) | When Anthropic selected | User API Key | **Retain direct connection** (Standard third-party API). |
| `https://api.openai.com/v1/chat/completions` | **Direct Inference** | [`packages/ai/src/providers/openai-chat.ts:6`](file:///D:/app/proj/opencode-dev/packages/ai/src/providers/openai-chat.ts#L6) | When OpenAI selected | User API Key | **Retain direct connection** (Standard third-party API). |
| `https://generativelanguage.googleapis.com` | **Direct Inference** | [`packages/ai/src/providers/gemini.ts:6`](file:///D:/app/proj/opencode-dev/packages/ai/src/providers/gemini.ts#L6) | When Gemini selected | User API Key | **Retain direct connection** (Standard third-party API). |
| `https://openrouter.ai/api/v1` | **Direct Inference** | [`packages/ai/src/providers/openrouter.ts:6`](file:///D:/app/proj/opencode-dev/packages/ai/src/providers/openrouter.ts#L6) | When OpenRouter selected | User API Key | **Retain direct connection** (Standard third-party API). |
| `http://127.0.0.1:11434` | **Local Inference** | [`packages/core/src/plugin/provider/ollama.ts:6`](file:///D:/app/proj/opencode-dev/packages/core/src/plugin/provider/ollama.ts#L6) | When Ollama selected | None (Loopback) | **Already 100% Local.** |
| `http://127.0.0.1:1234` | **Local Inference** | [`packages/core/src/plugin/provider/lmstudio.ts:6`](file:///D:/app/proj/opencode-dev/packages/core/src/plugin/provider/lmstudio.ts#L6) | When LM Studio selected | None (Loopback) | **Already 100% Local.** |
| `http://127.0.0.1:4096` / `0x0c0c` | **Local Desktop IPC** | [`packages/desktop/src/main/service/background-service.ts:55`](file:///D:/app/proj/opencode-dev/packages/desktop/src/main/service/background-service.ts#L55) | **Yes (Internal)** | Session Basic Auth | **Already 100% Local.** |

---

## 2. Distinguishing Catalog vs Inference Traffic

A critical finding of this audit is the separation between **metadata discovery** and **inference execution**:
1. **Model Catalog (Discovery Phase):**
   - Informs the UI which models exist, their names, context limits, and cost.
   - Handled exclusively by `ModelsDev.Service`.
   - **Does not execute prompts or transmit user code.**
2. **Model Inference (Execution Phase):**
   - Transmits user prompts, system instructions, and tool responses.
   - Handled exclusively by `LLMClient.Service` and `SessionRunner`.
   - For all standard providers, this traffic flows directly to the provider's official servers (`api.anthropic.com`, `api.openai.com`) without passing through OpenCode.
