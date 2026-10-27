# OpenBots Editor — Project-First Implementation Roadmap

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Approved Implementation Planning (Sidebar-Only Architecture)  

---

## 1. Phased Architecture & Execution Order

```
+-----------------------------------------------------------------------------------------+
| PHASE 1: Core Entity & Data Model (Core + Schema)                                       |
| - ProjectV2 entity, multi-root directory support, schema migrations                     |
| - Session association with explicit project ownership                                   |
+-----------------------------------------------------------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------------+
| PHASE 2: Project-First Sidebar Navigation (Sidebar Only)                                |
| - 260px expanded / 56px collapsed left sidebar                                          |
| - Pinned & Recent project trees with nested chats                                        |
| - "+ New Project" modal & context menu actions                                           |
| - Routing: /project/:projectID, /project/:projectID/chat/:chatID                        |
+-----------------------------------------------------------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------------+
| PHASE 3: Complete Removal of Top Session Tab Strip & Shell Cleanup                      |
| - Remove TitlebarTabStrip, RecentlyClosedTabsMenu, tab-nav, and tab-popover              |
| - Minimal title bar (App Logo, Sidebar Toggle, Native Window Controls only)             |
| - Expand main workspace upward into recovered space (zero dead clearance)               |
| - DO NOT add any project header, selector, or breadcrumbs to the title bar              |
+-----------------------------------------------------------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------------+
| PHASE 4: Main Workspace Project Overview Screen                                         |
| - Project Overview route (/project/:projectID)                                          |
| - Project instructions card, recent chats grid, and workspace status                    |
+-----------------------------------------------------------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------------+
| PHASE 5: Testing, Persistence, & Electron Verification Gates                             |
| - Playwright automated regression suite                                                 |
| - Electron screenshot verification at 1920x1080, 1440x900, 1280x800, and 1024x768       |
| - State survival verification across full application restart                           |
+-----------------------------------------------------------------------------------------+
```

---

## 2. Work Package Breakdown & Boundaries

### Work Package 1: Project Entity & Schema Scoping
- **Deliverables:**
  - `packages/schema/src/project.ts` and `packages/core/src/project/sql.ts`: Canonical project definition with name, instructions, roots list, and timestamps.
  - Core services for project creation and session grouping.

### Work Package 2: Project-First Left Sidebar
- **Deliverables:**
  - New SolidJS sidebar component under `packages/app/src/shell/sidebar/`.
  - Nested project tree with collapsible groups (`Pinned`, `Recent`).
  - Indented chat rows with `#EFEDFF` active tint and 3px purple indicator.
  - New Project Dialog modal with directory browsing.

### Work Package 3: Safe Tab Strip Removal & Title Bar Minimization
- **Deliverables:**
  - Remove `<TitlebarTabStrip />` and `<RecentlyClosedTabsMenu />` from `packages/app/src/shell/titlebar/titlebar.tsx`.
  - Remove empty horizontal space; adjust `--shell-top-inset` and main workspace padding.
  - Verify native window controls (Windows caption buttons, macOS traffic lights) and app dragging region.
  - Retain internal `useTabs` memory state for background draft caching until route migration completes.

### Work Package 4: Main Workspace Project Overview
- **Deliverables:**
  - Create `packages/app/src/project/overview.tsx`.
  - Render identity header, instructions card, and recent chats grid.
  - Provide direct "+ New Chat" CTA inside the page.

### Work Package 5: Quality Assurance & Acceptance Matrix
- **Deliverables:**
  - Run Playwright specs in `packages/app/e2e/regression/`.
  - Real Electron visual checks at 1920×1080, 1440×900, 1280×800, and 1024×768 in Light theme.
  - Verify zero console errors, zero dead vertical space, and restart persistence.
