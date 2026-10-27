# PF-05 — Project Creation & Overview UX Design

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Approved Design Specification  
**Design System:** OpenBots Foundation v2.2 Light Theme  

---

## 1. "New Project" Dialog Modal

Rendered via `@openbots/ui/dialog` with Foundation v2.2 light tokens:
- Modal background: `#FFFFFF`
- Backdrop: `rgba(15, 23, 42, 0.45)`
- Border: `1px solid #E2E5EE`
- Accent buttons: `#6558DC` primary, `#F0F2F8` secondary

### Fields & Controls
1. **Project Name (Required):**
   - Text input (`placeholder="e.g. Mobile App Redesign"`). Auto-infers base folder name when directory is selected.
2. **Workspace Root Directory (Required):**
   - Readonly display path with `"Browse..."` button invoking native Electron directory picker (`dialog:showOpenDialog`).
3. **Project Instructions (Optional):**
   - Textarea (`rows={4}`, `placeholder="Add project-wide rules, preferred frameworks, and coding style constraints..."`).
4. **Default AI Model Preset (Optional):**
   - Dropdown selection defaulting to system active model.
5. **Modal Actions:**
   - `"Cancel"` (Secondary button).
   - `"Create Project"` (Primary OpenBots purple button, navigates to `/project/:newProjectID`).

---

## 2. Project Overview Screen (`/project/:projectID`)

When a Project node is clicked in the sidebar, the main workspace displays its dedicated **Project Overview**, utilizing the entire vertical height with no top tab or project header clearance.

### Overview Sections:
1. **Project Identity Header:**
   - Folder icon + Project Title (h1, 24px semi-bold).
   - Authorized directory badge with "Reveal in File Explorer" action.
   - Action row: `[ + New Chat ]` (primary purple), `[ Project Settings ]` (outline).
2. **Project Instructions Card:**
   - Collapsible panel displaying active instructions injected into agent turns.
   - Quick "Edit Instructions" modal trigger.
3. **Recent Chats Section:**
   - Responsive card grid displaying recent conversations belonging to this project:
     - Chat Title & last activity relative time.
     - Token/message count and latest turn preview.
     - Direct click opens `/project/:projectID/chat/:chatID`.
4. **Connected Workspaces & Repositories:**
   - Shows active Git branch, dirty status, and authorized root folders.

---

## 3. Responsive Geometry & Spacing

| Breakpoint | Sidebar Mode | Main Workspace Padding | Overview Layout |
| :--- | :--- | :--- | :--- |
| **1920×1080** | 260px Expanded | `32px 48px` | 3-column Recent Chats Grid |
| **1440×900** | 260px Expanded | `24px 36px` | 2-column Recent Chats Grid |
| **1280×800** | 260px Expanded | `20px 24px` | 2-column Recent Chats Grid |
| **1024×768** | 56px Collapsed rail | `16px 20px` | 1-column Stacked Cards |
