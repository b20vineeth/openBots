# PF-07 — Test and Rollback Verification Plan

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Verification Specification  

---

## 1. Automated Acceptance Tests

### Core Engine Tests (`packages/core/test/`)
- `project-v2.test.ts`:
  - Verify explicit project creation with custom name, instructions, and roots.
  - Verify multiple projects pointing to the same filesystem directory without ID collisions.
  - Verify project updates (rename, change instructions, add/remove roots).
  - Verify cascading deletion or archiving behavior.
- `session-project-isolation.test.ts`:
  - Verify chat sessions created under Project A cannot access Project B instructions.
  - Verify workspace tool permission enforcement when a root directory is removed from a project.
  - Verify migration script preserves existing sessions and message histories.

### Playwright E2E Tests (`packages/app/e2e/regression/`)
- `project-first-navigation.spec.ts`:
  - Open app -> verify sidebar lists Pinned and Recent projects.
  - Create project via "New Project" dialog modal -> verify project appears in sidebar.
  - Create chat within project -> verify active chat indicator and tab creation.
  - Switch between projects -> verify top tabs and sidebar selection remain in sync.
  - Search projects and chats via `Ctrl+K`.

---

## 2. Real Electron Verification Gates

1. **Resolution & Appearance:**
   - Capture native Electron screenshots at **1440×900** and **1280×800** in both Light and Dark themes.
   - Verify sidebar geometry matches the 260px standard and adheres to Google Stitch design tokens.
2. **Persistence Across Restarts:**
   - Create project, add two chats with multiple conversation turns.
   - Quit Electron application completely and relaunch.
   - Verify project structure, active chat selection, and conversation transcripts reload identically.
3. **Rollback Plan:**
   - Feature flag `projectFirst.enabled` controls UI routing and API selection.
   - If a regression is detected, toggling the flag restores legacy Session-first view without data corruption.
