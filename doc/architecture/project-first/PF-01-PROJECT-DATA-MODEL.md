# PF-01 — Project Identity and Persistence

**Repository:** `D:\app\proj\opencode-dev`  
**Date:** 2026-10-26  
**Status:** Architecture Specification  

---

## 1. Problem Statement & Conceptual Model

Currently, OpenBots derives project identity automatically from Git repository hashes or filesystem paths (`Hash.fast("directory:${directory}")`). This model conflates:
1. **The physical codebase repository** (e.g., git worktree or folder on disk).
2. **The organizational Project entity** (a workspace with user-defined intent, instructions, settings, and chats).

To achieve a true **Project-First** architecture:
- A **Project** must be an explicit, first-class entity created by the user or initialized from a workspace.
- A **Project** owns one or more authorized workspace roots/directories.
- Multiple projects can point to the same workspace root without clobbering each other's chat histories or instructions.
- A **Chat** (Session) belongs to exactly one Project.

```
+--------------------------------------------------------------+
|                           PROJECT                            |
|  - id: "prj_01..." (Stable UUID / CUID)                      |
|  - name: "OpenBots Core Refactor"                            |
|  - description: "Migrate architecture to project-first"       |
|  - instructions: "Follow effect-ts patterns and bun tests"   |
|  - roots: ["D:/app/proj/opencode-dev"]                       |
|  - preferences: { defaultModel, autoAcceptRules, ... }       |
+--------------------------------------------------------------+
                               |
               +---------------+---------------+
               |                               |
        +-------------+                 +-------------+
        |    CHAT     |                 |    CHAT     |
        |  (Session)  |                 |  (Session)  |
        | - id: "s1"  |                 | - id: "s2"  |
        +-------------+                 +-------------+
               |                               |
       [Messages/Steps]                [Messages/Steps]
```

---

## 2. Canonical Project Schema Definition

### Database Schema (`packages/core/src/project/sql.ts`)
Extend or complement `ProjectTable`:

```ts
export const ProjectV2Table = sqliteTable("project_v2", {
  id: text().$type<Project.ID>().primaryKey(),
  name: text().notNull(),
  description: text(),
  instructions: text(), // Project-level system prompt / guidelines
  icon: text(),         // Icon identifier or emoji
  color: text(),        // Accent color (OpenBots palette)
  roots: text({ mode: "json" }).$type<string[]>().notNull(), // Authorized directories
  default_root: text().notNull(),                             // Primary workspace path
  preferences: text({ mode: "json" }).$type<Project.Preferences>(),
  is_pinned: integer({ mode: "boolean" }).notNull().default(false),
  time_created: integer().notNull().$defaultFn(() => Date.now()),
  time_updated: integer().notNull().$defaultFn(() => Date.now()),
  time_active: integer().notNull().$defaultFn(() => Date.now()),
  time_archived: integer(),
})
```

### Protocol & Effect Schema (`packages/schema/src/project.ts`)
```ts
export const ProjectPreferences = Schema.Struct({
  model: optional(ModelRef),
  permissions: optional(PermissionRuleset),
  timelineDetail: optional(TimelineDetail),
}).annotate({ identifier: "Project.Preferences" })

export const ProjectInfo = Schema.Struct({
  id: ProjectID,
  name: Schema.String,
  description: optional(Schema.String),
  instructions: optional(Schema.String),
  icon: optional(Schema.String),
  color: optional(Schema.String),
  roots: Schema.Array(AbsolutePath),
  defaultRoot: AbsolutePath,
  preferences: optional(ProjectPreferences),
  isPinned: Schema.Boolean,
  time: Schema.Struct({
    created: NonNegativeInt,
    updated: NonNegativeInt,
    active: NonNegativeInt,
    archived: optional(NonNegativeInt),
  }),
}).annotate({ identifier: "Project.Info" })
```

---

## 3. Disambiguation: Multiple Projects Referencing the Same Root

When multiple projects authorize the same directory `D:/workspace`:
- Each project receives a unique `id` (e.g. `prj_abc123`, `prj_xyz789`).
- Creating a session requires specifying the `project_id`:
  ```ts
  Session.create({
    projectID: "prj_abc123",
    location: { directory: "D:/workspace" },
    title: "Feature A Investigation"
  })
  ```
- File permissions and shell executions execute in `location.directory`, but session events and chat history remain isolated under `projectID`.

---

## 4. API & Event Reusability vs. Required Additions

| Capability | Current State | Project-First Requirement | Reusable? |
| :--- | :--- | :--- | :--- |
| `project.list` | Returns VCS/directory-derived projects | Returns explicit `ProjectInfo` records | **Modify** (backwards compatible) |
| `project.create` | Does not exist (only automatic `resolve`) | New explicit creation RPC | **New API** |
| `project.update` | Partial updates (name/icon/commands) | Supports name, description, instructions, roots, pinned | **Extend** |
| `project.delete` | Archives when directory is gone | Explicit archive & deletion RPCs | **Extend** |
| `session.create` | Takes `location`, auto-resolves project | Takes explicit `projectID` + `location` | **Extend** |
| `session.list` | Filterable by project or global | Filtered by `projectID` | **Reusable** |

---

## 5. Security & Isolation Boundaries

1. **Path Traversal Protection:** All paths in `roots` must be validated as absolute paths and checked with `fs.realPath` on the host.
2. **Context Leakage:** A chat belonging to Project A cannot retrieve instruction entries or summaries belonging to Project B, even if both reference the same git worktree.
