# WP-17A — Multi-Folder Project Support (implementation plan)

**Repository:** `D:\app\proj\opencode-dev`
**Date:** 2026-10-29
**Branch / HEAD at authoring:** `main` / `2e70336` (working tree dirty with 133 pre-existing paths, all preserved)
**Mode:** WP-17A.01 was a read-only audit plus planning; **WP-17A.02 implemented the data-model and persistence
portion** ([WP-17A-02.md](../evidence/WP-17A-02.md)), **WP-17A.03 implemented the Edit-project folder UI**
([WP-17A-03.md](../evidence/WP-17A-03.md)) and **WP-17A.04 implemented multi-folder tool access for the supported
paths, PARTIAL on the symlink-containment criterion** ([WP-17A-04.md](../evidence/WP-17A-04.md)).
WP-17A.05–WP-17A.06 are authorised by this document and implement nothing yet. No phase changes the execution engine, the
cancellation path, the authentication model or a security control.
**Audit:** [WP-17A-01-AUDIT.md](../evidence/WP-17A-01-AUDIT.md)

**Package status:** **WP-17A.01 COMPLETE** · **WP-17A.02 COMPLETE** · **WP-17A.03 COMPLETE (implementation; Electron
runtime NOT VERIFIED)** · **WP-17A.04 PARTIAL (supported paths pass; symlink containment BLOCKED on R-1, runtime
NOT VERIFIED)** · **WP-17A.05–WP-17A.06 PENDING** · **WP-17A overall: IN PROGRESS**
**Evidence:** [WP-17A-01-AUDIT.md](../evidence/WP-17A-01-AUDIT.md), [WP-17A-02.md](../evidence/WP-17A-02.md),
[WP-17A-03.md](../evidence/WP-17A-03.md), [WP-17A-04.md](../evidence/WP-17A-04.md)

This package is a **rider on WP-17**, inserted between WP-17 and WP-18. It renumbers nothing: WP-18 … WP-26
keep their identifiers and their statuses, and WP-17.01–17.07 are untouched.

---

## 1. Problem statement

The product already *stores* multi-folder projects and never lets anyone *create or edit* one. The audit found
the model split across two layers:

- `ProjectV2` — `roots[]`, `defaultRoot`, description, instructions, pin, colour, archive — with HTTP API,
  client types, sidebar grouping, one containment check on session create, and 20 green service tests.
- legacy `Project` — one canonical directory per project id — used by `Location`, `FileAccess`, permissions,
  shell, search, git, worktrees and the only project-editing screen.

So "add a second source folder" currently means: call an API no UI calls, into a model no tool reads. WP-17A
closes that gap in five small steps, without a second execution engine and without widening a security
boundary by accident.

**Non-goals for the whole package:** replacing either project model; new execution or cancellation semantics;
background filesystem watchers; horizontal tabs, a right sidebar or a new search surface; multi-root git
worktree management; any change to ISO-3's authorization model.

---

## 2. Target behaviour

A project has one or more source folders, one of which is the **primary** folder.

1. `Edit project` shows the project name, the source-folder rows, a primary marker, `Add folder`,
   `Remove` per additional row, and explicit `Save`/`Cancel`.
2. `Add folder` opens the existing native picker (single selection per invocation; multi-select allowed in one
   invocation) and appends rows with the full absolute path available in a tooltip and on the row.
3. Duplicates are rejected client-side **and** server-side, using the canonical comparison the service already
   has (`sameDirectory`), not string equality.
4. `Save` writes name + roots + default root in one `projectV2.update`; `Cancel` discards the draft and issues
   no request. Removal never touches disk.
5. Root associations survive restart and are visible after reload.
6. Adding a folder never moves, re-assigns or hides existing conversations. A conversation keeps its own
   working directory; the project gains a folder, not a rewrite.
7. New conversations created from a multi-root project choose a folder when the project has more than one, and
   use the primary folder otherwise.
8. Tools may read/write/search/execute inside **any** root of the conversation's own project, and nowhere else
   without the existing `external_directory` approval.
9. Removing a root is refused while conversations still live in it, or is explicitly confirmed and leaves those
   conversations marked "outside project roots" — decision **D-WP17A-3**.
10. Light and dark themes both render the new rows through semantic theme tokens.

---

## 3. Current state in one table

| Capability | State today | Evidence |
| --- | --- | --- |
| `roots` in the record | Exists, validated, deduped, persisted | `schema/src/project-v2.ts`, `core/src/project-v2.ts`, `project-v2.test.ts` (20 pass) |
| `defaultRoot` | Exists, must be a member of `roots`, nullable | same |
| HTTP API | `projectV2.create/list/get/update/archive/restore` | `protocol/src/groups/project.ts:31–70`, `server/src/handlers/project.ts:31–46` |
| UI writing roots | Only at creation, always 0 or 1 | `app/src/project-first/sidebar.tsx:249,316–320` |
| UI editing roots | None | `app/src/settings/workspaces/project.tsx` (no folder rows) |
| Primary-folder UI | None | same |
| Session containment | On create and `setProjectV2` only; lexical | `core/src/session.ts:284–303,505–513` |
| Session move | No containment | `core/src/session/move.ts:44,87` |
| Tool/file/search/terminal access | One directory | `core/src/file-access.ts:80–105`, `tool/plugin/{glob,grep,shell}.ts` |
| Permission scope | Path patterns + legacy project id | `core/src/permission.ts`, `permission/saved.ts` |

---

## 4. Phases

Each phase lists scope, files, dependencies, security requirements, acceptance criteria, focused test plan,
complexity and explicit out-of-scope items. Estimates are engineering effort on this host, not calendar.

### WP-17A.02 — Data model and persistence — **COMPLETE (2026-10-29)**

**Delivered** ([WP-17A-02.md](../evidence/WP-17A-02.md)):

1. **Duplicate rejection.** `validateRootsAndDefault` now fails with `ProjectV2.ValidationError` (`field: "roots"`, `Duplicate source folder: <path>`) instead of silently dropping a repeated entry — for `create` and `update` alike.
2. **Root-removal reconciliation.** `update` refuses to remove a root while any session of that project still resolves inside it (`Cannot remove source folder '<path>': N conversation(s) still use it`), checked before any write, so a refused edit leaves the row and every session untouched. Refuse-by-default is the recommended side of **D-WP17A-3**; there is no force path.
3. **12 focused tests** in `packages/core/test/project-v2-roots.test.ts` (43 assertions): ordering, duplicate rejection, unused-root removal with the directory and a file inside it intact, in-use removal refusal with zero side effects, sibling-prefix precision, invalid primary rejection, archive/restore, legacy single-root metadata, no implicit permission, and persistence across a database reopen.
4. **Reused, not rebuilt:** the multi-root contract, canonicalisation, `defaultRoot` membership, SQLite persistence and the `projectV2.*` API all existed. No schema, migration, protocol, handler or generated client changed.

**Deferred, with reasons (recorded in the evidence §11):**

1. **Per-root health** (`Info.rootStatus`) — a display concern WP-17A.03 consumes; adding it here would force protocol and generated-client churn before the screen exists. Moved to WP-17A.03.
2. **`Session.move` containment** (audit G-4/F-2) — `session.move` is an explicit user recovery flow (composer missing-location action, workspace menu) that may legitimately target a directory outside the current roots. Constraining it is a behaviour decision for **WP-17A.04**, not a persistence fix.
3. **Legacy backfill** (F-7/G-3) — **D-WP17A-2** is still unrecorded, so no migration was written; existing conversations remain "Unassigned".

**Remaining acceptance for the phase as originally scoped.** (a) missing roots are still accepted without creation or failure (existing test 20); (b) all 20 pre-existing service tests pass unchanged alongside the 12 new ones (**32 pass, 0 fail**); (c) `bun check` clean over 1,698 files and `tsc -b` exit 0; (d) lint clean on the changed files.

**Out of scope.** Per-root git/repository identity; root labels; any UI; any permission change; automatic migration of session `directory` values; canonical (symlink-resolving) containment — **R-1 / D-WP17-1** still owns that, and the new guard is lexical like the rest of the file layer.

---

### WP-17A.03 — Edit Project UI — **COMPLETE (2026-10-29, implementation)**

**Delivered** ([WP-17A-03.md](../evidence/WP-17A-03.md)): a `Source folders` section inside the existing
`SettingsProjectGeneral` screen, driven by a new draft model (`settings/workspaces/project-folders.ts`) and view
(`project-folders-view.tsx`). Rows show the folder name, the full path (secondary monospace line + tooltip) and a
`Primary` badge; `Add folder` uses the existing `useDirectoryPicker` (native on the desktop renderer); `Make
primary` re-points `defaultRoot`; additional rows have `Remove`. Save issues one `projectV2.update` for
name + `roots` + `defaultRoot`, adopts the canonical response, mirrors the name onto the legacy `project` row and
never closes the dialog on failure; Cancel restores the saved draft and issues no request. Duplicates (separators,
trailing slashes, Windows case/UNC) and relative paths are rejected before anything is added; the primary row
cannot be removed; an unlinked workspace is read-only. **29 focused tests** (20 model under `--conditions=solid`,
9 view under `--conditions=browser`), `bun check` clean over 1,640 files, `tsc -b` exit 0, 0 lint errors. **Not
verified:** Electron runtime, native picker interaction, light/dark rendering, and restart persistence (no
reachable server in this environment; see WP-17A-03 §9). Deferred: per-root `rootStatus` health (**A3-2**), focus
return after removal (**A3-3**), a “move those conversations” affordance for the refuse-removal message (**A3-5**).
**D-WP17A-1 is applied only halfway** (**A3-1**): the screen resolves the record that owns the opened directory
(primary or additional root) and keeps the legacy row derived, but routing by `projectV2.id` — needed to reach a
folderless project — is still open.

**Scope (as originally written).** The screen the brief describes, built on the screen that exists:

1. Extend `SettingsProjectGeneral` with a **Source folders** section: one row per root showing the folder name, the full absolute path (tooltip + secondary line), a `Primary` badge, and a `Remove` action for non-primary rows.
2. `Add folder` uses `useDirectoryPicker` → `openDirectoryPickerDialog({ multiple: true })`, appends every returned path, and validates immediately (absolute, not duplicate by canonical comparison, not the primary).
3. `Set as primary` moves the primary marker; the previous primary becomes an ordinary root.
4. Replace per-field autosave for the project identity/roots group with an explicit **Save** / **Cancel** pair for that group only, leaving the icon/colour/auto-accept/startup rows on their current behaviour so nothing unrelated changes meaning.
5. Show the `ProjectFolderMissing` pattern per missing root rather than only for the single workspace directory.
6. Keyboard and screen-reader support: rows are list items with an accessible name; `Remove` and `Set as primary` are buttons with labels; focus returns to the row after removal; the section is reachable with Tab only.
7. Light and dark themes via semantic tokens only (no raw `theme.hue`, no borrowed feedback tokens for form state).

**Exact expected files.** `packages/app/src/settings/workspaces/project.tsx`, a new `project-folders.tsx` beside it (rows + section), `packages/app/src/settings/workspaces/project-model.ts` (draft state, save/cancel, canonical duplicate check), `project.css`, `packages/app/src/settings/workspaces/projects.tsx` or `project-row.tsx` only if the entry point must carry a project id, `packages/app/src/runtime/i18n/en.ts` plus the other locale files only through the project's existing translation convention, `packages/app/src/project-first/sidebar.tsx` for the `openProjectSettings` key change.

**Dependencies.** WP-17A.02 (health field, containment semantics, update contract). Decision **D-WP17A-1** (settings identity: key the surface by `projectV2.id` instead of `defaultRoot`).

**Security requirements.** The screen renders paths as text (`<bdi dir="auto">`, monospace, no HTML injection); Save sends ids and paths only; `Remove` never calls a filesystem API; Cancel must issue no request at all (asserted); duplicate detection must mirror the server's canonical comparison, not `===`.

**Acceptance criteria.** (a) Add → Save persists two or more roots and the primary, visible after reload; (b) Cancel leaves the server row byte-identical; (c) duplicate/relative/primary-locked removals are blocked with inline messages; (d) removing a non-primary root never deletes files (verified against a temp tree); (e) both themes render rows, badges and buttons; (f) no horizontal tabs, no new search field, no right panel; (g) `bun run typecheck` in `app` clean.

**Focused tests.** New `packages/app/test-browser/project-folders.test.tsx` with the existing preload setup (`solid-jsx.ts` + `happydom.ts`): add one/two folders, duplicate rejection (case/trailing-slash variants), cancel-discards, save payload shape, primary switching, remove non-primary, empty state, missing-root banner, theme class assertions, keyboard focus return, accessible names. Run with `bun test --conditions=browser --preload ../openbots/ui/test/solid-jsx.ts --preload ./happydom.ts ./test-browser/project-folders.test.tsx`.

**Complexity.** M (2–3 d).

**Out of scope.** A new global "project settings" route; drag-and-drop folders; per-root descriptions; any change to the sidebar's create flow beyond the settings key; any redesign of the settings shell.

---

### WP-17A.04 — Agent and tool integration — **PARTIAL (2026-10-29)**

**Delivered** ([WP-17A-04.md](../evidence/WP-17A-04.md)): one shared, stored-state-only folder context
(`core/src/project-roots.ts`: session row → project row → `folders[{directory, primary}]`, most-specific owner,
fail-closed) and one enforcement point (`FileAccess.resolve(input, context)` marks a target inside an associated
folder with `root` + a folder-scoped `writeApproval`, while `authorizeMutation` keeps mutations two-gated).
`glob`/`grep` gained an optional `scope: "location" | "project"` (default unchanged, explicit `path` always wins,
overlapping roots searched once, per-folder attribution from location-relative paths); `read` bounds AGENTS.md
discovery at the owning folder; `shell` resolves its `cwd` and every parsed `cd` through the same boundary; the
model gets one compact `<project_folders>` block only when a project has more than one folder. **28 focused tests**
over the real tool runtime (SQLite project + session rows, real ripgrep, real writes), plus related suites green
(155 pass/2 pre-existing skips; 56 pass/63 pre-existing skips; 264 pass; 255 pass), `bun check` clean over 1,702
files, `tsc -b` exit 0, 0 lint errors. **PARTIAL, not COMPLETE:** SYMLINK/JUNCTION CONTAINMENT is **BLOCKED on
R-1 / D-WP17-1** (lexical classification, pinned by test 15) and server/Electron runtime is **NOT VERIFIED**
(WP-17A.06). MCP folder exposure deliberately **not extended** (`core/src/mcp/client.ts:221,268` still advertises
one directory) — follow-up **F4-2**. No git tool exists, so repository selection stays “the workdir you name”
(**F4-4**).

**Scope (as originally written).** Let a conversation use **all** roots of its own project, and nothing more:

1. Introduce one project-root resolver (service, not a helper per tool) that returns the canonical internal directory set for the session: `location.directory` ∪ `location.project.directory` ∪ the session project's `roots`.
2. `FileAccess.resolve` classifies a target as internal when it is inside that set; everything else keeps the existing `external_directory` approval path unchanged.
3. `glob`/`grep` may target a root explicitly; results stay labelled with the directory they came from so two roots never look like one tree.
4. `shell` accepts a working directory that is inside the set; outside behaviour is unchanged (approval-or-deny, zero processes on denial).
5. MCP inherits the same set for its cwd/scope; no new MCP permission semantics.
6. Git operations stay on the legacy project; when a root is a separate repository, the tool must report that honestly instead of pretending one repository spans both.
7. Subagents inherit the parent's set and cannot widen it.

**Exact expected files.** `packages/core/src/file-access.ts`, a small `packages/core/src/project-roots.ts` (or an added method on `ProjectV2.Service`), `packages/core/src/tool/plugin/{read,write,edit,patch,glob,grep,shell}.ts`, `packages/core/src/tool/mcp.ts` / `core/src/mcp/*` only for cwd, `packages/core/src/tool/plugin/subagent.ts` only if inheritance needs an assertion.

**Dependencies.** WP-17A.02 (canonical containment), **R-1 / D-WP17-1** must have an answer before this phase can claim a boundary verdict.

**Security requirements.** Denied paths still produce **zero** side effects (WP-17.02/17.03 properties must stay green). No absolute path escapes the set without approval. No root is trusted from the request — the set is derived from the stored session and stored project row. Symlink/junction handling must be the same on both sides of the comparison. No permission rule is auto-granted when a root is added.

**Acceptance criteria.** (a) reading/writing/searching/executing in a second root succeeds without approval; (b) the same operations outside every root still require `external_directory` and still produce no side effect when denied; (c) a subagent cannot reach a root its parent project does not have; (d) removing a root makes that directory external again on the next request; (e) the existing security suites (`core/test/file-access-escape.test.ts`, `shell-authorization.test.ts`, `permission-*.test.ts`) stay green.

**Focused tests.** Extend `packages/core/test/file-access-escape.test.ts` and add `packages/core/test/project-roots.test.ts`: internal/external classification across two roots, sibling-prefix confusion between roots, `..` traversal across roots, Windows drive/UNC forms, junction escape (temp fixture, no real user paths), denied-command zero-spawn, subagent narrowing, root-removal revocation. Run `cd packages/core && bun test test/file-access-escape.test.ts test/project-roots.test.ts test/shell-authorization.test.ts` plus `bun run typecheck`.

**Complexity.** L (3–5 d).

**Out of scope.** Multi-repository git UX; per-root permission grants UI; MCP servers bound to a specific root; changes to the external-approval UX; any new permission action.

---

### WP-17A.05 — Security regression

**Scope.** Pin the multi-folder boundaries as regression tests inside the existing WP-17 runner, with no new
runner and no new dependency:

1. Add a suite file set to `bun run test:security` (WP-17.06's registry) covering the new cases from 17A.02/17A.04.
2. Prove project isolation: a conversation in project A cannot reach project B's roots through any supported interface, and a forged `projectV2ID`/`location` in a request does not widen the internal set.
3. Prove canonical containment: symlink/junction escape **inside** a root (R-1) and a symlinked alias of a root are both classified correctly once D-WP17-1 is decided; until then, record the current behaviour as a documented finding rather than asserting a verdict.
4. Prove revocation: removing a root invalidates saved `external_directory` grants that covered it.
5. Prove no unauthorized side effects: every denied mutation leaves the filesystem byte-identical (hash the temp tree before/after).
6. Record ISO-3 as an open upstream dependency in the suite's header — **do not** claim multi-folder isolation as a fix for it.

**Exact expected files.** `packages/core/test/project-roots-security.test.ts`, `package.json` root or the `test:security` suite registry file used by WP-17.06, `doc/fix/security/<head12>/` reports generated by the runner.

**Dependencies.** WP-17A.02, WP-17A.04, WP-17.06 runner, D-WP17-1.

**Security requirements.** Synthetic fixtures and temp directories only; no real credentials, no company systems, no destructive commands; zero-side-effect assertions for every denial; skips must carry reasons and may never be counted as PASS.

**Acceptance criteria.** (a) the new suite runs under `bun run test:security` and its counts appear in the JSON and Markdown reports; (b) every listed negative case is PASS, SKIPPED (documented reason) or NOT VERIFIED — never inferred; (c) the runner still exits nonzero on failure; (d) no credential or absolute user path appears in a report.

**Focused tests.** The suite itself plus a runner check: `bun run test:security` and the WP-17.06 runner unit tests (`packages/script/test/security-*.test.ts` or wherever they live) unchanged.

**Complexity.** M (2–3 d).

**Out of scope.** Fixing ISO-3; fixing R-1 in the legacy file layer; broad re-runs of the repository suite; performance benchmarking.

---

### WP-17A.06 — Electron runtime verification

**Scope.** Verify the real behaviour in the real Windows app, with evidence and honest gaps:

1. Launch the documented dev command, open `Edit project`, add a second folder through the native picker, save, reload, and confirm both roots persist and the primary is marked.
2. Remove a non-primary root and confirm the folder still exists on disk.
3. Cancel a draft and confirm nothing was saved.
4. Create a conversation from a second root, run a harmless agent action (list/read a file in that root), and confirm no approval prompt appears; then try a path outside every root and confirm the approval prompt **does** appear.
5. Confirm existing conversations are unchanged after adding a root (titles, ordering, working directory).
6. Check both themes, window resizing down to the supported minimum, keyboard-only operation, and that no horizontal tabs/search/right sidebar appeared.
7. Record memory before/after opening the screen and the number of requests per mount (no polling).

**Exact expected files.** None — evidence only: `doc/fix/evidence/WP-17A-06.md` plus screenshots under `doc/fix/evidence/wp-17a-06/`.

**Dependencies.** WP-17A.03, WP-17A.04, WP-17A.05; a working dev Electron host (this machine).

**Security requirements.** Use a scratch project and temp folders, no real credentials; do not weaken any sandbox, context isolation or permission setting to make the flow work; capture only redacted screenshots.

**Acceptance criteria.** Every step above is PASS, FAIL or NOT VERIFIED with a reason; NOT VERIFIED is never counted as PASS; both themes evidenced; the folder on disk survived removal of the association; the outside-every-root attempt still prompts.

**Focused tests.** The runtime script above; no new automated suite beyond WP-17A.05.

**Complexity.** S–M (1–2 d).

**Out of scope.** Packaged/installer verification; macOS; 4 GB hardware claims (WP-05); any production change except defects found and separately authorised.

---

## 5. Ordering and gates

```
WP-17A.01 (audit, complete)
      │  decisions D-WP17A-1..3
      ▼
WP-17A.02 (model guard: duplicate rejection + in-use root removal) ← COMPLETE
      ▼
WP-17A.03 (Edit Project UI) ← COMPLETE   WP-17A.04 (agent/tool access) ← PARTIAL (F4-1, F4-2)
      └──────────────┬──────────────────────┘
                     ▼
              WP-17A.05 (security regression)
                     ▼
              WP-17A.06 (Electron verification)
```

WP-17A.03 and WP-17A.04 touch disjoint packages (`app` vs `core`) once 17A.02's contract exists; they may run
in either order or concurrently. 17A.05 needs both. 17A.06 needs 17A.05.

---

## 6. Decisions required before implementation

| ID | Decision | Why it blocks | Recommended option |
| --- | --- | --- | --- |
| **D-WP17A-1** | Is `projectV2.id` the identity of the Edit-project surface, or does it stay keyed by directory (and therefore stay unable to edit multi-root projects or folderless ones)? | F-6: the screen is keyed by `defaultRoot` and writes the legacy `project` row | **Decided 2026-10-29: key by `projectV2.id`; keep the legacy row derived.** WP-17A.03 applied the *writing* half — the screen resolves the `ProjectV2` record that owns the opened directory (any root) and mirrors the name onto the legacy row instead of treating it as the source of truth (**A3-1**). Re-keying the settings route by `projectV2.id` (so folderless projects are reachable) is still open |
| **D-WP17A-2** | Backfill existing legacy projects/sessions into `project_v2` on upgrade, or leave them "Unassigned" with explicit copy? | F-7: an existing database shows every conversation as unassigned | One V2 project per legacy project, idempotent, no session rewrite |
| **D-WP17A-3** | Removing a root that still holds conversations: refuse, or allow with an explicit force and mark those conversations outside the project? | F-4/G-6: today nothing reconciles the edit; WP-17A.02 shipped the **refuse** half, so the open question is only whether a force path is wanted | Refuse by default (shipped); add a force path only if the product needs it |

Two upstream dependencies are **not** decisions this package may take:

- **ISO-3 / D-WP17-7** (High, BLOCKED): the server has no caller-to-project identity. WP-17A must not describe multi-folder grouping as an isolation control.
- **R-1 / D-WP17-1** (open): lexical containment. It now applies at the project-root layer (F-3); WP-17A.04 cannot claim a boundary verdict without an answer, and WP-17A.05 must record the current behaviour as a finding rather than a PASS.

---

## 7. Risk register

| Risk | Likelihood | Impact | Mitigation |
| --- | --- | --- | --- |
| Widening the internal file set leaks access outside a project | Medium | High | One resolver, canonical comparison, WP-17A.05 zero-side-effect tests, existing suites kept green |
| Two project models drift further (settings vs sidebar) | High | Medium | D-WP17A-1; keep the legacy row derived, never a second source of truth for metadata |
| Root removal strands conversations | Medium | Medium | D-WP17A-3; refuse-by-default, `rootStatus` reporting |
| Backfill duplicates projects or re-assigns conversations | Medium | Medium | Idempotent migration keyed by directory, no session `directory` rewrite, dry-run count in evidence |
| UI grows into a new navigation surface | Low | Medium | Fixed scope: rows inside the existing settings screen; explicit "no tabs / no right panel" acceptance checks |
| Runtime verification blocked by the 133 dirty paths | Low | Low | Work only on the new files; record `git status` in evidence; no reset/stash/commit |

---

## 8. Test and evidence conventions

- Unit tests live beside the code they cover: `packages/core/test/*.test.ts` (Bun) and `packages/app/test-browser/*.test.tsx` (Solid + happydom preload), matching the WP-09.04/09.05 pattern.
- Security tests join the WP-17 runner (`bun run test:security`); no second runner, no new dependency.
- Every phase writes `doc/fix/evidence/WP-17A-0N.md` with: commands, counts (pass/fail/skip), files changed, measurements, defects found and **what was not verified**.
- The master timeline gains one row per phase as it lands; WP-17A is marked COMPLETE only when 17A.06 passes and no mandatory criterion is NOT VERIFIED.

---

## 9. Safety rules for every phase

- No second task/execution engine, no new polling, no background filesystem watcher.
- No change to execution, cancellation, approval or authentication semantics.
- No weakening of sandboxing, context isolation, containment or permission checks to make multi-folder work.
- No real credentials, no real company systems, no destructive command against a real tree.
- No new dependency without explicit approval; no `.changeset` files (this repository does not use Changesets).
- No commit, push, reset, stash, clean or branch switch. The 133 pre-existing dirty paths are preserved as-is.
- No full-repository test suite; only the focused suites named in each phase.
