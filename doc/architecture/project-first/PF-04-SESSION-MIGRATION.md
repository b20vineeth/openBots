# PF-04 — Existing Session Migration Strategy

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Architecture Specification  

---

## 1. Audit of Existing Session Data State

In the existing database (`session_v2`):
- All existing rows currently have `project_id` populated with the legacy hash-based project ID (or `ID.global`).
- Many sessions only store `directory: "D:/path/to/folder"`.
- Some sessions refer to directories that have since been deleted or moved.

---

## 2. Reversible Migration Plan

To avoid data loss or confusing automatic reassignments:

### Phase 1: Database Schema Expansion (Non-Destructive)
1. Add `project_id_v2` column to `session_v2` (nullable).
2. Create `project_v2` table.
3. Keep legacy `project_id` untouched during rollout.

### Phase 2: Idempotent Migration Script
For every distinct existing `project` row with associated sessions:
1. **Case A: Active Repository / Folder Exists on Disk**
   - Read directory name (e.g. `opencode-dev`).
   - Create a corresponding `project_v2` record with:
     - `name`: Folder name or Git repository root name.
     - `default_root`: Existing worktree directory.
     - `roots`: `[existing worktree directory]`.
   - Set `session_v2.project_id_v2 = new_project.id` for all sessions in that directory.
2. **Case B: Missing / Inaccessible Directory**
   - Create a `project_v2` entry categorized as `(Archived Workspace) [Directory Name]`.
   - Retain all sessions under this project without dropping history.
3. **Case C: Global / Unassigned Sessions**
   - Assign to a special default project: `"General Conversations"` (`roots: []`).
   - The user can later move these chats into specific projects via the UI context menu ("Move to Project...").

---

## 3. Rollback & Disaster Recovery

- **Dual-Read Compatibility:** The backend API will check `session.project_id_v2 ?? session.project_id`. If rollback is triggered, setting a feature flag `ENABLE_PROJECT_FIRST=false` returns the application to the legacy resolution path without modifying any message or token data.
- **Backup Verification:** A SQLite backup (`VACUUM INTO 'backup.db'`) is executed before applying the migration.
