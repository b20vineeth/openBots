# WP-25: Implementation Roadmap & Milestones

**Status:** IMPLEMENTATION ROADMAP (READ-ONLY AUDIT STAGE B01)  
**Package:** `WP-25` (Inline Embedded Browser Agent)  
**Target Environment:** Windows 11 x64, Electron 44.9.1, SolidJS Renderer, Low-Resource (4 GB RAM)  
**Document Location:** `d:\app\proj\opencode-dev\doc\fix\planning\WP-25-IMPLEMENTATION-ROADMAP.md`

---

## 1. Roadmap Overview & Phasing

The implementation of the Embedded Browser Agent is partitioned into four distinct development phases to guarantee incremental verification, zero regressions in existing desktop features, and strict compliance with the 4 GB RAM ceiling.

```mermaid
flowchart TD
    P1[Phase 1: Electron Native View Controller & Bounds IPC] --> P2[Phase 2: SolidJS Inline Viewport & UI Controls]
    P2 --> P3[Phase 3: Agent Tool Integration & CDP Automation]
    P3 --> P4[Phase 4: Handoff, State Preservation & 4 GB Verification]

    subgraph Phase 1
        P1A[WebContentsView Factory]
        P1B[Bounds Tracking IPC]
        P1C[Security & Session Hardening]
    end

    subgraph Phase 2
        P2A[SolidJS Message Card]
        P2B[Read-Only URL Bar]
        P2C[Scroll & Resize Synchronizer]
    end

    subgraph Phase 3
        P3A[Browser Tool Dispatcher]
        P3B[CDP Session Bridge]
        P3C[DOM / AX Snapshot Extraction]
    end

    subgraph Phase 4
        P4A[Pause & Takeover Logic]
        P4B[Screenshot Detachment Cache]
        P4C[Memory & 4 GB RAM Benchmarking]
    end
```

---

## 2. Detailed Phase Breakdown

### Phase 1: Electron Native View Controller & Bounds IPC (Core Backend)
**Goal:** Establish the Electron main-process infrastructure to create, position, hide, and destroy a sandboxed `WebContentsView`.

- **Tasks:**
  1. Create `packages/desktop/src/main/browser-view/controller.ts`:
     - Maintain singleton or pooled `WebContentsView` instance.
     - Attach/detach to `BrowserWindow.contentView`.
     - Implement `updateBounds(rect: { x: number, y: number, width: number, height: number, visible: boolean })`.
  2. Implement IPC channels in `packages/desktop/src/preload/index.ts` and main handlers:
     - `browser-view:create`
     - `browser-view:update-bounds`
     - `browser-view:set-visible`
     - `browser-view:navigate`
     - `browser-view:destroy`
  3. Enforce hardened `webPreferences` (sandbox, contextIsolation, nodeIntegration disabled) and partition `persist:openbots-browser-agent`.
  4. Register navigation, scheme, and popup filters (`setWindowOpenHandler` denial).

---

### Phase 2: SolidJS Inline Viewport & UI Controls (Renderer UI)
**Goal:** Render the inline browser card inside chat conversation messages with synchronized geometry and theme-compliant controls.

- **Tasks:**
  1. Create component `packages/session-ui/src/message/embedded-browser-card.tsx`:
     - Read-only address bar with padlock security icon, loading indicator, and truncated host display.
     - Navigation buttons (Back, Forward, Refresh/Stop).
     - DOM viewport placeholder `<div ref={containerRef} class="embedded-browser-surface" />`.
  2. Implement viewport tracking hook `useBrowserViewBounds`:
     - Combines `ResizeObserver` on the placeholder with a scroll listener on the conversation container.
     - Debounces / requests animation frames (`requestAnimationFrame`) to ensure 60fps tracking without IPC flooding.
     - Dispatches bounds to Electron main process.
  3. Apply OpenBots theme tokens from `packages/ui/src/theme/tokens.ts`:
     - Use `border.subtle`, `background.surface`, `text.strong`, and `text.feedback` for security states.

---

### Phase 3: Agent Tool Integration & CDP Automation
**Goal:** Connect the existing `@openbots/plugin-browser` tools to drive the inline `WebContentsView`.

- **Tasks:**
  1. Bridge `packages/plugin-browser/src/rpc.ts` to Electron main's CDP debugger:
     - Attach `webContents.debugger` to the active `WebContentsView`.
     - Route operations: `browser.navigate`, `browser.click`, `browser.fill`, `browser.hover`, `browser.snapshot`, `browser.screenshot`.
  2. Implement accessibility / DOM tree capture for LLM context:
     - Use CDP `Accessibility.getFullAXTree` or `DOMSnapshot.captureSnapshot` to generate structured, token-efficient summaries of page state.
  3. Render agent activity badges in the card footer:
     - "Agent navigating to...", "Agent clicking #submit-button...".

---

### Phase 4: User Takeover, State Preservation & 4 GB RAM Hardening
**Goal:** Implement pause/takeover mechanics and enforce strict memory budgets for low-resource hardware.

- **Tasks:**
  1. Implement Dual-Control State Machine:
     - `[Takeover]` button passes input focus to `WebContentsView`.
     - `[Handoff to Agent]` extracts final DOM snapshot and posts synthesized observation to session timeline.
  2. Thumbnail Hibernation:
     - Before detaching or hiding `WebContentsView` (e.g. on chat scroll or session switch), call `webContents.capturePage()`.
     - Replace native view with crisp WebP thumbnail image in the DOM until scrolled back into view.
  3. 4 GB RAM Hardening & Verification:
     - Cap V8 heap for the browser renderer (`--js-flags="--max-old-space-size=256"`).
     - Verify single-instance pooling: ensure switching between 10 chats with browser cards leaves only **one** Chromium renderer process in memory.

---

## 3. Traceability & Acceptance Criteria Matrix

| Requirement | Acceptance Test / Verification Gate | Phase |
| :--- | :--- | :--- |
| **Inline Chat Presentation** | Browser surface scrolls synchronously inside chat card; does not pop out or render in a separate window. | Phase 2 |
| **Read-Only Address Display** | Current URL is visible and copyable, but cannot be typed in or edited directly by the user. | Phase 2 |
| **User Interaction** | User can click links, type into inputs, and scroll within the embedded page when in manual mode. | Phase 2, 4 |
| **Agent Automation** | Agent successfully invokes `browser.navigate`, `browser.click`, and `browser.fill` on web pages. | Phase 3 |
| **Pause & Takeover** | User clicking `[Takeover]` halts agent steps immediately; `[Handoff]` transfers context back to agent. | Phase 4 |
| **Session Isolation** | Partition `persist:openbots-browser-agent` retains cookies across restarts without polluting main session. | Phase 1 |
| **SSRF & Scheme Filtering** | Navigation to `file://`, `javascript:`, and RFC 1918 private subnets is blocked and alerted. | Phase 1 |
| **4 GB RAM Profile** | Total OpenBots + Browser memory remains below 1,000 MB; single renderer pool verified. | Phase 4 |

---

## 4. Dependencies & Overlapping Roadmap Packages

- **`WP-21` (Todo Management):** No conflict.
- **`WP-22` (LSP Diagnostics & Symbols):** Memory overlap consideration; both LSP and Browser agents consume heap. Lazy loading of both is mandatory on 4 GB RAM machines.
- **`WP-23` (AST Code Outline):** No conflict.
- **`WP-24` (Documentation-Specific Retrieval):** Synergy; Browser agent can fetch documentation links for indexer.

---

## 5. B02 Readiness Verdict

**Verdict: READY FOR B02 IMPLEMENTATION**

- All architectural boundaries, native view synchronization strategies, security decisions, and 4 GB RAM constraints are fully documented.
- No source code modifications were performed during this audit stage.
