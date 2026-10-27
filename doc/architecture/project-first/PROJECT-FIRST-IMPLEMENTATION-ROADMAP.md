# OpenBots Editor — Project-First Implementation Roadmap

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Implementation Planning & Package Breakdown  

---

## 1. Overview & Phased Roadmap

Transitioning OpenBots from Session-first to Project-first must be executed through controlled, decoupled work packages. Under no circumstances should database migrations, UI redesign, and security enforcement be merged in an unverified state.

```
+-----------------------------------------------------------------------------------------+
| PACKAGE 1: Project Entity & Core Persistence                                            |
| - ProjectV2 schema & migrations                                                         |
| - ProjectService CRUD APIs                                                              |
| - Multi-project root directory support                                                  |
+-----------------------------------------------------------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------------+
| PACKAGE 2: Session-to-Project Association & Shared Context Security                     |
| - Session.create takes explicit projectID                                                |
| - Project instructions injection into runner with cache-friendly boundaries             |
| - Workspace permission scoping based on project roots                                   |
+-----------------------------------------------------------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------------+
| PACKAGE 3: Reversible Session Migration                                                 |
| - Idempotent migration script migrating existing sessions to ProjectV2 records          |
| - Fallback "General Conversations" bucket for unassigned sessions                       |
| - Backup & verification gates                                                           |
+-----------------------------------------------------------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------------+
| PACKAGE 4: Desktop Sidebar & Navigation Rebuild                                         |
| - Compact 260px Project-First sidebar (Projects -> Chats)                               |
| - Project creation dialog & context menus                                               |
| - Keyboard navigation & search integration                                              |
+-----------------------------------------------------------------------------------------+
                                           |
                                           v
+-----------------------------------------------------------------------------------------+
| PACKAGE 5: Shell Cleanup, Project Overview Screen & Release Gates                       |
| - Project overview dashboard route                                                      |
| - Shell actions consolidation (relocating +, hiding debug counters)                     |
| - Real Electron visual acceptance and 1440x900 / 1280x800 screenshots                   |
+-----------------------------------------------------------------------------------------+
```

---

## 2. Work Package Details & Verification Criteria

### Work Package 1: Canonical Project Entity & Persistence
- **Files Impacted:**
  - `packages/core/src/project/sql.ts`
  - `packages/schema/src/project.ts`
  - `packages/core/src/project.ts`
  - `packages/core/src/database/migration/`
- **Deliverables:**
  - New `project_v2` table definition supporting custom name, instructions, roots list, and preferences.
  - Server endpoints: `project.create`, `project.get`, `project.list`, `project.update`, `project.delete`.
- **Test Gate:**
  - `bun test packages/core/test/project-v2.test.ts` passes with 100% coverage of multi-project directory sharing.

### Work Package 2: Session Ownership & Context Scoping
- **Files Impacted:**
  - `packages/core/src/session.ts`
  - `packages/core/src/session/sql.ts`
  - `packages/core/src/session/runner/llm.ts`
  - `packages/core/src/session/instructions.ts`
- **Deliverables:**
  - `Session.create` accepts explicit `projectID`.
  - Project instructions injected into the system prompt with strict token budgets and defensive XML tag wrapping.
- **Test Gate:**
  - Unit tests verifying chat isolation and tool permission checking against project roots.

### Work Package 3: Reversible Data Migration
- **Files Impacted:**
  - `packages/core/src/database/migration/`
  - Migration script with automated pre-run backup.
- **Deliverables:**
  - Non-destructive migration populating `session_v2.project_id_v2`.
- **Test Gate:**
  - Verification test verifying zero data loss on real session databases.

### Work Package 4: Desktop Sidebar Rebuild
- **Files Impacted:**
  - `packages/app/src/home/projects/view.tsx`
  - `packages/app/src/shell/layout/`
  - `packages/app/src/shell/tabs/`
- **Deliverables:**
  - Google Stitch-styled collapsible sidebar with Pinned/Recent projects and nested chats.
- **Test Gate:**
  - Playwright test exercising project expansion, chat selection, and `Ctrl+K` search.

### Work Package 5: Shell Cleanup & Final Release
- **Files Impacted:**
  - `packages/app/src/shell/titlebar/`
  - `packages/app/src/home/route.tsx`
- **Deliverables:**
  - Project Overview dashboard.
  - Relocation of orphaned buttons and debug metrics moved behind developer mode toggle.
- **Test Gate:**
  - Electron visual comparisons at 1440×900 and 1280×800 in Light and Dark themes.
