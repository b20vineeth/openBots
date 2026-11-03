# WP-PROJECT-MULTIROOT-01 — Multi-Folder Project Workspace Integration

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD:** `main` @ `1cb79691e6316767140dafbb3130997dffcb7300` on entry; `de084eaa6f6de4f9c9c879da79de0087933bf0d2` at the end of the phase
**Mode:** Investigation + one bounded UI fix. No security boundary, agent tool, MCP or schema change.
**Platform:** Windows 11 Home `10.0.26300`, Bun `1.4.4`, package version `2.1.4`.

**IMPLEMENTATION: PARTIAL · MULTI-ROOT CORE: PRE-EXISTING AND VERIFIED · ONE UI GAP FIXED · MCP/BROWSER BLOCKED**

> Scope note: §2 of the task gates workspace and agent-execution changes on ISO-3. **ISO-3 is OPEN** (only Phase A, caller identity, is implemented — [WP-17-ISO3-02A-IMPLEMENTATION.md](./WP-17-ISO3-02A-IMPLEMENTATION.md)). Most of the multi-folder architecture this task asks for already exists and was verified; the one gap inside the dialog that was safe to change was a *restriction*, not a broadening. Everything that would widen filesystem or tool reach was left alone and is reported as blocked.

---

## 1. Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `1cb79691` on entry; `de084ea` (`chnages`, authored by the repository owner) at the end of the phase |
| Commit by another party | The repository owner committed **during** this phase, capturing this phase's eight edited paths together with the earlier WP-17/17A evidence, the decision register and planning updates. **This phase did not commit, push, reset or switch anything**; the commit is recorded here because the state it describes changed. The working tree and `de084ea` are identical for every path this phase edited, so the verification in §7 applies to the committed content unchanged |
| Working tree on entry | 66 dirty paths, all preserved |
| Paths this phase edited | 8 (§4). Several other dirty paths — `settings/servers/inventory*.ts`, `settings/shell.tsx`, `core/test/file-access-*.test.ts`, `core/test/project-folders.test.ts`, untracked `core/test/project-folders-security.test.ts` — were already modified and were read only or not touched at all |

## 2. Security prerequisite (§2) — checked first

| Item | Status | Evidence |
| --- | --- | --- |
| Request-scoped caller identity | **IMPLEMENTED (Phase A)** | [WP-17-ISO3-02A-IMPLEMENTATION.md](./WP-17-ISO3-02A-IMPLEMENTATION.md) |
| **Project authorization** | **NOT IMPLEMENTED** — Phase B never started | `server/src/middleware/session-location.ts` resolves a session without comparing it to the caller |
| **Session ownership** | **NOT ENFORCED** | same |
| Canonical folder containment | **FIXED** | `core/src/file-access.ts` classifies containment on the canonical target (R-1); must not be modified |
| Tool execution permissions | **ENFORCED** (pre-existing) | `FileAccess.resolve` + `Permission.assert` + external-directory approval |
| Existing multi-root implementation | **PRESENT** | `core/src/project-roots.ts`, `core/src/tool/search-targets.ts` |
| Permission revocation | **ENFORCED** | roots re-read per call (`ProjectRoots.forSession`); H5-1 re-resolution at approval time |

**Consequence, applied throughout:** ISO-3 is unresolved, so this phase changed **no** filesystem, agent tool, MCP or execution behaviour. The only behavioural change *narrows* what the UI will do (§6).

## 3. What already existed (verified, not assumed)

The brief assumes much of this is missing. It is not — it was delivered by WP-17A.02–17A.08 and is in the tree:

| Requirement | Implementation | Evidence |
| --- | --- | --- |
| One project identity, many roots | `project_v2.roots` (JSON array) + `default_root`, single row, stable id | `core/src/project-v2.ts` `create`/`update`; `project-v2/sql.ts` |
| Persistence across restart | roots and default survive a database reopen | `core/test/project-v2-roots.test.ts:279` (extended, §7) |
| Duplicate rejection | canonicalised then compared with `sameDirectory` | `project-v2.ts` `validateRootsAndDefault` |
| Ordering preserved | array order is the stored order; `roots` written as given | same |
| Primary folder validated and protected | `defaultRoot` must be one of `roots`; removal of the primary is refused in model **and** UI | `project-v2.ts`; `project-folders.ts` `remove`; `project-folders-view.tsx` |
| Removal never deletes files | `update` writes metadata only; no `rm`/`unlink` anywhere in the path | §7 test; `project-v2.ts` |
| Removal refused while conversations use it | refuses with *"Cannot remove source folder … N conversation(s) still use it"* | `project-v2.ts` `update` — **stricter than the brief asks**, see §8 |
| Central workspace resolver | `ProjectRoots.forSession` → owning project → ordered roots, fail-closed to empty | `core/src/project-roots.ts:56` |
| Resolver actually reused | consumed by `FileAccess`, `glob`, `grep`, `search-targets` — no per-tool folder logic | `file-access.ts:114,166`, `glob.ts:59`, `grep.ts:78`, `search-targets.ts:25` |
| Add Folder (native picker, multi-select, unsaved) | `useDirectoryPicker` → `add()` validates absolute + duplicate, appends to draft | `project-folders.ts` `add`; `sidebar.tsx` `handleAddFolder` |
| Edit Project layout | title, name field, Source Folders list, folder icon + name + full path, Primary badge with lock, Reveal, Remove, Add Folder, Cancel, Save | `project-folders-view.tsx`; `project-first/sidebar.tsx:770-860` |
| Context menu is already the simplified four | New Conversation, Edit Project, Pin/Unpin, Remove Project — Copy/Rename/Refresh/Reveal are gone | `sidebar.tsx:552-590`; pinned by `sidebar-state.test.ts` "specifies simplified project context menu actions" |
| Plus (+) creates a conversation | `onClick={() => void newConversation(project)}` | `sidebar.tsx` |

## 4. Files changed

| Path | Change |
| --- | --- |
| `packages/app/src/settings/workspaces/project-folders.ts` | **added** `revealable(directory, savedRoots)` — the single rule for whether a folder is part of the saved project |
| `packages/app/src/settings/workspaces/project-folders-view.tsx` | reveal button disabled with an explanatory label for a pending folder; the action itself refuses a non-revealable folder |
| `packages/app/src/settings/workspaces/project.tsx` | wires `canReveal` to the saved roots and adds the label |
| `packages/app/src/project-first/sidebar.tsx` | Edit Project dialog: reveal gated on saved roots, with the same message |
| `packages/app/src/runtime/i18n/en.ts` | `project.folders.revealUnsaved` |
| `packages/app/src/settings/workspaces/project-folders.test.ts` | helper test (saved vs pending, path spelling) |
| `packages/app/test-browser/project-folders-view.test.tsx` | pending row cannot reveal; saved row can; labels fixture completed |
| `packages/core/test/project-v2-roots.test.ts` | test 12 extended to three roots + reopen + removal leaving the directory intact |

No production file in `core`, `server`, `protocol`, `schema`, `desktop` or `plugin-browser` was modified. No schema or migration change. No dependency change.

## 5. Workspace resolution

```text
sessionID ──► session row ──► projectV2ID ──► project row ──► roots[] (stored order)
                  │                              │
                  │                              └─► folderOf(folders, target)  most-specific match
                  └─► location.directory = the one cwd (unchanged, never rewritten)

FileAccess / glob / grep / search-targets ──► ProjectRoots.forSession ──► same resolver
```

Two properties worth stating: the root set comes from **stored state only**, so no request, tool argument or model answer can add a folder; and the resolver **fails closed** to an empty set when the project row is missing.

## 6. The gap that was fixed: revealing an unsaved folder

**Before:** both Edit Project surfaces revealed any row in the draft. A folder just picked but not yet saved is a local path choice, not a project association, and §7 of the brief requires saving first. The renderer asked the Electron bridge to reveal a directory that no stored state contained.

**After:** `revealable(directory, savedRoots)` decides, per row. A pending row shows a disabled Reveal whose label reads *"Save changes before revealing this folder."*, and the click handler refuses it too — the affordance and the action agree, so a programmatic or assistive click cannot slip past the disabled attribute (the test asserts exactly this).

This **narrows** behaviour only. It grants no access, removes no data and changes no stored state.

**Still open (§7 of the brief):** `desktop/src/main/files/index.ts:121` `revealPath` validates that the target *exists*, not that the project owns it. Making the main process check project associations would require a server round-trip from the IPC handler and is not a UI change; it is recorded as a finding, not silently claimed as done. The renderer is the only caller and is itself credentialed, so this is a defence-in-depth gap rather than a new exposure.

## 7. Verification

| Check | Command | Result |
| --- | --- | --- |
| Core multi-root suites | `cd packages/core && bun test ./test/{project-v2,project-v2-roots,project-folders,project-folders-security,file-access,tool-search}.test.ts` | **105 pass / 0 fail**, 304 assertions (6.8 s) |
| Folder model + sidebar menu | `cd packages/app && bun test --conditions=solid --preload … ./src/settings/workspaces/project-folders.test.ts ./src/project-first/sidebar-state.test.ts` | **44 pass / 0 fail** |
| Edit Project view | `bun test --conditions=browser --preload … ./test-browser/project-folders-view.test.tsx` | **10 pass / 0 fail** |
| Core typecheck | `cd packages/core && bun run typecheck` | no errors in **1,703 files** |
| Core tsc | `bun run typecheck:tsc` | **exit 0** |
| App typecheck | `cd packages/app && bun run typecheck` | no errors in **1,640 files** |
| Lint | `bunx oxlint` over the 8 changed files | **0 errors**; warnings are the pre-existing `require-readable-spacing` class (82 in `sidebar.tsx`, none on lines this phase added) |

**Not run:** no Electron or TUI launch, no renderer screenshot, no packaging, no drive-letter or missing-directory runtime probe, no macOS run. Nothing above is claimed for a command that was not executed.

### Scenarios covered by the run

- Three associated roots (one primary) are persisted, survive a database reopen in stored order, and removing the third one leaves **the directory itself untouched on disk**.
- Duplicate, relative, non-absolute and out-of-roots primary selections are rejected without changing the row; a primary folder cannot be removed; a folder still used by conversations cannot be removed.
- Adding a folder grants **no** filesystem permission (test 11), and a folder removed from the project is no longer reachable (revocation).
- Search reaches every authorized root, labels the originating root, dedupes nested folders via `ProjectRoots.outermost`, and requires external approval for an explicit outside path; symlink/junction containment is classified canonically.
- A folder that is not saved cannot be revealed, from either surface.

## 8. Consumer coverage matrix

| Consumer | Multi-root supported | Verified | Blocker / finding |
| --- | --- | --- | --- |
| Project persistence | **Yes** | **Pass** | — |
| Conversation ownership | **Yes** | **Pass** | one `projectV2ID` per project; sessions keep their own `location.directory`, so no duplicate session per folder and no silent cwd switch |
| File explorer | **No** | **Not implemented** | **No file-explorer surface exists** in the app (`packages/app/src` has none). Per §11 this is a separate UI dependency, not something to bolt on here |
| File search | **Yes** | **Pass** | `search-targets.ts` + `ProjectRoots.outermost`; ignore rules and limits preserved |
| Agent file read | **Yes** | **Pass** | `FileAccess.resolve` over `location.directory` ∪ project roots |
| Agent file write | **Yes** | **Pass** | same resolver; mutation approvals re-resolve at approval time (H5-1) |
| Terminal | **Yes, with caveat** | **Pass** | cwd is validated and `authorizeExternal` runs for cwd and parsed `cd` targets; once approved the process is not confined (**W-1**, pre-existing, out of scope) |
| MCP | **No** | **Blocked** | `core/src/mcp/client.ts:221` advertises exactly one root (`location.directory`). **N-4 / F5-3** plus the ISO-3 gate — not touched |
| Subagents | **Yes** | **Pass** | child inherits the parent's `projectV2ID`; a differing explicit id is rejected (`session.ts:313-320`) |
| Browser / automation file upload | **No** | **Blocked** | `plugin-browser/src/tools.ts:27` resolves `action.paths` against `ctx.location.directory` only, so a file in a secondary root cannot be uploaded. Fixing it widens tool file reach — refused under the ISO-3 gate |
| Reveal Location | **Yes (saved roots)** | **Pass** | UI now requires the folder to be saved; the main-process bridge still validates existence only (§6) |

**No consumer is reported PASS without a test behind it**, and MCP / browser / explorer are explicitly not marked supported.

## 9. Gaps and blockers

1. **File explorer does not exist.** §11's multi-root tree is unimplemented; the brief instructs reporting this rather than building an unrelated large UI.
2. **MCP advertises one root (N-4 / F5-3).** Requires the MCP boundary decision and the ISO-3 enforcement, neither of which exists.
3. **Browser file upload is single-root.** Reads through `location.directory` only.
4. **ISO-3 still open.** Project authorization and session ownership are unenforced, so a caller holding the owner credential can still reach any project; multi-root folder authorization is *not* a substitute for that boundary.
5. **`revealPath` does not verify project ownership** (§6).
6. **Runtime UI behaviour is not verified** — no Electron launch, no light/dark screenshot, no long-path or missing-directory probe on this pass. The earlier WP-17A.08 run verified the Edit Project dialog in the real app; this phase's change is covered by the view test only.
7. **Duplicate dialog implementations.** `settings/workspaces/project.tsx` and `project-first/sidebar.tsx` each render an Edit Project folder list. Both were updated here; unifying them would be a refactor outside this package.

## 10. Final report

```text
================================================================================
WP-PROJECT-MULTIROOT-01 — IMPLEMENTATION REPORT
================================================================================
IMPLEMENTATION:            PARTIAL (one bounded UI gap fixed; core verified)
EDIT PROJECT UI:           PASS (verified by test; runtime NOT VERIFIED this run)
ADD FOLDER:                PASS (native picker, absolute + duplicate validation, unsaved draft)
REVEAL LOCATION:           PASS (saved roots only; main-process ownership check still absent)
REMOVE ASSOCIATION:        PASS (metadata only; primary and in-use folders protected)
MULTI-ROOT PERSISTENCE:    PASS (three roots survive reopen, stored order)
PROJECT ID STABILITY:      PASS (single row, id never rewritten)
CONVERSATION OWNERSHIP:    PASS (one projectV2ID; cwd never silently switched)
WORKSPACE RESOLUTION:      PASS (ProjectRoots.forSession, stored-state only, fail-closed)
FILE EXPLORER:             NOT IMPLEMENTED (no such surface exists)
FILE SEARCH:               PASS (all roots, labelled, deduped, bounded)
AGENT MULTI-ROOT ACCESS:   PASS (read + write through FileAccess)
FILE WRITE SECURITY:       PASS (canonical containment + approval; W-2/W-1 pre-existing)
TERMINAL ROOT SELECTION:   PASS with caveat (cwd validated; post-approval reach is W-1)
MCP MULTI-ROOT SUPPORT:    BLOCKED (one root advertised; N-4/F5-3 + ISO-3 gate)
SUBAGENT ROOT INHERITANCE: PASS (parent projectV2ID enforced)
LIGHT/DARK THEMES:         NOT VERIFIED this run (no runtime capture; prior WP-17A.08 evidence)
SECURITY VERIFICATION:     PASS for folder boundaries; BLOCKED for cross-project isolation (ISO-3)
FOCUSED TESTS:             159 passed / 0 failed / 0 skipped
TYPECHECK:                 PASS (core 1,703 files; app 1,640 files; tsc -b exit 0)
FILES CHANGED:             packages/app/src/settings/workspaces/project-folders.ts
                           packages/app/src/settings/workspaces/project-folders-view.tsx
                           packages/app/src/settings/workspaces/project.tsx
                           packages/app/src/project-first/sidebar.tsx
                           packages/app/src/runtime/i18n/en.ts
                           packages/app/src/settings/workspaces/project-folders.test.ts
                           packages/app/test-browser/project-folders-view.test.tsx
                           packages/core/test/project-v2-roots.test.ts
                           doc/fix/evidence/WP-PROJECT-MULTIROOT-01-IMPLEMENTATION.md (new)
REMAINING BLOCKERS:        file explorer absent; MCP single-root (N-4/F5-3);
                           browser upload single-root; ISO-3 project authorization open;
                           revealPath has no project-ownership check
================================================================================
```

**Three statements this report will not soften:**

1. **Most of this brief was already built.** The honest deliverable is verification plus one restriction, not a second implementation of the folder model.
2. **Multi-root folder authorization is not project isolation.** A caller who reaches another project's session still reaches its folders; syntax-level containment is fine, the caller-to-project boundary is not.
3. **Three consumers remain single-root by design or by blocker** — explorer (absent), MCP (blocked), browser upload (blocked). None is marked PASS.

**STOP.** No unrelated work package was started.
