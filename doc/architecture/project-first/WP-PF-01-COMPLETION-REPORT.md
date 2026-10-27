# WP-PF-01 Completion Report: ProjectV2 Persistence & CRUD Implementation

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Complete — Ready for Review (Stop Boundary Enforced)  
**Architecture Hierarchy:** Project → Chats → Messages / Agent Turns  

---

## 1. Implementation Summary

Work Package 1 (WP-PF-01) establishes the foundational backend persistence and domain service for the first-class, user-managed `ProjectV2` entity. This entity is completely decoupled from Git repository hashes, working copy paths, and legacy directory-derived project identities.

Key capabilities delivered:
- **Independent ProjectV2 Identity:** Branded identifier `ProjectV2.ID` (`prj_<ascending_id>`) independent of git remotes, root commits, or directory hashes.
- **Folderless Project Support:** Projects can be created with empty `roots` (`[]`) and `default_root: null` for research, text-only chat, and planning workflows.
- **Multi-Project Workspace Sharing:** Multiple distinct `ProjectV2` entities can safely reference the exact same workspace directories without clobbering chat histories, instructions, or preferences.
- **Host-Side Canonical Root Validation:** Absolute path structure validation, traversal rejection, canonical resolution, and deterministic membership checks.
- **Safe Separate Lifecycle Semantics:** Reversible soft-archive and restore operations distinct from deletion, with non-destructive database migration.
- **Zero UI / Navigation Changes:** Strictly bounded backend implementation; no session tabs or layout surfaces were touched.

---

## 2. Exact Changed and Created Files

### Schema Package (`packages/schema`)
- `packages/schema/src/project-v2-id.ts` *(new)*: Branded `ProjectV2ID` schema with ascending timestamp-based CUID generation (`prj_...`).
- `packages/schema/src/project-v2.ts` *(new)*: Effect schemas for `ProjectV2.Info`, `CreateInput`, `UpdateInput`, `ListInput`, `Preferences`, `Time`, and ephemeral events (`project_v2.created`, `updated`, `archived`, `restored`).
- `packages/schema/src/index.ts` *(modified)*: Exported canonical `ProjectV2` domain contract.

### Core Package (`packages/core`)
- `packages/core/src/project-v2/schema.ts` *(new)*: Core domain facade re-exporting canonical schemas.
- `packages/core/src/project-v2/sql.ts` *(new)*: Drizzle SQLite table `project_v2` with indexes on `time_active`, `time_archived`, and `is_pinned`.
- `packages/core/src/project-v2.ts` *(new)*: `ProjectV2.Service` implementing `create`, `get`, `list`, `update`, `archive`, `restore`, `activate`, and `resolveRoot`.
- `packages/core/src/database/path.ts` *(modified)*: Added `nullableAbsoluteColumn` for nullable `default_root`.
- `packages/core/src/database/migration/20261027002354_create_project_v2.ts` *(new)*: Additive non-destructive Drizzle migration creating `project_v2` and indexes.
- `packages/core/src/database/migration.gen.ts` *(modified)*: Registered new migration in the migration catalog.
- `packages/core/src/database/schema.gen.ts` *(modified)*: Updated generated schema bootstrap definition.
- `packages/core/schema.json` *(modified)*: Updated database snapshot snapshot journal.
- `packages/core/script/migration.ts` *(modified)*: Fixed cross-platform path separator handling in Glob parsing (`split(/[\\/]/)`).
- `packages/core/test/project-v2.test.ts` *(new)*: Comprehensive 20-test automated verification suite covering all requirements.

### Protocol Package (`packages/protocol`)
- `packages/protocol/src/errors.ts` *(modified)*: Added `ProjectV2NotFoundError` (404) and `ProjectV2ValidationError` (400).

---

## 3. Schema & Migration Changes

### Database Table: `project_v2`

```sql
CREATE TABLE `project_v2` (
  `id` text PRIMARY KEY,
  `name` text NOT NULL,
  `description` text,
  `instructions` text,
  `icon` text,
  `color` text,
  `roots` text NOT NULL,
  `default_root` text,
  `preferences` text,
  `is_pinned` integer DEFAULT false NOT NULL,
  `time_created` integer NOT NULL,
  `time_updated` integer NOT NULL,
  `time_active` integer DEFAULT 0 NOT NULL,
  `time_archived` integer
);

CREATE INDEX `project_v2_time_active_idx` ON `project_v2` (`time_active`);
CREATE INDEX `project_v2_time_archived_idx` ON `project_v2` (`time_archived`);
CREATE INDEX `project_v2_is_pinned_idx` ON `project_v2` (`is_pinned`);
```

### Additive Safeguards
- The legacy `project` table is untouched and preserved.
- The `session_v2` table and its legacy `project_id` foreign key remain completely unchanged.
- No session records were modified or migrated in this work package.
- Migration verification (`bun run migration --check`) passes with zero diff.

---

## 4. API Contracts

### `ProjectV2.Info`
```ts
{
  id: ProjectV2.ID,
  name: string,
  description?: string,
  instructions?: string,
  icon?: string,
  color?: string,
  roots: AbsolutePath[],
  defaultRoot: AbsolutePath | null,
  preferences?: ProjectV2.Preferences,
  isPinned: boolean,
  time: {
    created: number,
    updated: number,
    active: number,
    archived?: number,
  }
}
```

### `ProjectV2.Service` Interface
```ts
export interface Interface {
  readonly create: (input: CreateInput) => Effect.Effect<Info, ValidationError>
  readonly get: (projectID: ID) => Effect.Effect<Info, NotFoundError>
  readonly list: (input?: ListInput) => Effect.Effect<ReadonlyArray<Info>>
  readonly update: (input: UpdateInput) => Effect.Effect<Info, NotFoundError | ValidationError>
  readonly archive: (projectID: ID) => Effect.Effect<Info, NotFoundError>
  readonly restore: (projectID: ID) => Effect.Effect<Info, NotFoundError>
  readonly activate: (projectID: ID) => Effect.Effect<void>
  readonly resolveRoot: (input: string) => Effect.Effect<AbsolutePath, ValidationError>
}
```

---

## 5. Security & Authorization Analysis

1. **No Implicit Filesystem Grants:** Creating a ProjectV2 with configured workspace roots does **not** grant any filesystem tool execution permissions. Stored project roots represent configured workspace associations only; runtime access permissions remain guarded by explicit user prompts and `PermissionTable` rulesets.
2. **Path Traversal Defense:** Roots must be non-empty absolute paths. Relative paths and path traversal tokens (`..`) are rejected or canonicalized safely using platform-appropriate APIs before storage.
3. **Multi-Tenant Context Boundary:** Separate projects referencing the same directory retain completely independent instruction sets, preferences, and IDs.

---

## 6. Tests Executed & Results

All 20 required verification scenarios executed in `packages/core/test/project-v2.test.ts`:

1. Project creation with standard attributes (`name`, `description`, `instructions`, `roots`, `defaultRoot`, `icon`, `color`) — **PASS**
2. Duplicate project names allowed with distinct stable IDs — **PASS**
3. Multiple projects referencing the exact same directory — **PASS**
4. Folderless project creation (`roots: []`, `defaultRoot: null`) — **PASS**
5. Nullable default root with non-empty roots — **PASS**
6. Invalid default root rejection when not in roots collection — **PASS**
7. Relative path rejection in roots — **PASS**
8. Project rename without identity change — **PASS**
9. Project preference validation and persistence — **PASS**
10. Pin and unpin operations — **PASS**
11. Archive and restore behavior with separate semantics — **PASS**
12. Deterministic list ordering: pinned first, then `time_active` desc, then `id` asc — **PASS**
13. Concurrent project creation — **PASS**
14. Migration idempotency & legacy coexistence — **PASS**
15. Legacy sessions remain untouched and preserved with legacy foreign key — **PASS**
16. No implicit filesystem authorization granted by project creation — **PASS**
17. Error handling for non-existent project operations — **PASS**
18. Project data persistence across database reopen (`Database.configured`) — **PASS**
19. Windows and macOS path format handling — **PASS**
20. Missing directory in roots accepted without implicit creation or failure — **PASS**

### Regression Suite Results
- `packages/core/test/project.test.ts`: 26 passed, 0 failed.
- `packages/protocol`: 9 passed, 0 failed.
- `packages/sdk/test/contract-identity.test.ts`: 4 passed, 0 failed.
- Full typecheck across `@openbots/schema`, `@openbots/protocol`, `@openbots/core`, `@openbots/server`: 0 errors.

---

## 7. Existing Behavior Preservation

- Legacy `ProjectTable` and `Project.Service.resolve` operate unchanged.
- Existing Session routes (`/session/:id`) and creation flows function identically.
- No session migrations or token re-indexing were performed.
- Shell UI, tabs, and window layouts are unmodified.

---

## 8. Known Limitations & Remaining Risks

- **Work Package Boundary:** Session association (`session_v2.project_id_v2`) and prompt instruction injection are intentionally scoped to WP-PF-02.
- **Cross-OS SQLite Sync:** If a database file is copied between Windows and Unix hosts, absolute paths will canonicalize according to the host platform on read.

---

## 9. Rollback Instructions

If a rollback is required:
1. Delete `packages/core/src/database/migration/20261027002354_create_project_v2.ts`.
2. Delete `packages/core/src/project-v2.ts` and `packages/core/src/project-v2/`.
3. Delete `packages/schema/src/project-v2.ts` and `packages/schema/src/project-v2-id.ts`.
4. Run `bun script/migration.ts` from `packages/core` to restore `schema.gen.ts`, `migration.gen.ts`, and `schema.json`.
5. Revert edits in `packages/core/src/database/path.ts`, `packages/schema/src/index.ts`, and `packages/protocol/src/errors.ts`.

---

## 10. Readiness for WP-PF-02

The persistence layer and CRUD services are verified and ready for Work Package 2 (Session Ownership & Project-First Left Sidebar Navigation).

---

## 11. Stop Boundary Enforcement

Implementation is halted per Section 15. No UI changes, no tab removals, and no WP-PF-02 tasks have been initiated.
