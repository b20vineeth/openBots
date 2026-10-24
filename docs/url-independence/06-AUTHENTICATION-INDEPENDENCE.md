# 06 — Authentication Independence Architecture

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Status:** Architecture Specification  

---

## 1. Authentication Layer Decoupling

OpenBots cleanly separates three distinct authentication domains:

```mermaid
flowchart TD
    subgraph Domain1 [1. Local Desktop IPC Identity]
        MainProc[Electron Main Process]
        SidecarProc[CLI Sidecar Process]
        MainProc -->|Generates random per-session password| SidecarProc
        Renderer[React Renderer Frame] -->|Basic Auth via webRequest filter| SidecarProc
    end

    subgraph Domain2 [2. External AI Provider Credentials]
        SidecarProc -->|Direct API Key / OAuth Token| Anthropic[Anthropic API]
        SidecarProc -->|Direct API Key| OpenAI[OpenAI API]
        SidecarProc -->|Local Access| Ollama[Local Ollama (No Auth)]
        SidecarProc -->|Direct Device Flow| GitHub[GitHub Copilot Auth]
    end

    subgraph Domain3 [3. Optional Third-Party Accounts]
        SidecarProc -.->|Optional Enterprise Login| GitLab[Self-Managed GitLab]
        SidecarProc -.->|Optional Cloud Sync| LegacyConsole[OpenCode Console (Optional)]
    end
```

---

## 2. Core Editor Independence from Cloud Login

1. **First-Launch Experience:**
   - On clean installation, OpenBots Editor **must immediately open the main workspace** without presenting a mandatory login screen or blocking signup wall.
   - The user can start editing files, running terminals, and exploring projects locally with zero credentials configured.
2. **First Prompt Experience:**
   - If a user sends a prompt before configuring an AI key, the application displays a simple modal with two choices:
     - **Option A:** Enter an API Key (Anthropic, OpenAI, Gemini, OpenRouter).
     - **Option B:** Connect to Local Models (automatically detects Ollama or LM Studio on `localhost`).
3. **No Account Required:**
   - No OpenBots account, OpenCode account, or external credit card registration is required to run the editor.

---

## 3. Credential Storage Architecture

- **Desktop (Windows):** Credential values are stored using the existing platform credential manager:
  - Windows DPAPI / Credential Manager via Node.js native bindings where supported, or encrypted SQLite entries in `userData/storage.db`.
- **CLI / Headless:** Stored in `~/.local/share/opencode/auth.json` (or `~/.config/openbots/auth.json`) with restricted filesystem permissions (`0600` on POSIX, ACL-restricted on Windows).

---

## 4. Provider OAuth Handlers

Direct provider OAuth flows (such as GitHub Copilot or GitLab) remain intact:
- Transient loopback listeners bind to `127.0.0.1` on random high ports.
- Once the authorization code is captured, the listener is immediately terminated to free the port and prevent eavesdropping.
- Callbacks render a clean, branded HTML success page (`packages/core/src/oauth/page.ts`).
