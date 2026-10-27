# PF-06 — Application Shell & Tab Cleanup Audit

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Audit & Safe Removal Plan  

---

## 1. Classification of Existing Shell Controls

| Shell Component / Control | Current Implementation Location | Classification | Action in Project-First Architecture |
| :--- | :--- | :--- | :--- |
| **Session Tab Strip** | `packages/app/src/shell/titlebar/tab-strip.tsx` | **REMOVE** | **Completely delete visible tab strip.** No top tab bar of any kind. |
| **Tab Add (+) Button & Menu** | `packages/app/src/shell/titlebar/recently-closed-tabs-menu.tsx` | **REMOVE / RELOCATE** | Remove from title bar. "New Chat" moves to sidebar project rows & Project Overview. |
| **Tab Context Menus & Popovers** | `packages/app/src/shell/titlebar/tab-popover.tsx` | **REMOVE / RELOCATE** | Remove tab popovers. Chat actions move to sidebar context menu. |
| **OpenBots Logo / Home Action** | `packages/app/src/shell/titlebar/titlebar.tsx` | **RETAIN** | Keep in minimal title bar. Navigates to home/root. |
| **Sidebar Collapse/Expand Toggle**| `packages/app/src/shell/titlebar/titlebar.tsx` | **RETAIN** | Keep in title bar or top-of-sidebar. Controls 260px / 56px mode. |
| **Window Captions & Controls** | `packages/app/src/shell/titlebar/windows-menu.tsx`, Native | **RETAIN** | Keep native Windows captions (`min`, `max`, `close`) and macOS traffic lights clearance. |
| **Titlebar Right Slot / Extensions** | `packages/app/src/shell/titlebar/right-slot.tsx` | **RETAIN** | Keep extension mounting slot and channel indicator. |
| **Vertical Tabs Sidebar Mount** | `packages/app/src/shell/shell.tsx` (`tabsMount`) | **MIGRATE** | Replace legacy vertical tabs portal with the permanent Project-First tree sidebar. |

---

## 2. Tab Management Code Dependency Analysis

### A. Remove After Replacement (UI Layer)
- `packages/app/src/shell/titlebar/tab-strip.tsx`: Renders horizontal and vertical tab strips, tab drag-drop, scroll controls.
- `packages/app/src/shell/titlebar/tab-nav.tsx`: Horizontal overflow and tab scrolling arrows.
- `packages/app/src/shell/titlebar/tab-popover.tsx`: Tab context popovers and close confirmations.
- `packages/app/src/shell/titlebar/recently-closed-tabs-menu.tsx`: Tab-strip "+" button and recently closed tabs dropdown.

### B. Reuse for Project-First Navigation
- `packages/app/src/shell/tabs/tabs.tsx` (`useTabs`):
  - Retain internal store as an ephemeral memory coordinator for open buffer states, draft composers, and scroll persistence.
  - Remove active-tab UI state binding; bind active route directly to `/project/:projectID/chat/:chatID`.
- `packages/app/src/composer/persistence.tsx`:
  - Retain per-chat composer state recovery so switching chats in the sidebar preserves unsent prompt drafts.

### C. Retain for Compatibility
- `packages/app/src/shell/routes/session.ts`:
  - Retain `/server/:serverKey/session/:id` route definitions and redirect logic so deep links, desktop notifications, and CLI launches continue opening conversations seamlessly.

### D. Requires Migration
- `packages/app/src/shell/state/layout.tsx`:
  - Remove legacy `sessionTabsSchema` persistence.
  - Add `projectFirstState` persistence:
    - `lastActiveProjectID: string`
    - `lastActiveChatPerProject: Record<string, string>`
    - `sidebarExpanded: boolean`
    - `expandedProjectIDs: string[]`

### E. Requires Additional Investigation
- `packages/app/src/shell/titlebar/session-events.ts`: Verify whether any external extension listens to `SESSION_TABS_REMOVED_EVENT` before deprecation.
