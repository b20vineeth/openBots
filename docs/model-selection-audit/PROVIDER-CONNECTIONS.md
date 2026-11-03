# Provider Connections & Inference Routing Architecture

**Repository:** `D:\app\proj\openbots-dev`  
**Application:** OpenBots Editor  
**Mode:** READ-ONLY Architectural Audit  
**Citations:** Cited directly to exact file and line numbers

---

## 1. Provider Connection Matrix

| Provider | Authentication Method | Adapter Location | Endpoint Selection | Credential Storage | Inference Routing |
|---|---|---|---|---|---|
| **Anthropic** | API Key (`x-api-key`) | [`packages/ai/src/providers/anthropic-messages.ts#L6`](file:///D:/app/proj/openbots-dev/packages/ai/src/providers/anthropic-messages.ts#L6) | `https://api.anthropic.com/v1` (Default) | Local DB (`ANTHROPIC_API_KEY`) | **Direct Point-to-Point** |
| **OpenAI** | API Key (`Bearer sk-...`) | [`packages/ai/src/providers/openai-chat.ts#L6`](file:///D:/app/proj/openbots-dev/packages/ai/src/providers/openai-chat.ts#L6) | `https://api.openai.com/v1` (Default) | Local DB (`OPENAI_API_KEY`) | **Direct Point-to-Point** |
| **Google Gemini** | API Key (`x-goog-api-key`) | [`packages/ai/src/providers/gemini.ts#L6`](file:///D:/app/proj/openbots-dev/packages/ai/src/providers/gemini.ts#L6) | `https://generativelanguage.googleapis.com/v1beta` | Local DB (`GEMINI_API_KEY`) | **Direct Point-to-Point** |
| **OpenRouter** | API Key (`Bearer sk-or-...`) | [`packages/ai/src/providers/openrouter.ts#L6`](file:///D:/app/proj/openbots-dev/packages/ai/src/providers/openrouter.ts#L6) | `https://openrouter.ai/api/v1` (Default) | Local DB (`OPENROUTER_API_KEY`) | **Direct Point-to-Point** |
| **GitHub Copilot**| OAuth Device Flow | [`packages/core/src/plugin/provider/github-copilot.ts#L80`](file:///D:/app/proj/openbots-dev/packages/core/src/plugin/provider/github-copilot.ts#L80) | `https://api.github.com/copilot_internal/user` + Copilot API | Local DB (`auth.json`) | **Direct GitHub API** |
| **Ollama** | None (Loopback) | [`packages/core/src/plugin/provider/ollama.ts#L6`](file:///D:/app/proj/openbots-dev/packages/core/src/plugin/provider/ollama.ts#L6) | `http://127.0.0.1:11434` (Default) | None required | **Local Loopback** |
| **LM Studio** | None (Loopback) | [`packages/core/src/plugin/provider/lmstudio.ts#L6`](file:///D:/app/proj/openbots-dev/packages/core/src/plugin/provider/lmstudio.ts#L6) | `http://127.0.0.1:1234` (Default) | None required | **Local Loopback** |
| **openbots Console**| OAuth / Device Flow / Key | [`packages/core/src/plugin/provider/openbots.ts#L33`](file:///D:/app/proj/openbots-dev/packages/core/src/plugin/provider/openbots.ts#L33) | `https://openbots.ai/console` | Local DB (`auth.json`) | **Proxied openbots Gateway** |
| **openbots Free**| Hosted Device Token | [`packages/ai/src/providers/openbots.ts#L6`](file:///D:/app/proj/openbots-dev/packages/ai/src/providers/openbots.ts#L6) | `https://openbots.ai/inference/systemone/v1` | Device token in local DB | **Proxied openbots Gateway** |

---

## 2. In-Depth Provider Inspection

### 2.1 Anthropic (`anthropic-messages.ts`)
- **Direct Connection:** Outbound requests are dispatched directly via `FetchHttpClient` to `https://api.anthropic.com/v1/messages`.
- **Capabilities Handled:**
  - Streaming SSE events.
  - Multi-turn tool execution.
  - Prompt caching (`cache_control: { type: "ephemeral" }`).
  - Extended thinking / reasoning effort tokens.
- **Zero Intermediary:** The prompt, code context, and tokens never touch openbots servers.

### 2.2 OpenAI (`openai-chat.ts` & `openai-responses.ts`)
- **Direct Connection:** Dispatched directly to `https://api.openai.com/v1/chat/completions` or the newer `/responses` endpoint.
- **Capabilities Handled:**
  - Function / tool calling with structured JSON schemas.
  - Reasoning effort parameters for `o1`, `o3-mini`.
  - Audio and vision multimodal inputs.

### 2.3 Ollama & LM Studio (Local Inference)
- **Zero Cloud Dependence:** Both adapters connect to local loopback listeners on the user's workstation.
- **Ollama:** Interacts with `/api/chat` or the OpenAI-compatible `/v1/chat/completions`.
- **LM Studio:** Connects to `http://127.0.0.1:1234/v1`.
- **Security:** Requires no API key, transmits zero data over the internet, and functions in complete air-gap mode.

### 2.4 GitHub Copilot (`github-copilot.ts`)
- **Device Authentication Flow:** Initiates device code login with `https://github.com/login/device/code` (or enterprise host if configured via `GITHUB_ENTERPRISE_URL`).
- **Token Exchange:** Polls `https://github.com/login/oauth/access_token`.
- **Copilot Token Exchange:** Obtains an ephemeral Copilot session token by querying `https://api.github.com/copilot_internal/v2/token`.
- **Inference:** Dispatches model completions directly to GitHub's Copilot endpoints (`https://copilot-proxy.githubusercontent.com/v1`).
