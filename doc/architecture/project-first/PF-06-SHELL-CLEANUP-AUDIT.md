# PF-06 — Application Shell & Menu Cleanup Audit

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Audit & Architecture Specification  

---

## 1. Inventory of Visible Controls in Existing Application Shell

| Shell Control / Widget | Current Behavior & Handler | Classification | Planned Project-First Action |
| :--- | :--- | :--- | :--- |
| **OpenBots Logo / Icon** | Located in titlebar; clicks to Home view (`/`) | **RETAIN** | Keep in top titlebar as home navigation. |
| **Sidebar Toggle Button** | Collapses/expands left sidebar dock | **RETAIN** | Toggles the new 260px Project-First sidebar. |
| **Grid / Worktree Icon** | Switches to worktree/sandbox layout | **CONSOLIDATE** | Consolidate into Project Overview "Worktrees" tab. |
| **Header Plus (+) Button** | Starts untargeted new session draft | **RELOCATE** | Move to sidebar header as "New Project" and project-hover as "New Chat". |
| **Session Tabs Strip** | Lists open tabs indiscriminately | **RETAIN / SCOPE** | Scope tabs to include project badge; maintain tab limits. |
| **Tab Close Buttons** | Closes tab from active strip | **RETAIN** | Keeps session active in sidebar, closes from top view strip. |
| **Welcome Hero / Banner** | Centered promotional hero | **RENAME / REPLACE**| Replace with Project Overview when a project is selected, or "Get Started with a Project" on first run. |
| **Quick-Action Cards** | Static prompt suggestion cards | **CONSOLIDATE** | Move into chat empty state (inside a specific project chat). |
| **Suggestion Chips** | Pre-canned prompts in composer | **RETAIN** | Keep in composer input view. |
| **Workspace Indicator** | Path display in composer | **RENAME** | Rename to "Active Project & Directory" with project avatar. |
| **Bottom Debug Metrics** | Raw latency/token counter at bottom | **HIDE IN NORMAL MODE** | Move behind `Settings -> Developer Diagnostics Mode`. |
