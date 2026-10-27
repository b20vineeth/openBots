# PF-02 — Project-First Navigation UX Specification

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** UX Specification  

---

## 1. Sidebar Hierarchy & Layout Geometry

The new left sidebar acts as the primary navigational hierarchy for the application:
- **Width:** 260px (collapsible to 56px icon rail).
- **Position:** Docked to the left edge below the main app header.
- **Top Section:**
  - Workspace selector / Projects title header.
  - "New Project" (+) action button.
  - Search input ("Search projects and chats..." with keyboard shortcut `Ctrl+K` / `Cmd+K`).
- **Middle Section (Scrollable Project Tree):**
  - **Pinned Projects** section (collapsible).
  - **Recent Projects** section (collapsible).
  - Each Project item consists of:
    - Expand/collapse chevron.
    - Project icon/badge + Project Name.
    - Hover action: "+ Chat" (creates a new chat draft within this project).
    - Context menu trigger (`...`).
  - **Nested Chat List** (when Project is expanded):
    - Indented by 16px.
    - Lists chats belonging to the project ordered by `time_active` descending.
    - Active chat item marked with OpenBots purple background tint and left highlight marker.
    - Context menu: Rename, Duplicate, Archive, Delete.
- **Bottom Section:**
  - Settings entry point.
  - Engine connectivity card.

```
+------------------------------------+
| PROJECTS                     [ + ] |
| [ Q Search projects & chats...   ] |
+------------------------------------+
| v PINNED                           |
|   v [folder] OpenBots Core         |
|       * Fix Timeline Granularity   |  <- Active Chat
|       * Refactor Session Storage   |
|       + New Chat                   |
|                                    |
| v RECENT                           |
|   > [folder] Documentation         |
|   > [folder] Design System Stitch  |
+------------------------------------+
| [gear] Settings   | [dot] Engine ok|
+------------------------------------+
```

---

## 2. Top Tab Strip Integration

Top tabs (`packages/app/src/shell/titlebar/tab-strip.tsx`) are currently session-centric. Under Project-First:
1. **Scoped Tabs:** When a user opens a chat from Project A, the tab displays `[Project Icon] Chat Title`.
2. **Project Context Retention:** Switching tabs immediately updates the sidebar active selection to highlight both the owning Project and the active Chat.
3. **Closing Tabs:** Closing a tab does not delete the chat; the chat remains listed under its parent Project in the sidebar.

---

## 3. Keyboard Navigation & Accessibility

- **`Ctrl+Shift+P` / `Cmd+Shift+P`**: Focus projects search.
- **`ArrowUp` / `ArrowDown`**: Traverse project and chat tree items.
- **`ArrowRight`**: Expand focused project tree node.
- **`ArrowLeft`**: Collapse focused project tree node.
- **`Enter`**: Open selected chat or toggle project overview.
- **`Ctrl+N` / `Cmd+N`**: Create new chat in currently focused project.
- **`Ctrl+Shift+N` / `Cmd+Shift+N`**: Open New Project dialog.

---

## 4. Empty, Loading, and Error States

- **No Projects Created:** Empty state card with illustration, headline *"No projects yet"*, and a primary CTA *"Create your first project"*.
- **No Chats in Project:** Expanded node shows subtle placeholder *"No active chats — Start a conversation"* with a direct `+ New Chat` button.
- **Search with No Matches:** *"No projects or chats found matching '{query}'"*.
- **Offline / Disconnected Server:** Project node shows a warning badge if the associated server connection is unreachable.
