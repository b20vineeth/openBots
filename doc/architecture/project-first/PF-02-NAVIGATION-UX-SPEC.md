# PF-02 — Project-First Navigation UX Specification

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Architecture Hierarchy:** Project → Chats → Messages / Agent Turns  
**Status:** Approved Architecture Specification (Sidebar-Only Navigation)  

---

## 1. Architectural Mandate: No Top Tab Strip & No Top Project Header

The OpenBots Editor navigation model is strictly **Project-First with Sidebar-Only Navigation**.

1. **Complete Removal of Session Tabs:**
   - The horizontal top tab strip (`TitlebarTabStrip`) is completely eliminated from the application shell.
   - All tab UI controls—individual tab chips, active indicators, tab icons, close buttons, tab scroll arrows, drag-and-drop reordering, and the header tab `+` button—are removed.
   - **No Replacement Header/Dropdown:** The tab strip is **not** replaced by a project header, breadcrumb bar, project dropdown, project selector, or alternate tab bar.
   - **No Dead Vertical Clearance:** The main workspace content moves directly upward to meet the minimal title bar, eliminating any blank horizontal container or reserved offset.

2. **Authoritative Navigation Route:**
   - The selected route (`/project/:projectID`, `/project/:projectID/chat/:chatID`, `/project/:projectID/new-chat`) is the single authoritative source of truth.
   - The application does not maintain an independent active-tab selection model.

---

## 2. Minimal Application Title Bar

The title bar retains only essential platform integration and application-level controls:
- **OpenBots Logo / Home Action:** Clicking navigates to the default view or root.
- **Sidebar Collapse / Expand Toggle Button:** Compact icon button controlling the 260px / 56px sidebar state.
- **Titlebar Channel & Extension Items:** Essential indicators (e.g. `dev`/`beta` badge, right-side window action mounts).
- **Native Window Controls & Drag Regions:** Native Windows caption buttons (`min`, `max`, `close`), macOS traffic lights clearance, and continuous `-webkit-app-region: drag` for window movement.

### Explicit Non-Inclusions in Title Bar
- ❌ No active project title or breadcrumb
- ❌ No project dropdown or switcher
- ❌ No session or chat tabs
- ❌ No search input
- ❌ No redundant toolbars or duplicate navigation controls

---

## 3. Left Sidebar Navigation Geometry (260px Rail)

All project and chat hierarchy navigation is hosted inside the left sidebar:
- **Expanded Width:** 260px.
- **Collapsed Width:** 56px icon rail.
- **Styling:** OpenBots Foundation v2.2 light theme:
  - Surface: `#FFFFFF` / `#F0F2F8`
  - Border: `1px solid #E2E5EE`
  - Active chat tint: `#EFEDFF` (with 3px `#6558DC` active indicator)
  - Typography: Inter 13px / 12px, font-weight 450/500

### Sidebar Structure

```
+------------------------------------------+
| PROJECTS                           [ + ] |  <- Top Section (No permanent search)
+------------------------------------------+
| v PINNED                                 |  <- Collapsible Group
|   v [folder] Mobile App Redesign         |  <- Project Node (chevron + folder + name + hover [+])
|       # Authentication Flow              |  <- Nested Chat (indented 16px)
|       * API Integration (Active)         |  <- Active Chat (tint + 3px purple indicator)
|       # Payment Gateway                  |
|                                          |
| v RECENT                                 |  <- Collapsible Group
|   > [folder] OpenBots Engine             |
|   > [folder] Design System Stitch        |
+------------------------------------------+
| [gear] Settings         [dot] Local v2.14|  <- Bottom Section (Settings + Engine Status)
+------------------------------------------+
```

### Tree & Item Interactions
1. **Projects Header:**
   - Label: `"Projects"`.
   - Action: `+` icon button triggers the **New Project Dialog**.
   - No permanent search bar in sidebar; global search remains accessible via `Ctrl+K` / `Cmd+K` command palette.
2. **Project Row:**
   - Chevron toggle (expands/collapses nested chats).
   - Project folder icon.
   - Project Name with ellipsis truncation.
   - Clicking the project row navigates to the **Project Overview** (`/project/:projectID`).
   - Hover action: `+` button creates a new chat in this project (`/project/:projectID/new-chat`).
   - Context Menu (`...` or right-click): "New Chat", "Project Settings", "Reveal in Explorer/Finder", "Archive", "Delete".
3. **Nested Chat Rows:**
   - Indented by 16px beneath the parent project.
   - Ordered by most recent activity (`time_active` descending).
   - Chat title truncated with native tooltip on overflow.
   - Active Chat: highlighted with `#EFEDFF` background and a 3px `#6558DC` left indicator.
   - Context Menu: "Rename", "Move to Project", "Archive", "Delete".

---

## 4. Main Workspace Routing & Behavior

| Route | Main Workspace Display | Sidebar Highlight |
| :--- | :--- | :--- |
| `/project/:projectID` | **Project Overview:** Project title, directory path, instructions summary, recent chats grid, worktree status, "+ New Chat" CTA | Project node highlighted |
| `/project/:projectID/chat/:chatID` | **Chat Conversation:** Active message timeline, composer, model streaming, attachments, and tool executions | Parent Project expanded; Chat row highlighted |
| `/project/:projectID/new-chat` | **New Chat Draft:** Clean conversation starter scoped to the project, with composer ready | Parent Project expanded; "New Chat" row highlighted |
| `/server/:serverKey/session/:id` | **Legacy Compatibility:** Transparently redirects to `/project/:projectID/chat/:chatID` via mapped project ownership | Resolved Project & Chat highlighted |

---

## 5. Keyboard Navigation & Shortcuts

- **`Ctrl+N` / `Cmd+N`**: Create New Chat in the currently active project.
- **`Ctrl+Shift+N` / `Cmd+Shift+N`**: Open New Project dialog.
- **`Ctrl+K` / `Cmd+K`**: Open Command Palette / Project & Chat quick switcher.
- **`ArrowUp` / `ArrowDown`**: Move selection through sidebar tree items.
- **`ArrowRight` / `ArrowLeft`**: Expand / collapse focused project node.
- **`Enter`**: Open selected project overview or chat.
