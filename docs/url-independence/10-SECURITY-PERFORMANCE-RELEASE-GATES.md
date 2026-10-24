# 10 — Security, Performance & Release Gates

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Status:** Verification Gates Specification  

---

## 1. Security Gates

Before any work package can be merged into the `main` or release branches, it must pass these automated security checks:

1. **Zero Secret Leakage:**
   - No hardcoded API keys, bearer tokens, or user passwords in source code or artifacts.
   - Verified via `gitleaks detect --no-git --source .`.
2. **CORS & Origin Integrity:**
   - All server routes reject requests originating outside `127.0.0.1`, `localhost`, and approved application schemes (`openbots://`, `oc://renderer`).
   - Verified by `packages/server/test/cors.test.ts`.
3. **Loopback Sidecar Authentication:**
   - Every loopback API request must include a valid session `Authorization: Basic ...` header.
   - Deny requests lacking authorization headers with `401 Unauthorized`.
4. **Renderer Isolation:**
   - Direct network access from renderer JavaScript is blocked.
   - Electron `contextIsolation: true` and `nodeIntegration: false` must remain enabled.

---

## 2. Performance Gates (Windows 4 GB RAM / Low-Spec Systems)

OpenBots Editor is committed to running efficiently on lightweight Windows laptops with 4 GB RAM and no dedicated GPU:

| Metric | Target Threshold | Verification Method |
|---|---|---|
| **Cold Startup Time** | **< 1.8 seconds** to visible window | Measured by `scripts/bench-startup.ts` |
| **Idle Memory Consumption** | **< 280 MB** (Electron + Sidecar combined) | Measured via Windows Task Manager / `process.memoryUsage()` |
| **Model Catalog Init Time** | **< 150 ms** from bundled snapshot | Benchmark in `packages/core/test/models-dev-perf.test.ts` |
| **AST Parse Overhead** | In-process Tree-Sitter WASM execution | Must not freeze UI thread during typing |

---

## 3. Release Verification & Air-Gap Test Plan

To formally certify a release as **Independent and Local-First**:

1. **Air-Gap Network Disconnection Test:**
   - Disconnect the test Windows machine from Wi-Fi and Ethernet (`ncpa.cpl`).
   - Launch OpenBots Editor.
   - **Verification:** The application must boot immediately, display the editor window, open existing repositories, and allow terminal interaction without timeouts or spinner hangs.
2. **Local Model Execution Test:**
   - Start Ollama with `llama3.2` or `qwen2.5-coder`.
   - Send a prompt to the coding agent.
   - **Verification:** The agent streams tokens, parses code, and executes tools purely through loopback HTTP (`127.0.0.1:11434`), generating zero WAN packets.
3. **Network Packet Inspection (Wireshark / Fiddler):**
   - Run a 10-minute packet capture on loopback and external adapters.
   - **Verification:** Zero packets addressed to `*.opencode.ai` during standalone local workflows.
