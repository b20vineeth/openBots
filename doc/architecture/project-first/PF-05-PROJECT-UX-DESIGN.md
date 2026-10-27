# PF-05 — Project Creation & Overview UX Design

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** UX Specification  

---

## 1. "New Project" Dialog Modal

Rendered via `@openbots/ui/dialog` styled with Google Stitch tokens:

### Fields & Controls
1. **Project Name (Required):**
   - `<input type="text" placeholder="e.g. Mobile App Redesign" />`
   - Auto-suggests folder base name when a directory is picked.
2. **Workspace Root Directory (Required):**
   - Readonly display path with native `"Browse..."` button.
   - Triggers native OS folder picker via Electron IPC (`dialog:showOpenDialog`).
   - Validates directory readability and warns if path is already authorized in another project.
3. **Project Instructions (Optional):**
   - Multi-line textarea (`rows={4}`) with placeholder *"Add project-wide rules, preferred frameworks, and coding style constraints..."*.
4. **Default AI Model Preset (Optional):**
   - Select dropdown defaulting to system default.
5. **Modal Actions:**
   - `"Cancel"` (Secondary outline button).
   - `"Create Project"` (Primary OpenBots purple button, disabled if name or directory is invalid).

---

## 2. Project Overview Screen

When a Project node is selected in the sidebar (route `/project/:projectID`):
- **Hero Header:**
  - Project Icon & Project Title.
  - Path pill with click-to-open in OS Explorer/Finder.
  - Action row: `[ + New Chat ]`, `[ Project Settings ]`, `[ Reveal in Finder ]`.
- **Shared Instructions Panel:**
  - Collapsible summary card displaying active project instructions.
  - "Edit Instructions" button.
- **Recent Chats Grid/List:**
  - Cards showing chat title, last active time, token count, and excerpt of the latest turn.
  - Clicking any card opens that chat session.
- **Project Workspaces & Branches:**
  - Displays linked Git worktrees and status.
