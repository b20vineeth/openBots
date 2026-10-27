# PF-00 — Existing Architecture Audit

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Audit & Planning Document  

---

## 1. Current Project and Workspace Entities

### Core / Backend
- **Schema definition:** `packages/core/src/project/sql.ts` & `packages/schema/src/project.ts`
  - Table: `project`
  - Columns:
    - `id`: Text (branded string `Project.ID`). Computed via remote git URL hash, root commit hash, or `Hash.fast("directory:${directory}")`.
    - `worktree`: Absolute directory path.
    - `vcs`: Text (`"git"` or `"hg"`).
    - `name`: Text (optional display name).
    - `icon_url`, `icon_url_override`, `icon_color`: Custom display styling.
    - `time_created`, `time_updated`, `time_active`, `time_archived`: Timestamps.
    - `sandboxes`: List of paths.
    - `commands`: JSON `{ start?: string }`.
- **Project Directory / Worktrees:**
  - Table: `worktree` (`packages/core/src/worktree/sql.ts`) replaces legacy `project_directory`.
  - Links `project_id` to `directory`, tracking Git worktrees belonging to a canonical project repo.
- **Service & Resolution:**
  - `packages/core/src/project.ts`: `Project.Service.resolve(input: AbsolutePath, options?: ResolveOptions)`.
  - Scans upward from the directory for `.git` or `.hg`. If found, computes repo remote/root commit hash for `id`. If no VCS is found, hashes `directory:${directory}`.
  - **Critical Finding:** In the current architecture, a "Project" is strictly 1:1 with a Git repository root or a single folder root. It is discovered opportunistically by directory paths, not created as an independent organizational entity.

### Frontend / UI
- **Local Project Type:** `packages/app/src/shell/state/layout.tsx`:
  ```ts
  export type LocalProject = Partial<Project> & { worktree: string; expanded: boolean }
  ```
- **Controller:** `packages/app/src/home/projects/controller.tsx` & `packages/app/src/home/model.ts`
  - The UI tracks `focusedServerCtx()?.projects.list()`, which returns active projects for the connected server.
  - Sidebar / Home project list (`packages/app/src/home/projects/view.tsx`) displays projects as folder avatar cards.

---

## 2. Session Creation, Storage, Lifecycle, and Deletion

### Core / Backend
- **Schema definition:** `packages/core/src/session/sql.ts` & `packages/schema/src/session.ts`
  - Table: `session_v2`
  - Columns:
    - `id`: Session ID (`SessionSchema.ID`).
    - `project_id`: FK to `project.id` (`onDelete: cascade`).
    - `workspace_id`: Optional workspace reference.
    - `directory`: The working directory where execution takes place.
    - `title`, `slug`, `version`, `metadata`, `tokens_*`, `cost`, `time_*`, `idle_outcome`.
- **Creation Lifecycle:**
  - `Session.create` in `packages/core/src/session.ts` (L275-325).
  - Takes `location: { directory: AbsolutePath }` or `parentID`.
  - Executes `projects.resolve(location.directory)` to derive `projectID`.
  - Publishes `SessionEvent.Created` to event bus.
  - Transactionally projected into `session_v2`.
- **Deletion:**
  - Emits `SessionEvent.Deleted`.
  - Database projection deletes session record, messages, inbox rows, and instruction entries (`cascade`).

---

## 3. Existing Project-to-Session Relationships

- In the database (`session_v2.project_id`), every session **is** technically associated with a `project_id`.
- **However:**
  1. The UI does not treat Projects as the primary hierarchy for organizing chats.
  2. The application is **Session-first**: routes are `/server/:server/session/:sessionId` or `/new-session?draftId=...`.
  3. When creating a session, the user selects a directory or draft, and the server calculates the project behind the scenes.
  4. Multiple sessions in different subfolders of the same Git repository are assigned to the same git-root project ID, but user-authored projects (independent of git repos) do not exist.

---

## 4. Session Tab and Window Management

- **Tabs State:** `packages/app/src/shell/tabs/tabs.tsx` & `packages/app/src/shell/state/layout.tsx`.
- **Persistence:** LocalStorage key `sessionTabsSchema` (`all: string[]`, `active: string`).
- **Routing:**
  - Handled by `packages/app/src/shell/state/layout.tsx` (`currentRoute`):
    - `home`: Main overview.
    - `session`: Active chat view (`/server/:serverKey/session/:sessionId`).
    - `draft`: New draft session before first message submission.
    - `settings`: Modal/overlay settings surface.
- Top tab strip (`packages/app/src/shell/titlebar/tab-strip.tsx`) renders all open session tabs across arbitrary projects indiscriminately.

---

## 5. Workspace Directory Selection and Authorization

- **Directory Picker:** `packages/app/src/workspaces/selection/picker.tsx` and native Electron IPC `dialog:showOpenDialog`.
- **Authorization / Permissions:**
  - `packages/core/src/permission/sql.ts` & `packages/core/src/permission.ts`.
  - Scoped by `project_id` and rule patterns (e.g. read/write/command rules).
  - Auto-accept permissions configured per session or defaulted in settings.

---

## 6. Settings and Provider Preferences

- **Store:** `packages/app/src/settings/model.tsx` (`Persistence.struct`).
- Persisted locally under `settings.v3`.
- Model and provider configurations are global or server-scoped (`packages/app/src/settings/providers/providers.tsx`, `models.tsx`).
- General settings include: Language, Default Environment (`last-used` | `local` | `new`), Tab Layout, Terminal Placement, Auto-accept Permissions, Show Agent, Follow-up Behavior, Timeline & Checkpoints.

---

## 7. Agent Execution and Tool Permission Scoping

- **Runner:** `packages/core/src/session/runner/index.ts` & `llm.ts`.
- One step is one explicit `llm.stream` call continuing from durable history.
- Permissions are verified prior to tool invocation in `packages/core/src/session/runner/tools.ts`.
- Tools execute relative to `session.directory`.

---

## 8. Existing Knowledge, Indexing, and Context Retrieval

- **Instructions:**
  - `packages/core/src/session/instructions.ts`, `instruction-state.ts`, and `instruction-entry.ts`.
  - Tracks system instructions and custom instruction files (`AGENTS.md`, `.openbots/rules/`).
- **Discovery:** `packages/core/src/instruction-discovery.ts` rescans workspace paths.
- **Context Injection:** Injected into system prompt via `to-llm-message.ts`.

---

## 9. Existing Navigation, Sidebar, Welcome Screen, and Composer

- **Welcome / Home Screen:**
  - `packages/app/src/home/route.tsx`, `packages/app/src/home/projects/view.tsx`, `packages/app/src/home/sessions/controller.tsx`.
  - Renders recent sessions and projects list.
- **Sidebar:**
  - Left dock currently acts as project/session picker and file tree toggle.
- **Composer:**
  - `packages/app/src/composer/composer.tsx`.
  - Tied to the active session or new-session draft.

---

## 10. Electron IPC, Preload, and Renderer Integration

- **Main Process:** `packages/desktop/src/main/index.ts`.
- **Preload:** `packages/desktop/src/preload/index.ts`.
- **Exposed APIs:** File dialogs, shell commands, window controls, storage bridging, platform metadata (`window.openbots`).

---

## 11. Existing Persistence, Migrations, and Relevant Tests

- **Database:** SQLite via Drizzle ORM (`packages/core/src/database/`).
- **Migrations:** Located in `packages/core/src/database/migration/`.
- **Tests:**
  - Unit: `bun test` in packages (`packages/core/test/project.test.ts`, `session.test.ts`).
  - E2E: Playwright in `packages/app/e2e/`.
