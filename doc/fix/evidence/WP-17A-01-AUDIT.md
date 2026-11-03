# WP-17A.01 — Multi-Folder Project Support: Source-Code Audit

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD at audit:** `main` / `2e70336` (`chore: land WP-02 ripgrep reliability work with pending app changes`)
**Working tree:** dirty, 133 entries (31 modified, 102 untracked). Every one of them predates this audit and is
preserved untouched. This audit changed **no** production file, test, schema, migration or decision.
**Mode:** read-only source audit plus planning. It authorises WP-17A.02 … WP-17A.06 and implements none of them.
**Package status:** **WP-17A.01 COMPLETE**, **WP-17A PLANNED** (audit complete, no implementation started).

**Verdict in one line:** multi-folder projects are **half built and wired backwards** — the newer
`ProjectV2` record has a real multi-root model, API, containment rule and tests, while the UI that edits a
project, the agent/tool layer and the settings surface all still work on the **legacy single-directory
`Project`**, and nothing in the app ever writes more than one root.

---

## 1. Prerequisites read, and what was executed

Documents read for this audit:

1. [MASTER-IMPLEMENTATION-TIMELINE.md](../planning/MASTER-IMPLEMENTATION-TIMELINE.md) — §1 statuses, §2 summary, §3 master table, §7 ordering/drift, §8 verification.
2. [PLANNING-QUEUE.md](../planning/PLANNING-QUEUE.md) — located and cross-referenced (WP-09 / WP-17 rows; no WP-17A entry exists yet).
3. [WP-17-PLAN.md](../planning/WP-17-PLAN.md) — package status header and §8 decision rows.
4. [WP-17-CODE-REVIEW.md](./WP-17-CODE-REVIEW.md), [WP-17-07.md](./WP-17-07.md), [WP-17-ISO3-REMEDIATION.md](./WP-17-ISO3-REMEDIATION.md) — the ISO-3 and R-1 context this package depends on.
5. Project-management, isolation and file-access documentation already in `doc/fix/planning/` and `doc/fix/evidence/` (WP-09 plan, WP-17.01–17.07 evidence).

Commands executed (all read-only or a single existing package test file):

| Command | Result |
| --- | --- |
| `git rev-parse --abbrev-ref HEAD`, `git rev-parse --short HEAD`, `git status --porcelain=v1` | `main` / `2e70336`; 133 changed paths, all pre-existing; nothing staged, stashed or reverted |
| `cd packages/core && bun test test/project-v2.test.ts` | **20 pass, 0 fail**, 61 assertions, 1.22 s — the multi-root service model is green in isolation |
| targeted `grep`/`sed` reads across `packages/{schema,core,protocol,server,client,app,desktop,util}` | see §2 and §11 for paths |

Not executed, deliberately: any full-package or repository test suite, typecheck, build, dev server, Electron
run, migration, database write or filesystem mutation. Consequently every "works in the app" statement below
is labelled NOT VERIFIED rather than PASS.

---

## 2. The central finding: two project models coexist

| | Legacy `Project` | `ProjectV2` |
| --- | --- | --- |
| Schema | `packages/schema/src/project.ts` (`Info`: `id`, `canonical`, `vcs`, `name`, `icon`, `commands`, `sandboxes`) | `packages/schema/src/project-v2.ts` (`Info`: `id`, `name`, `description`, `instructions`, `icon`, `color`, `roots[]`, `defaultRoot`, `preferences`, `isPinned`) |
| Table | `project` — `packages/core/src/project/sql.ts` (`worktree` = one canonical directory) | `project_v2` — `packages/core/src/project-v2/sql.ts` (`roots` text array, `default_root`) |
| Service | `packages/core/src/project.ts` — `resolve()` derives identity from the VCS root/remote/root commit, keeps one canonical checkout, archives when all known directories vanish | `packages/core/src/project-v2.ts` — CRUD over roots, `defaultRoot` must be a member of `roots` |
| API | `GET /api/project`, `PATCH /api/project/:projectID` — `packages/protocol/src/groups/project.ts` | `POST/GET /api/project-v2`, `PATCH /api/project-v2/:projectID`, `archive`, `restore` — same file |
| Handlers | `packages/server/src/handlers/project.ts` (legacy `project.update`) | same file, `projectV2.*` (lines 31–46) |
| Used by | every tool, `Location`, `FileAccess`, permission scope, settings → project, worktrees, git | the project-first sidebar, the project overview, `session.list({ projectV2 })` |
| Session link | `session_v2.project_id` (derived, non-null) | `session_v2.project_v2_id` (nullable, `ON DELETE SET NULL`) |

Both are alive at the same time. A conversation carries **both** ids: `projectID` for execution/permissions
and `projectV2ID` for grouping (`packages/schema/src/session.ts:34–35`). The product shell mounts the V2 list
(`packages/app/src/shell/shell.tsx:14,54`), while every file, shell, search and permission decision still runs
through the legacy model.

**Consequence for this work package:** "multi-folder project" cannot be delivered by editing one layer. The
roots already persist, but the single-directory assumption lives in the agent/tool/permission layer, and the
"Edit project" surface edits the *other* model.

---

## 3. "Edit project" UI audit

### 3.1 What the dialog actually is

`Settings → Project → General` — `packages/app/src/settings/workspaces/project.tsx` (`SettingsProjectGeneral`,
245 lines), model `packages/app/src/settings/workspaces/project-model.ts` (150 lines), styles
`project.css`.

Rows rendered today: project avatar + name field, icon override (file drop/click), colour swatches,
auto-accept permissions select, worktree startup-script textarea, and `ProjectOptions` (…) in the header.
`ProjectFolderMissing` renders a warning banner for the single workspace directory.

### 3.2 Does it show "Source folders", "Add folder", "Remove folder", "Save", "Cancel", "Remove local project"?

**No.** These strings do not exist anywhere in the repository — `grep -rniI "source folders"`,
`"add folder"`, `"remove local project"` over `packages/app/src`, `packages/desktop/src`, `packages/ui`
returns nothing, and no i18n key (`packages/app/src/runtime/i18n/en.ts`) mentions folders in a project
context beyond `sidebar.project.createHint` ("Start a project now. Workspace folders can be added later.")
and the single-directory missing-folder copy.

The dialog that the work-package brief describes — folder rows, Add folder, Remove folder, Save/Cancel,
Remove local project — **is not in this checkout**. What exists is a per-field autosaving settings form.
"Remove" exists only as the sidebar's `sidebar.project.remove` action, which archives the V2 project
(`projectV2.archive`) and never touches disk.

This is recorded as a **brief/repository mismatch** rather than an implementation gap: WP-17A.03 builds the
folder rows rather than repairing them.

### 3.3 The ten questions

| # | Question | Finding |
| --- | --- | --- |
| 1 | Component file and location | `packages/app/src/settings/workspaces/project.tsx` → `SettingsProjectGeneral`; opened via `settingsSurface.openProject({ server, project: <directory> })` (`packages/app/src/settings/surface.tsx:150`) |
| 2 | Folder state management | No folder state. The model stores `name`, `color`, `iconOverride`, `startup`, `dragOver`, `iconHover`, `saving` only (`project-model.ts:16–25`) |
| 3 | Folder picker implementation | Not present in this screen. The picker that exists is `useDirectoryPicker` → `platform.openDirectoryPickerDialog` (`packages/app/src/workspaces/selection/picker.tsx`), backed by Electron `dialog.showOpenDialog` (`packages/desktop/src/main/files/index.ts:32–44`) |
| 4 | Multiple selection | The picker **supports** it (`multiple: true` → `multiSelections`), and `createDesktopFiles` forwards the flag (`packages/desktop/src/renderer/platform/files.ts:27–35`). No caller in the project flow uses it |
| 5 | Added immediately or after Save | Neither — no folder editing exists. Every other field writes immediately, debounced by a promise queue (`project-model.ts:38–60`) |
| 6 | Does Cancel discard changes | There is no Cancel and no draft. Each blur commits through `persist()`, which calls `project.update` (legacy) or `sync.project.meta` for the synthetic `global` project |
| 7 | Does removing a folder touch disk | No removal path exists. `projectV2.archive` is metadata-only, and the test suite asserts creation grants no filesystem authorisation (`project-v2.test.ts:16`) |
| 8 | Are duplicates prevented | Not in the UI. The service dedupes `roots` with `sameDirectory` (`packages/core/src/project-v2.ts`, `validateRootsAndDefault`); duplicate *projects* over one directory are explicitly allowed (`project-v2.test.ts:3`) |
| 9 | Atomic save of name + folders | Not applicable — one field per request. There is no transaction spanning name and roots, and `projectV2.update` is a separate endpoint from the one this screen calls |
| 10 | Light and dark themes | Yes for the existing rows: they use semantic classes/tokens (`text-v2-*`, `bg-*`, `ProjectAvatar` variants). New folder rows must follow the same tokens (AGENTS.md theme-token rule) |

---

## 4. Project data-model audit

### 4.1 What the model can express today

`ProjectV2.Info` already expresses a multi-folder project: `roots: AbsolutePath[]`, `defaultRoot:
AbsolutePath | null`, validated so the default must be one of the roots
(`packages/core/src/project-v2.ts`, `validateRootsAndDefault`). Roots are canonicalised with
`FSUtil.resolve` (realpath where readable) and deduped case-insensitively on Windows via
`sameDirectory`/`containsDirectory` (`packages/util/src/path.ts`).

Persistence: `project_v2.roots` is a JSON text column via `absoluteArrayColumn()`; `default_root` is a
nullable absolute column. Created by `20261027002354_create_project_v2`; `session_v2.project_v2_id` added by
`20261027021934_right_mach_iv` with `ON DELETE SET NULL` and an index.

### 4.2 The ten questions

| # | Question | Answer |
| --- | --- | --- |
| 1 | Can one project contain multiple folder paths today? | **Yes in the data model and API**, no in the product: the only writers are `create` with `roots: []` (name-only project) or `roots: [directory]`, `defaultRoot: directory` (`packages/app/src/project-first/sidebar.tsx:249,316–320`) |
| 2 | Are folders tied to a stable project id? | Yes — `project_v2.id` (`prj_…`, `ProjectV2ID`) is the key; roots are a plain array inside the row, not a child table |
| 3 | Is there an authoritative primary directory? | Yes — `defaultRoot`, nullable, and it must be a member of `roots` when set (create and update both enforce it) |
| 4 | Can a folder belong to multiple projects? | Yes, deliberately: test 3 ("Multiple projects referencing the exact same directory") passes, so the model allows it and no unique constraint prevents it |
| 5 | Are paths normalised and deduplicated? | **In the service: yes** (realpath + `sameDirectory`). **In the client: no** — the sidebar's "already registered" check is raw string equality (`sidebar.tsx:305`) |
| 6 | Are associations restored after restart? | Yes for `project_v2` (SQLite; test 18 "Project data persistence across database reopen" passes). Not verified in a running app |
| 7 | Missing or inaccessible folder | Accepted, never created and never failing (`project-v2.test.ts:20`). There is **no** per-root missing state in `Info`, and no repair UI; only the single-directory `useWorkspaceLocation().missing` banner exists |
| 8 | Removing a folder from a project | Possible through `projectV2.update`; **not reconciled** with sessions, `defaultRoot`, or saved permissions (see F-4/F-6) |
| 9 | Do existing chats survive folder changes? | Yes structurally — sessions key on `project_v2_id`, not on the root list, so editing roots never rewrites session rows. Whether a session's directory may now sit outside the roots is the open question in F-3/F-4 |
| 10 | Windows / UNC / macOS safety | Path handling is platform-aware (`FSUtil.windowsPath`, `comparablePath`, drive/UNC case folding, `path.win32.isAbsolute`); test 19 covers Windows and macOS formats. NOT VERIFIED on a real UNC share or junction — that belongs to WP-17A.05 |

### 4.3 Backward compatibility

There is **no backfill** from `project` to `project_v2`, by design of the migration and asserted by test 14/15
(legacy rows and legacy sessions stay untouched). The product consequence is not neutral: the sidebar lists
`projectV2.list()` and puts every session with `projectV2ID === undefined` into the **"Unassigned"** group
(`sidebar.tsx:117–160`). On an existing database, therefore, all pre-WP-17A conversations appear unassigned
until a project is created and the sessions are re-assigned one by one. Recorded as **F-7** and as a decision
for WP-17A.02.

---

## 5. Session and conversation behaviour

- Creation: `Session.create` (`packages/core/src/session.ts:270–360`) resolves the legacy `Project` from
  `location.directory`, then calls `projectV2At(projectV2ID, location)`, which rejects a location outside the
  project's roots with `ProjectV2.ValidationError` "Conversation location must be inside a configured project
  root" — but only when `roots.length > 0`.
- Default location: when the client omits `location`, the server substitutes
  `AbsolutePath.make(process.cwd())` (`packages/server/src/handlers/session.ts:106–110`). For a project with
  roots, `cwd` is usually outside them → the request fails; for a name-only project (`roots: []`) it succeeds
  and the conversation is silently pinned to the server's working directory.
- Client helper: `buildNewConversationInput` sends `projectV2ID` plus `location: defaultRoot` or nothing
  (`packages/app/src/project-first/sidebar-state.ts:77–82`); the overview page repeats it
  (`packages/app/src/project-first/overview.tsx:39`). **Neither offers a root choice**, which is exactly what a
  multi-folder project needs.
- Listing: `SessionStore.list` filters on `project_v2_id` (`packages/core/src/session/store.ts:25,100–101`), so
  one project's list already spans several directories.
- Moving: `Session.move` writes a new `Location.Ref` and re-creates the instance
  (`packages/core/src/session/move.ts:44,87`) with **no** root check — see F-4.
- Children: `Session.create` forces a child to inherit the parent's `projectV2ID` and location, and rejects a
  mismatching `projectV2ID`. Subagent sessions therefore stay in the parent's directory, which is consistent
  with one conversation = one working directory.

**Conclusion:** one project can already *contain* conversations from different folders, but only if those
sessions are created by API against another root; the product has no path to do so (F-1).

---

## 6. Agent and tool integration

Every execution surface resolves a single `Location` (`packages/core/src/location.ts`) whose `directory` is the
session directory and whose `project` is the **legacy** project.

| Surface | Directory source | Multi-root aware | Server-side check | Notes |
| --- | --- | --- | --- | --- |
| `read` | `location.directory` (`tool/plugin/read.ts:36`) | No | `FileAccess.authorizeRead` | External targets require `external_directory` approval |
| `write` | `FileAccess` target (`tool/plugin/write.ts`) | No | Yes | Same boundary as read |
| `edit` | `FileAccess.resolvePath(location.directory, …)` (`tool/plugin/edit.ts:214,315`) | No | Yes | Lock keyed on the resolved path |
| `patch` | same (`tool/plugin/patch.ts:74,90–92`) | No | Yes | |
| `glob` | `location.directory` as root (`tool/plugin/glob.ts:50,114,124`) | No | Reads through the same boundary | |
| `grep` | `location.directory` as cwd (`tool/plugin/grep.ts:69,138,152`) | No | Yes | Ripgrep binary from WP-02 |
| `shell` | `invocation.cwd` resolved from the location, `workdir` per command (`tool/plugin/shell.ts:123–206`) | No | `access.resolve` + permission before spawn (WP-17.03) | Outside working directories need approval |
| `subagent` | inherits parent location (`tool/plugin/subagent.ts`, `core/src/session/subagent-job.ts`) | No | Inherits | Cannot widen scope today — keep that property |
| MCP tools | server process cwd derived from the instance/location | No | MCP per-tool gate (WP-17.04) | |
| Git | legacy `Project.resolve` (`core/src/project.ts`) — one repository per project identity | No | n/a | A second root that is its own repository gets a *different* legacy project id |
| Attachments | host/desktop IPCs, path-based | n/a | Desktop validation | Not in scope of this package |

`FileAccess.resolve` (`packages/core/src/file-access.ts:80–105`) defines "internal" as inside
`location.directory` **or** inside `location.project.directory`; everything else needs an
`external_directory` approval saved per path pattern. Adding project roots here is the single change that would
make multi-folder agent access work — and the single change that could widen a security boundary if done
carelessly.

---

## 7. Security review (WP-17 integration)

### ISO-3 — cross-project session ownership (dependency, unchanged)

WP-17.FIX-ISO3 established that the server has **no caller-to-project identity**: `ServerAuth.authorized` is a
server-wide gate, pairing codes are unscoped, and session routes check nothing about ownership
([WP-17-ISO3-REMEDIATION.md](./WP-17-ISO3-REMEDIATION.md)). Multi-folder support must not be presented as a
mitigation. Concretely for this package:

- Roots are **grouping metadata**, not an authorization boundary. `projectV2At` runs on session
  create/setProjectV2 only, and it defends against a mis-typed project id, not against a hostile caller.
- Do not implement ownership by trusting `projectV2ID`, `location.directory`, a `?project=` filter or a
  `?directory=` filter from the request. That is the same mistake ISO-3 already recorded.
- The dependency to carry into WP-17A.05: any cross-folder access must be evaluated against the session's own
  resolved location and the project's persisted roots, both read server-side.

### R-1 — lexical containment (open, and now doubled)

WP-17.01 recorded R-1: file containment is lexical, so a symlink inside a worktree that points outside gets no
`external_directory` approval. The same class now exists one layer up, with a twist:

- `ProjectV2` stores roots **canonicalised** (`FSUtil.resolve` → realpath where readable).
- `Session.location.directory` is stored **as supplied** — `Session.create` resolves the *project* from it but
  keeps the raw value in the event and row (`packages/core/src/session.ts:327`), and the client sends
  `defaultRoot` verbatim.
- `projectV2At` compares the two with `path.relative` (lexical, `packages/core/src/session.ts:290–294`).

So a location reached through a **symlinked alias of a root** is rejected although the real directory is
inside (false negative), while a location **inside a symlinked subdirectory that escapes the root** passes
containment although the real directory is outside (false positive) — and then every file tool treats it as
internal, because `FileAccess` is lexical too. This is R-1 at the project-root layer and must be settled
(decision **D-WP17-1** already covers the file layer) before WP-17A.04 can claim a boundary.

### Permission scoping

- Saved approvals are keyed by action + resource pattern and scoped to the legacy project
  (`packages/core/src/permission.ts`, `permission/saved.ts`). Roots appear nowhere in that scope.
- Removing a root therefore revokes nothing: an `external_directory` approval granted for a folder stays valid
  after the folder stops being part of the project.
- Two projects over the same physical folder share the same legacy project id (identity is derived from the
  directory/VCS), so they also share one `always` scope. That is pre-existing, but multi-folder makes it easier
  to hit.

### Path handling

UNC and drive-letter forms, mixed separators, case-insensitive comparison and trailing-slash trimming are all
handled in `packages/util/src/path.ts` and `FSUtil.windowsPath`. Junctions and symlinks are **not** canonicalised
on the session side (see R-1 above). Network paths are accepted at the schema level (`AbsolutePath` is a plain
branded string; absoluteness is validated only inside `ProjectV2.resolveRoot`).

### Confirmed findings

| ID | Severity | Finding | Evidence |
| --- | --- | --- | --- |
| **F-1** | High | No product path writes more than one root: creation uses `roots: []` or `roots: [dir]`, and `projectV2.update` is only ever called with `name`/`isPinned` | `sidebar.tsx:249,268,316–320,346–355` |
| **F-2** | High | `Session.move` bypasses root containment, so a conversation can be moved outside its project's roots while keeping `projectV2ID` | `core/src/session/move.ts:44,87` vs `core/src/session.ts:319` |
| **F-3** | High | Root containment is lexical against a non-canonical session directory (inverse of the canonicalised roots) — the R-1 class at the project layer | `core/src/session.ts:284–303`, `util/src/fs-util.ts` `resolve`, `util/src/path.ts` |
| **F-4** | Medium | `projectV2.update` may remove a root (or clear `defaultRoot`) with no reconciliation: existing sessions may then sit outside every root, and "New conversation" falls back to the server's `process.cwd()` | `core/src/project-v2.ts` `update`, `server/src/handlers/session.ts:106–110`, `sidebar-state.ts:77–82` |
| **F-5** | Medium | Client duplicate-folder detection is raw string equality while the server canonicalises, and two projects may share a directory — duplicate entries and ambiguous ownership follow | `sidebar.tsx:305`, `project-v2.test.ts:3` |
| **F-6** | Medium | The only project-editing surface is keyed by a directory and writes the **legacy** project row, so V2 metadata (description, instructions, pinned, colour, roots) is not editable there; the entry point is hidden entirely when `defaultRoot` is null | `settings/surface.tsx:150`, `settings/workspaces/project-model.ts:41–60`, `sidebar.tsx:340–343,483–490` |
| **F-7** | Medium | No backfill from `project` to `project_v2`: on an existing database every prior conversation appears under "Unassigned" | migrations above; `sidebar.tsx:117–160`; `project-v2.test.ts:14–15` |
| **F-8** | Low | Roots have no health state (missing/inaccessible/unmounted), and archive/restore never revalidates them | `project-v2.ts` `archive`/`restore`; `project-folder-missing.tsx` (single directory only) |

No production code was changed for any of these. F-1…F-5 are the implementation targets of WP-17A.02–17A.05;
F-6 is WP-17A.03; F-7 is a migration decision; F-8 is a small addition to the model.

---

## 8. Implementation-gap matrix

| Area | Existing implementation | Missing behaviour | Security impact | Files involved | Recommendation |
| --- | --- | --- | --- | --- | --- |
| **Edit Project UI** | Settings → Project → General (name, icon, colour, auto-accept, startup) — `PARTIALLY IMPLEMENTED` | Folder rows, Add/Remove, primary marker, Save/Cancel, remove-association | None by itself; today it edits the wrong model (F-6) | `app/src/settings/workspaces/project.tsx`, `project-model.ts`, `project.css` | Extend this screen with a folder section bound to `projectV2` |
| **Folder picker** | `openDirectoryPickerDialog({ multiple })` → Electron `multiSelections` — `IMPLEMENTED` | Wiring into the project form; per-root validation feedback | None | `desktop/src/main/files/index.ts`, `desktop/src/renderer/platform/files.ts`, `app/src/workspaces/selection/picker.tsx` | Reuse unchanged |
| **Data model** | `project_v2.roots` + `default_root`, validated/deduped — `PARTIALLY IMPLEMENTED` | Per-root health/label; explicit "primary" semantics beyond `defaultRoot` | Medium (F-3, F-8) | `schema/src/project-v2.ts`, `core/src/project-v2*/**` | Additive fields only; no rewrite |
| **Persistence** | SQLite JSON array + nullable default, migrations applied — `PARTIALLY IMPLEMENTED` | No legacy backfill; no upgrade path from single-root rows | Medium (F-7) | `core/src/database/migration/*`, `core/src/project-v2/sql.ts` | One additive migration after the decision on backfill |
| **Primary folder** | `defaultRoot` required ∈ `roots`, nullable, returned by API — `PARTIALLY IMPLEMENTED` | No UI to choose or change it; null default silently uses `process.cwd()` | Medium (F-4) | `core/src/project-v2.ts`, `app/src/project-first/sidebar-state.ts` | Make the rule explicit and enforced on every conversation-creating path |
| **Sessions** | `project_v2_id` + create/setProjectV2 containment — `PARTIALLY IMPLEMENTED` | `move` bypass; no re-check on root edits; no root choice at creation | High (F-2, F-4) | `core/src/session.ts`, `core/src/session/move.ts`, `server/src/handlers/session.ts` | One shared containment helper used by create, move, update |
| **File tools** | `FileAccess` internal = session dir ∪ legacy project dir — `GAP` | Roots are not internal; cross-root needs an `external_directory` approval per path | High (F-3, R-1) | `core/src/file-access.ts`, `core/src/tool/plugin/{read,write,edit,patch}.ts` | Extend the internal set to the session's project roots, canonicalised |
| **Workspace search** | `glob`/`grep` rooted at the session directory — `GAP` | Searching other roots | Medium | `core/src/tool/plugin/{glob,grep}.ts` | Same internal set; keep results labelled per root |
| **Terminal** | `shell` cwd = session directory; outside dirs need approval — `GAP` | Choosing another root as cwd | Medium | `core/src/tool/plugin/shell.ts` | Accept a root-relative `workdir` only when it is inside the internal set |
| **Git** | Legacy `Project.resolve` — one repository per identity — `PARTIALLY IMPLEMENTED` | Per-root repository awareness | Medium | `core/src/project.ts`, `core/src/git.ts` | Out of scope for the first delivery; record the limitation |
| **MCP** | Per-tool gate; cwd from the instance — `GAP` (inherits) | Roots in MCP cwd/scope | Low | `core/src/mcp/*`, `core/src/tool/mcp.ts` | No change until the internal set exists |
| **Permissions** | Path patterns + project-scoped saved approvals + `external_directory` — `GAP` | Roots not part of scope; removing a root revokes nothing | High | `core/src/permission.ts`, `core/src/permission/saved.ts`, `core/src/file-access.ts` | Scope to roots; invalidate on root removal |
| **Project isolation** | `projectV2At` on create/setProjectV2; legacy `project_id` on every session — `GAP` | Move bypass, duplicate folder/project, settings keyed by directory, ISO-3 still open | High | `core/src/session.ts`, `app/src/project-first/sidebar.tsx`, `app/src/settings/*` | Canonical identity + one enforcement point; do not claim isolation as a fix for ISO-3 |
| **Restart recovery** | `project_v2` and roots persist; test 18 covers reopen — `PARTIALLY IMPLEMENTED` | Missing-root state after restart; no repair flow | Low | `core/src/project-v2.ts`, `app/src/settings/workspaces/*` | Add read-only health to `Info`; no background watcher |

Status vocabulary used above is the brief's: IMPLEMENTED AND VERIFIED / PARTIALLY IMPLEMENTED / MISSING /
BLOCKED / NOT VERIFIED. Nothing is marked verified from a UI control alone; the only runtime evidence in this
audit is the 20-test service suite.

---

## 9. Gap list (12)

1. **G-1** (High) No UI writes a second root — creation is 0 or 1 root (F-1).
2. **G-2** (High) No primary-root selection after creation; a null default silently uses the server cwd (F-4).
3. **G-3** (Medium) No legacy→V2 backfill, so existing conversations land in "Unassigned" (F-7).
4. **G-4** (High) `Session.move` bypasses root containment (F-2).
5. **G-5** (High) Containment compares canonical roots to a non-canonical session directory (F-3 / R-1).
6. **G-6** (Medium) Root removal and `defaultRoot` clears are not reconciled with sessions (F-4).
7. **G-7** (Medium) Duplicate detection is client-side string equality; sharing a folder is allowed (F-5).
8. **G-8** (High) File tools, search, terminal and MCP know only one directory (F-3).
9. **G-9** (High) Permissions are not root-scoped and are not revoked when a root is removed.
10. **G-10** (Medium) The project settings surface is keyed by directory and edits the legacy model (F-6).
11. **G-11** (Low) No per-root health or repair for missing/inaccessible folders (F-8).
12. **G-12** (Medium) No tests at all for multi-root UI, persistence-through-UI, agent access or permission
    revocation; the only coverage is 20 service tests.

---

## 10. Reusable components (exact paths)

- Multi-root contract: `packages/schema/src/project-v2.ts` (`Info.roots`, `Info.defaultRoot`, `CreateInput`, `UpdateInput`).
- Root validation and dedupe: `packages/core/src/project-v2.ts` — `resolveRoot`, `validateRootsAndDefault`.
- Containment rule already written: `packages/core/src/session.ts` — `projectV2At`.
- Path comparison: `packages/util/src/path.ts` — `comparablePath`, `containsDirectory`, `sameDirectory`.
- Filesystem canonicalisation: `packages/util/src/fs-util.ts` — `resolve`, `contains`, `windowsPath`.
- Native picker with multi-select: `packages/desktop/src/main/files/index.ts`; platform bridge `packages/desktop/src/renderer/platform/files.ts`; app hook `packages/app/src/workspaces/selection/picker.tsx`.
- Settings layout primitives: `packages/app/src/settings/list.tsx`, `row.tsx`, plus `SettingsProjectGeneral` as the host screen.
- Project avatar/icon/colour: `packages/openbots/ui/src/project-avatar.tsx` (via `@openbots/ui/project-avatar`).
- Missing-folder banner pattern: `packages/app/src/settings/workspaces/project-folder-missing.tsx`.
- Sidebar grouping and `session.list({ projectV2 })`: `packages/app/src/project-first/sidebar.tsx`, `packages/core/src/session/store.ts`.
- Service test harness for the V2 model: `packages/core/test/project-v2.test.ts` (20 tests, green).

---

## 11. What this audit did not verify

1. No Electron or dev-server run, so no statement about how any of this renders, focuses or themes in the real app.
2. No migration was executed; the backfill claim rests on the migration sources and test 14/15.
3. No UNC share, junction, symlink or network path was exercised; F-3 is derived from code, not from a probe.
4. No measurement of the 133 pre-existing modified/untracked paths beyond `git status`.
5. The 20 green tests cover the service only — not the sidebar, not the settings screen, not session creation.
6. ISO-3 and R-1 are recorded as **open dependencies**, not as resolved by anything here.

---

## 12. Final audit report

- **STATUS: COMPLETE**
- **CURRENT MULTI-FOLDER SUPPORT: PARTIAL** — model, API, persistence, primary-root validation and session containment exist; no UI, no tool/agent access, no permission scoping.
- **EDIT PROJECT UI: PARTIAL** — a project settings screen exists, but not the folder-oriented dialog described in the brief, and it writes the legacy model.
- **FOLDER PICKER: IMPLEMENTED** (multi-select capable, unwired for project roots).
- **PERSISTENCE: PARTIAL** (V2 roots persist; no legacy backfill).
- **PRIMARY FOLDER: SUPPORTED** (`defaultRoot` validated ∈ `roots`, nullable) with no UI to set it.
- **MULTI-FOLDER AGENT ACCESS: NOT SUPPORTED** — every tool resolves one `Location.directory`; other roots require `external_directory` approval.
- **PROJECT ISOLATION: GAP FOUND** — F-1…F-8; ISO-3 and R-1 remain open upstream.
- **SECURITY DEPENDENCIES:** ISO-3 / D-WP17-7 (BLOCKED, upstream); R-1 / D-WP17-1 (open) now applies at the project-root layer too; permission scoping is not root-aware.
- **SOURCE FILES REVIEWED: 39** (33 read in detail, 6 via targeted grep) across `schema`, `core`, `protocol`, `server`, `client`, `app`, `desktop`, `util`.
- **IMPLEMENTATION GAPS: 12** (G-1…G-12).
- **DOCUMENTS CREATED:** `doc/fix/evidence/WP-17A-01-AUDIT.md`, `doc/fix/planning/WP-17A-PLAN.md`.
- **TIMELINE UPDATED: YES** — WP-17A row, summary note, next-eligible entry and a verification row; WP-01…WP-26 statuses untouched.
- **NEXT ELIGIBLE STEP:** WP-17A.02 (data model and persistence), after the three decisions in
  [WP-17A-PLAN.md](../planning/WP-17A-PLAN.md) §6.
