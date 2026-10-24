# 05 — Direct AI Provider Integration Architecture

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Status:** Architecture Specification  

---

## 1. Direct Connection Guarantees

In OpenBots Editor, AI model communications are **strictly point-to-point**:
- Outbound requests flow directly from the user's workstation to the AI provider endpoint chosen by the user.
- **No telemetry, intermediate proxies, or traffic recording servers are inserted** into the communication path.
- API keys entered into OpenBots remain in the local secure credential store and are transmitted exclusively in the `Authorization` header to the chosen provider.

```mermaid
sequenceDiagram
    autonumber
    actor User as User / Developer
    participant UI as OpenBots UI (Renderer)
    participant Sidecar as Local CLI Sidecar (Loopback)
    participant Provider as AI Provider (Anthropic / OpenAI / Ollama)

    User->>UI: Types Prompt & Clicks Submit
    UI->>Sidecar: POST /api/session/:id/prompt (Basic Auth on Loopback)
    Note over Sidecar: Retrieves encrypted API Key from local storage
    Sidecar->>Provider: Direct HTTPS POST /v1/messages or /v1/chat/completions (Bearer Key)
    Provider-->>Sidecar: SSE Event Stream (Tokens + Tool Calls)
    Sidecar-->>UI: Forward Stream via Loopback WebSocket / SSE
    UI->>User: Renders streaming response
```

---

## 2. Direct Provider Matrix

| Provider | Base URL (Configurable) | Adapter Source File | Streaming & Tool Calling | Credential Storage |
|---|---|---|---|---|
| **Anthropic** | `https://api.anthropic.com/v1` | `packages/ai/src/providers/anthropic-messages.ts` | Native tool use, prompt caching, reasoning effort | Local Key (`ANTHROPIC_API_KEY`) |
| **OpenAI** | `https://api.openai.com/v1` | `packages/ai/src/providers/openai-chat.ts` | Function calling, reasoning models (o1, o3-mini) | Local Key (`OPENAI_API_KEY`) |
| **Google Gemini** | `https://generativelanguage.googleapis.com/v1beta` | `packages/ai/src/providers/gemini.ts` | Multi-turn chat, grounding, image input | Local Key (`GEMINI_API_KEY`) |
| **OpenRouter** | `https://openrouter.ai/api/v1` | `packages/ai/src/providers/openrouter.ts` | OpenAI-compatible tool calling across 200+ models | Local Key (`OPENROUTER_API_KEY`) |
| **AWS Bedrock** | `https://bedrock-runtime.<region>.amazonaws.com` | `packages/ai/src/providers/amazon-bedrock.ts` | AWS IAM credentials / SigV4 signing | AWS Profile / Env (`AWS_ACCESS_KEY_ID`) |
| **Azure OpenAI** | `https://<resource>.openai.azure.com/openai` | `packages/ai/src/providers/azure.ts` | Azure AD or API Key | Local Key / Env (`AZURE_API_KEY`) |
| **Ollama** | `http://127.0.0.1:11434` | `packages/core/src/plugin/provider/ollama.ts` | Local streaming, tool calling (Qwen, Llama 3) | None (Local loopback) |
| **LM Studio** | `http://127.0.0.1:1234` | `packages/core/src/plugin/provider/lmstudio.ts` | OpenAI-compatible endpoint | None (Local loopback) |
| **Custom Local** | `http://127.0.0.1:8000/v1` | `packages/core/src/plugin/provider/local.ts` | vLLM, Aphrodite, llama.cpp | Optional local key |

---

## 3. Renderer & Secret Boundary Security

To prevent malicious project code or third-party web content from stealing user API keys:
1. **Never pass API keys to the React Renderer:**
   - The React renderer (`packages/app` / `packages/desktop/src/renderer`) only receives the provider name (e.g., `anthropic`) and active model name (e.g., `claude-3-7-sonnet`).
   - All HTTP requests to external AI APIs are dispatched by the Node.js/Bun CLI sidecar process.
2. **Context Isolation:**
   - Electron's `contextIsolation: true` and `nodeIntegration: false` remain strictly enforced.
3. **No Central Intermediary:**
   - Unlike tools that route through a developer's cloud proxy, OpenBots communicates directly with provider servers over TLS 1.3.
