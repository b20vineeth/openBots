# 07 — Desktop Sidecar and Local API Security

**Repository:** `D:\app\proj\opencode-dev`  
**Application:** OpenBots Editor  
**Status:** Security Specification  

---

## 1. Process Architecture & Boundaries

The OpenBots desktop application is composed of two primary processes:
1. **Electron Host Process (`packages/desktop`):**
   - Renders the user interface via Chromium (`packages/app`).
   - Manages OS native menus, window state, and deep link events.
2. **Local CLI Sidecar Process (`packages/cli`):**
   - Runs in the background as a long-lived service.
   - Hosts the SQLite database, session coordinator, LLM streaming pipelines, file tools, and terminal sessions.

```mermaid
flowchart LR
    subgraph Electron App Boundary
        Renderer[Chromium Renderer Window]
        Main[Electron Main Process]
    end

    subgraph OS Network Boundary
        Sidecar[CLI Sidecar Service (Loopback)]
    end

    Main -->|Spawn & Monitor| Sidecar
    Renderer -->|HTTP / WebSocket via Loopback| Sidecar
    
    style Sidecar fill:#f9f,stroke:#333,stroke-width:2px
```

---

## 2. Security Controls & Protection Mechanisms

### 1. Loopback Authentication (Per-Session Password)
- **Mechanism:** When the Electron main process launches the CLI sidecar (`packages/desktop/src/main/service/background-service.ts`), a cryptographically secure random token is generated.
- **Header Injection:** Electron registers a webRequest listener:
  ```ts
  // packages/desktop/src/main/windows/security.ts
  win.webContents.session.webRequest.onBeforeSendHeaders(
    { urls: ["http://127.0.0.1/*", "http://localhost/*"] },
    (details, callback) => {
      const frame = details.frame
      const renderer = !!frame && frame.parent === null && isRendererUrl(frame.url)
      const authorization = renderer && SidecarCredentials.authorization(SidecarCredentials.get(), details.url)
      if (authorization) upsertHeader(details.requestHeaders, "Authorization", authorization)
      callback({ requestHeaders: details.requestHeaders })
    }
  )
  ```
- **Security Impact:**
  - The renderer never sees or holds the raw password in JavaScript.
  - Other applications on the local machine cannot query the sidecar without knowing the per-session password.
  - Non-top-level frames (e.g., untrusted iframes) are denied authorization injection.

### 2. Strict CORS & Origin Enforcement
- Implemented in [`packages/server/src/cors.ts`](file:///D:/app/proj/opencode-dev/packages/server/src/cors.ts).
- Validates every HTTP request and WebSocket handshake against permitted origins:
  - `http://localhost:*`
  - `http://127.0.0.1:*`
  - Custom protocol origins (`openbots://`, `oc://renderer`).
- Denies all external web pages attempting to exploit DNS rebinding or unauthorized cross-origin requests.

### 3. Binding Interface
- In standalone desktop mode, the sidecar binds strictly to `127.0.0.1` (never `0.0.0.0` unless explicitly requested by the user via `--hostname 0.0.0.0` for containerized environments).
- No inbound ports are exposed to the local network (LAN) or public internet.

### 4. Tool Execution & Approvals
- Coding agent tools that modify files or execute terminal commands (`bash`, `write_file`, `edit_file`) are gated by the permission system (`packages/core/src/permission.ts`).
- Interactive prompts require user confirmation before executing potentially destructive actions.
