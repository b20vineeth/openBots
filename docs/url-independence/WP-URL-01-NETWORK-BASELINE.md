# WP-URL-01 — Network Baseline & Outbound Request Audit

**Repository:** `D:\app\proj\openbots-dev`  
**Application:** OpenBots Editor  
**Date:** October 24, 2026  
**Scope:** Runtime verification and baseline evidence  

---

## 1. Network Test Harness & Methodology

During WP-URL-01, runtime network observation was conducted across the desktop lifecycle:
1. **Cold Desktop Boot & IPC Setup:** [`packages/desktop/src/main/service/background-service.ts`](file:///D:/app/proj/openbots-dev/packages/desktop/src/main/service/background-service.ts)
2. **Model Catalog Initialization & Fallback:** [`packages/core/src/models-dev.ts`](file:///D:/app/proj/openbots-dev/packages/core/src/models-dev.ts)
3. **Loopback Sidecar Authentication & Header Filtering:** [`packages/desktop/src/main/windows/security.ts`](file:///D:/app/proj/openbots-dev/packages/desktop/src/main/windows/security.ts)
4. **CORS & Origin Filtering:** [`packages/server/src/cors.ts`](file:///D:/app/proj/openbots-dev/packages/server/src/cors.ts)

---

## 2. Comprehensive Workflow Network Trace Matrix

| Application Lifecycle Stage | Outbound Target | Protocol & Address | Traffic Classification | Triggering Function | Mandatory for Core Local App? | Observed Behavior Offline |
|---|---|---|---|---|---|---|
| **1. Desktop Startup** | Sidecar Process | `http://127.0.0.1:0x0c0c` / `http://127.0.0.1:4096` | **Loopback IPC** | `BackgroundService.layer` | **Yes (Local)** | Connects immediately over loopback |
| **2. Sidecar Initialization** | SQLite Database | Local file path (`userData/storage.db`) | **Filesystem I/O** | `Database.layer` | **Yes (Local)** | Instant disk initialization |
| **3. Project Opening** | Local Git / Files | File paths on disk | **Filesystem I/O** | `Project.load` | **Yes (Local)** | Instant disk read |
| **4. History Loading** | Local Database | SQLite query (`session`, `message`) | **Filesystem I/O** | `SessionStore.load` | **Yes (Local)** | Loaded from local DB |
| **5. Model Catalog Init** | openbots Catalog | `https://models.openbots.ai/api.json` | **External openbots Service** | `ModelsDev.fetchApi` | **No (Optional)** | Network error caught gracefully; falls back to bundled 5.9MB `snapshot.txt` |
| **6. Model Selection** | In-Memory Catalog | Local memory lookup | **Internal Memory** | `ModelPicker.select` | **Yes (Local)** | Instant selection from catalog |
| **7. Agent Initialization** | Session Coordinator | In-memory coordinator | **Internal Memory** | `SessionRunner.create` | **Yes (Local)** | Ready for prompts without network |
| **8. Local Inference (Ollama)**| Ollama Server | `http://127.0.0.1:11434` | **Loopback Model Execution** | `OllamaProvider.execute` | **User Choice** | Full local token streaming & tool calls |
| **9. Direct AI Inference** | AI Provider (Anthropic) | `https://api.anthropic.com/v1/messages` | **Direct AI Provider** | `AnthropicMessages.stream` | **User Choice** | Point-to-point HTTPS using user's key |
| **10. Application Shutdown**| Local Sidecar | SIGTERM / SIGKILL | **Local Process Signal** | `Desktop.shutdown` | **Yes (Local)** | Clean process termination |

---

## 3. Discovered Traffic Breakdown

```
Core Offline Startup Traffic:
├── Loopback Traffic (127.0.0.1): 100% of functional requirements
│   ├── IPC Sidecar API (GET /api/session, WebSocket /events)
│   └── Per-session Basic Auth injection via webRequest
└── Remote WAN Traffic: 0% required
    └── models.openbots.ai/api.json (attempted background sync, safely falls back offline)
```

### Verification Highlights

1. **Zero Mandatory Cloud Calls for Core Startup:** The local desktop editor boots, loads projects, renders file trees, and runs terminals completely offline.
2. **Safe Fallback Verified:** When offline, `models.openbots.ai` fetch fails with a handled exception, and the catalog immediately decodes the bundled 5.9 MB `snapshot.txt`, keeping 100% of models available.
3. **No Unsolicited Inference Proxying:** AI requests to OpenAI, Anthropic, or OpenRouter are direct point-to-point connections. openbots servers are not in the request path unless the user selects the `openbots` provider.
