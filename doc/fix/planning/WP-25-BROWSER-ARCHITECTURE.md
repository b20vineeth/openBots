# WP-25: Embedded Browser Agent Architecture

**Status:** ARCHITECTURE SPECIFICATION (READ-ONLY AUDIT STAGE B01)  
**Package:** `WP-25` (Inline Embedded Browser Agent)  
**Target Environment:** Windows 11 x64, Electron 44.9.1, SolidJS Renderer, Low-Resource (4 GB RAM)  
**Document Location:** `d:\app\proj\opencode-dev\doc\fix\planning\WP-25-BROWSER-ARCHITECTURE.md`

---

## 1. Executive Summary & Design Vision

The objective of WP-25 is to embed an interactive, full-featured browser directly within the OpenBots chat timeline. Rather than launching an external window, opening an unintegrated tab, or capturing static screenshots that destroy interactive latency, the Embedded Browser Agent runs inline inside a dedicated message card in the conversation.

### Mandatory UX & Architecture Constraints
1. **True Inline Presentation:** The browser view is rendered within the chat flow, scrolling synchronously with conversation history and scaling with the chat card width.
2. **Read-Only Address Bar:** The URL display is informative, displaying the real-time active URL, SSL lock indicator, and load state, but is never directly editable by the user as a free-form input field. Navigation is driven by agent actions or user in-page clicks.
3. **Full User Interaction:** When active, the user can click links, type into inputs, scroll page content, select text, and submit web forms with the native Chromium rendering pipeline.
4. **Agent Action Execution & Coexistence:** An authorized agent can programmatically drive the session (navigating, clicking DOM elements, filling inputs, waiting for selectors, extracting text/accessibility snapshots) via CDP / automation channels.
5. **Interactive Pause & Takeover Handoff:** An explicit dual-state control bar lets the user pause agent execution and assume manual mouse/keyboard control, or yield control back to the agent with synchronized DOM state.
6. **Timeline & State Integrity:** Navigating between Project → Chats → Messages preserves browser session state without reloading, or safely hibernates when off-screen.
7. **Strict 4 GB RAM Budget:** Chromium renderer processes are memory-intensive (100–300 MB per tab). OpenBots must maintain strictly **one active `WebContentsView` pool**, automatically hibernating, clipping, or detaching inactive browser cards to prevent Out-Of-Memory (OOM) crashes on 4 GB RAM systems.

---

## 2. Electron Architecture & Native View Hierarchy

OpenBots Desktop runs on Electron 44.9.1 (`packages/desktop`). Electron 44 provides `WebContentsView` as the modern, high-performance replacement for the deprecated `BrowserView`.

### 2.1 The Native View vs. DOM Problem
In Electron, native views (`WebContentsView`) render via the Chromium Compositor on top of or alongside the main window (`BrowserWindow.contentView`). They **cannot** be directly embedded as child DOM nodes in an HTML document. Placing an `<iframe>` fails security isolation and violates cross-origin requirements (e.g. `X-Frame-Options: DENY`, `Content-Security-Policy: frame-ancestors`).

### 2.2 Synchronized Viewport Tracking Solution
To achieve an inline visual appearance:
1. **SolidJS Renderer (`packages/session-ui` / `packages/desktop`):** Renders a styled placeholder container (`<div class="embedded-browser-viewport" ref={viewportRef}>`) within the chat message card.
2. **Bounds Monitoring:** A `ResizeObserver` together with a scroll event listener on the chat timeline container monitors the placeholder's bounding rectangle relative to the Electron window (`getBoundingClientRect()`).
3. **Native View Placement:** An IPC channel (`browser-view:update-bounds`) transmits `(x, y, width, height, visible)` in DIPs (Device Independent Pixels) to the Electron main process.
4. **Electron Main Process (`packages/desktop/src/main/browser-view`):** The `BrowserViewController` positions the `WebContentsView` precisely over the placeholder coordinates using `view.setBounds({ x, y, width, height })`.
5. **Clipping & Off-Screen Occlusion:**
   - When the user scrolls the placeholder outside the visible chat viewport (or switches tabs/chats), the controller sets `view.setVisible(false)` and skips rendering cycles.
   - When scrolling partially off the top or bottom edge of the chat viewport, the bounds are dynamically clipped to match the visible intersection with the chat container.

```mermaid
graph TD
    subgraph Electron Main Process
        MW[BrowserWindow / BaseWindow] --> CV[contentView]
        CV --> WCV[WebContentsView: Embedded Browser]
        BVC[BrowserViewController] -->|Manages| WCV
        BVC -->|Listens to IPC| IPC_M[Main IPC Dispatcher]
    end

    subgraph SolidJS Renderer (Chat UI)
        ChatTimeline[Chat Timeline Container] --> MsgCard[Browser Message Card]
        MsgCard --> TopBar[Read-Only URL Bar & Controls]
        MsgCard --> Placeholder[DOM Viewport Placeholder]
        Placeholder --> RO[ResizeObserver & Scroll Listener]
        RO -->|IPC: update-bounds| IPC_R[Renderer IPC Client]
    end

    IPC_R -->|IPC Channel: browser-view:update-bounds| IPC_M
    WCV -.->|Native Compositor Overlay| Placeholder
```

---

## 3. UI/UX Layout & Component Architecture

The browser card is integrated into `packages/session-ui/src/message/message-content.tsx` and registered in `packages/session-ui/src/tools/tool-renderer.tsx`.

### 3.1 Card Structure
```
+-------------------------------------------------------------------------+
| [Lock] https://example.com/checkout                 [PAUSE] [TAKEOVER] X|
+-------------------------------------------------------------------------+
|                                                                         |
|                                                                         |
|                     Native WebContentsView Area                         |
|                     (Chromium Render Surface)                           |
|                                                                         |
|                                                                         |
+-------------------------------------------------------------------------+
| Status: Agent typing in #search-input...           [Handoff to Agent]   |
+-------------------------------------------------------------------------+
```

### 3.2 Read-Only Address Display Specification
- **Strictly Non-Editable:** Implemented as a styled SolidJS container (`<div role="status" class="url-bar-display">`) or `<input readonly />` with text selection enabled so users can copy the URL, but typing/editing is blocked.
- **Components:**
  - **Security Indicator:** Padlock icon for HTTPS, warning icon for insecure HTTP or mixed content.
  - **URL Truncation & Host Emphasis:** Domain name is highlighted in theme primary text (`text.strong`); path and query parameters are displayed in muted text (`text.muted`).
  - **Progress / Spinner:** Subdued progress bar at the bottom edge of the URL bar indicating document load progress (`did-start-loading`, `did-stop-loading`).
  - **Navigation Controls:**
    - Back (`<-`) button: Enabled when `webContents.canGoBack()` is true.
    - Forward (`->`) button: Enabled when `webContents.canGoForward()` is true.
    - Reload / Stop button: Toggles between reload and stop loading based on active state.

---

## 4. Agent Execution, CDP Integration & Manual Handoff

OpenBots already possesses an extensive automation protocol in `packages/plugin-browser/src/` (43 operations including click, fill, hover, snapshot, screenshot, console, network). WP-25 connects these tool executions directly to the inline `WebContentsView`.

### 4.1 Dual-Control State Machine

```mermaid
stateDiagram-v2
    [*] --> AGENT_CONTROL : Card Created / Navigated
    
    AGENT_CONTROL --> PAUSED : User clicks [Pause]
    AGENT_CONTROL --> USER_CONTROL : User clicks [Takeover] / clicks Viewport
    
    PAUSED --> AGENT_CONTROL : User clicks [Resume]
    PAUSED --> USER_CONTROL : User clicks [Takeover]
    
    USER_CONTROL --> AGENT_CONTROL : User clicks [Handoff to Agent]
    
    state AGENT_CONTROL {
        [*] --> AgentRunning
        AgentRunning --> AgentAwaitingAction
    }
    
    state USER_CONTROL {
        [*] --> NativeInputActive
        NativeInputActive --> UserTyping
    }
```

### 4.2 Control States
1. **AGENT_CONTROL (Default during agent runs):**
   - Agent invokes browser actions (`browser.navigate`, `browser.click`, `browser.fill`).
   - Visual indicator shows amber or blue pulsing border: "Agent is interacting...".
   - Native inputs accept synthetic input events via Chrome DevTools Protocol (`Input.dispatchMouseEvent`, `Input.dispatchKeyEvent`).
2. **USER_CONTROL (Manual Takeover):**
   - Triggered when the user clicks the explicit `[Takeover]` button in the top bar, or clicks directly inside the viewport when enabled.
   - Any currently pending agent step is paused gracefully at the next safe boundary.
   - Mouse and keyboard focus are routed directly to the native Chromium view.
   - A sticky notification badge at the bottom of the card displays: `User in control. Click [Handoff to Agent] when done.`
3. **PAUSED:**
   - Both agent automation and active page animations/media can be throttled or suspended.
   - Agent waits on a promise that resolves when the user clicks `[Resume]`.

### 4.3 Synchronized State Handoff
When the user finishes manual interaction (e.g. solving a CAPTCHA, logging into an SSO provider, selecting an item) and clicks `[Handoff to Agent]`:
1. OpenBots queries `WebContentsView` for:
   - Current URL (`webContents.getURL()`).
   - Page Title (`webContents.getTitle()`).
   - Accessibility Tree / DOM Snapshot via CDP (`DOMSnapshot.captureSnapshot` or `Accessibility.getFullAXTree`).
2. The agent's conversation context is appended with a synthetic system observation:
   ```json
   {
     "type": "browser_handoff",
     "url": "https://example.com/dashboard",
     "action": "user_completed_interaction",
     "snapshotSummary": "User logged in. Dashboard visible with 4 account cards."
   }
   ```
3. The agent resumes reasoning from the exact state the user left behind.

---

## 5. Session Isolation & Context Boundaries

To maintain enterprise security and protect user credentials:

### 5.1 Partitioning Strategy
- **Session Partition:** The inline browser runs in a dedicated Electron `Session` partition:
  `partition: "persist:openbots-browser-agent"`
- **Cache & Cookie Isolation:**
  - Independent of the OpenBots IDE's internal storage and independent of default Electron session cookies.
  - Stored under the OpenBots user data directory (`$APP_DATA/browser-agent-session/`).
  - Persistent by default across restarts so users do not have to re-authenticate each session, but offering a "Clear Browser Agent Data" button in settings.

### 5.2 Navigation & Protocol Restrictions
- Allowed schemes: `http:`, `https:` (and optionally `about:blank`).
- Blocked schemes: `file:`, `javascript:`, `data:`, `chrome:`, `electron:`, `node:`.
- Blocked destinations:
  - Localhost / loopback (`127.0.0.1`, `localhost`, `::1`) unless explicitly enabled by developer toggle.
  - RFC 1918 private subnets (`10.0.0.0/8`, `172.16.0.0/12`, `192.168.0.0/16`) blocked by default to prevent SSRF against local network services.

### 5.3 Popups and Window Open
- Handled via `webContents.setWindowOpenHandler(...)`:
  - `deny`: New windows (`window.open`, target `_blank`) are never permitted to spawn unmanaged detached native windows.
  - Instead, the request navigates the existing inline `WebContentsView` in-place, or queues the link as an agent event if cross-origin.

---

## 6. Low-Resource Optimization (4 GB RAM Budget)

On a Windows 11 host with 4 GB of total system RAM, OS processes take ~2.2 GB, OpenBots IDE takes ~600 MB, leaving ~1.2 GB for all remaining processes. Chromium renderers easily consume 150–300 MB per instance.

### 6.1 Strict Single-Instance View Pooling
- **Rule:** At any given moment, OpenBots instantiates **exactly one** `WebContentsView` process across the entire application.
- When multiple browser cards exist across chat history or across different conversation threads:
  - Only the currently visible card owns the active `WebContentsView`.
  - Inactive cards display a high-fidelity static WebP screenshot thumbnail (`webContents.capturePage()`) captured at the moment of detachment.
  - When the user scrolls an inactive card back into view, or clicks on it, the shared `WebContentsView` attaches to that card and restores the URL state.

### 6.2 Process Lifecycle Management
1. **Scrolling Occlusion:**
   - When the active card is scrolled >100% out of view, the controller calls `view.setVisible(false)` and pauses Chromium background timers via CDP `Emulation.setCPUThrottlingRate`.
2. **Project / Chat Switching:**
   - When the user switches to a different chat or project, the active `WebContentsView` is detached (`contentView.removeChildView(view)`).
   - If memory pressure is detected (`process.memoryUsage().heapUsed` or OS telemetry), the view can be destroyed and reconstructed on demand from stored URL + scroll state.
3. **Renderer Process Resource Limits:**
   - Launch with Chromium flags:
     `--js-flags="--max-old-space-size=256"` (limits V8 heap per browser agent tab).
     `--disable-gpu-rasterization` (if running in constrained headless/VM mode).

---

## 7. Traceability to Repository Components

| Component | Repository Source File | Role in WP-25 |
| :--- | :--- | :--- |
| **Electron Main Window** | [`packages/desktop/src/main/windows/appearance.ts`](file:///d:/app/proj/opencode-dev/packages/desktop/src/main/windows/appearance.ts) | Hosts `BaseWindow.contentView.addChildView(view)` |
| **Electron Preload** | [`packages/desktop/src/preload/index.ts`](file:///d:/app/proj/opencode-dev/packages/desktop/src/preload/index.ts) | Exposes bounds reporting and takeover IPC |
| **Renderer IPC Client** | [`packages/desktop/src/renderer/ipc-client.ts`](file:///d:/app/proj/opencode-dev/packages/desktop/src/renderer/ipc-client.ts) | Transmits DOM coordinates and interaction events |
| **Browser Protocol RPC**| [`packages/plugin-browser/src/rpc.ts`](file:///d:/app/proj/opencode-dev/packages/plugin-browser/src/rpc.ts) | 43 CDP-like browser automation methods |
| **Chat Timeline Row** | [`packages/session-ui/src/timeline/session-timeline-row.tsx`](file:///d:/app/proj/opencode-dev/packages/session-ui/src/timeline/session-timeline-row.tsx) | Renders message card in scrolling list |
| **Message Content** | [`packages/session-ui/src/message/message-content.tsx`](file:///d:/app/proj/opencode-dev/packages/session-ui/src/message/message-content.tsx) | Hosts inline browser card and read-only URL bar |
| **Theme System** | [`packages/ui/src/theme/tokens.ts`](file:///d:/app/proj/opencode-dev/packages/ui/src/theme/tokens.ts) | Supplies semantic tokens for URL bar, controls, and borders |
