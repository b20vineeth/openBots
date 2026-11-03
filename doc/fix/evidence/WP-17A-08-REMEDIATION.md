# WP-17A.08 — Findings Remediation & Final Closure

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD:** `main` @ `2c90427`
**Mode:** evidence-driven, bounded remediation. One production defect fixed; three security findings
kept blocked rather than waived.
**Platform:** Windows 11 Home `10.0.26300`, Bun `1.4.4`, Electron `44.9.1`, 15.7 GB RAM.

**Status: PARTIAL. Release remains NOT READY.** F6-1 (Edit project rendered nothing) is fixed and verified in
the real application, including Save, Cancel, Remove, dark theme and restart. F5-1/R-1, F5-2/ISO-3 and F-2/G-4
are unresolved security findings that require architectural decisions this package may not take.

---

## 1. Prerequisite

[WP-17A-07-RELEASE-READINESS.md](./WP-17A-07-RELEASE-READINESS.md) reported **NOT READY** with four blocking
findings (F6-1, F5-2/ISO-3, F5-1/R-1, F-2/G-4) and four verification gaps. That decision is confirmed, not
re-audited.

## 2. Repository state on entry

- Clean of this package's edits; the tree still carried the WP-17A.02–17A.07 changes plus an unrelated
  `@openbots` → `@openbots` rename sweep in `package.json`, `bun.lock` and the publish scripts (another actor).
  Nothing was reset, stashed, cleaned, committed, pushed or switched.
- Focused baseline re-run in 17A.07: 114 pass / 0 fail; core, app and server typechecks clean; root lint 0 errors.

## 3. Remediation register

| ID | Severity | Area | Root cause | Location | Reproduction | Required fix | Regression test | Dependency | Status |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **F6-1** | High | UI / runtime | The settings project gate matched the route directory against stored project rows with strict `===`. The project row handed the route `D:\…\fixtures\backend` while the stored row is `D:/…/fixtures/backend`, so `targetProject()` was `undefined` and the project branch rendered nothing — no error, no fallback. | `packages/app/src/settings/shell.tsx` `project()` (inside `SettingsScreen`), gate at `settings/shell.tsx:204–205` | Launch the app, project row → **Edit project**: `.settings-screen` mounts with zero children | Compare with the repo's canonical directory comparison (`sameDirectory`) instead of string equality | `packages/app/src/settings/servers/inventory.test.ts` — 5 new cases (identical, backslash, case + trailing separator, sibling/parent, empty); the file's 3 pre-existing cases are kept | none | **FIXED / VERIFIED** |
| **F5-2 / ISO-3** | High | Security | No caller-to-project identity exists; the middleware resolves a session from the route id alone | `packages/server/src/middleware/session-location.ts:25–26` | Known foreign session UUID is served | Caller identity → authorized project scope, enforced before `instances.provide` | needs an authorization fixture once the identity exists | **D-WP17-7** (blocked) | **BLOCKED** |
| **F5-1 / R-1** | High | Security | Containment is a lexical string comparison on the resolved path; no canonical target check | `packages/core/src/file-access.ts:108–112`, `packages/core/src/project-roots.ts:38–41` | Junction inside an authorized folder is internal and readable (17A.05 test 18) | Canonical containment with an explicit TOCTOU decision | extend `file-access-escape` + the security suite | **D-WP17-1** | **BLOCKED** |
| **F-2 / G-4** | High | Security / integrity | `Session.move` resolves the destination directory and its *legacy* project, but never checks the session's `projectV2ID` roots; afterwards the new directory is the session's internal boundary | `packages/core/src/session/move.ts:74–90` | Move a session to a directory outside its project's roots; it keeps `projectV2ID` and gains that directory as internal | Root check **or** an explicit re-home flow — a product decision, because move is the documented missing-location recovery | `packages/core/test/session-move.test.ts` (new case) | needs a decision like **D-WP17A-3** | **BLOCKED** |
| N-1 | Medium | Runtime | Native picker + dialog actions never exercised | `packages/desktop/src/main/files/index.ts:32` | — | — | — | — | **RESOLVED for dialog actions; native picker NOT VERIFIED** |
| N-2 | Medium | Runtime | No provider in the disposable profile | — | — | configure a provider | — | — | **NOT VERIFIED** |
| N-3 | Medium | Performance | No 4 GB hardware | — | — | representative hardware | — | — | **NOT VERIFIED** |
| N-4 | Medium | Security | MCP servers receive one directory and sit outside the folder boundary | `core/src/mcp/client.ts:221,268` | — | scoped-exposure decision | — | product decision | **BLOCKED** |
| F5-4 / W-1, F5-5 / W-2, S-1 / B-4 | High / Medium | Security | Pre-existing WP-17 defects, untouched | `shell.ts` approvals, `util/error-summary.ts:26` | 17A.07 §5 | WP-17 remediation | — | WP-17 | **OPEN (out of scope)** |

## 4. Fix applied — F6-1

**Files changed**

| Path | Change |
| --- | --- |
| `packages/app/src/settings/shell.tsx` | `project()` now resolves the legacy project with `matchSettingsProject(...)` on both the tracked list and the sync cache, instead of `item.worktree === directory` |
| `packages/app/src/settings/servers/inventory.ts` | new `matchSettingsProject()` using `sameDirectory` (separator, trailing-slash and Windows-case folding) |
| `packages/app/src/settings/servers/inventory.test.ts` | **extended** — 5 focused cases appended below the existing ones; the diff is additive (1 import line + 1 describe block), the 3 pre-existing cases are unchanged |

No change to `ProjectSettings`, the folder model/view, the API, the schema or any security control. The screen
still resolves its `ProjectV2` record by directory exactly as WP-17A.03 built it; only the gate that previously
returned nothing now finds the row.

**Before / after**

| Action | Before | After |
| --- | --- | --- |
| Project row → Edit project | empty `.settings-screen`, no console or main-process error | project settings with **Source folders**, 3 rows, one `Primary` badge, `Make primary`, `Add folder`, `Cancel`, `Save` |

## 5. Real application verification (after the fix)

Rebuilt the desktop bundle (`bunx electron-vite build`, exit 0), launched the same disposable profile
(`openbots_DESKTOP_TEST_ROOT`, isolated sidecar, debug port 9333) and drove the real window over CDP. Your own
dev instance was left running.

| Check | Result | Evidence |
| --- | --- | --- |
| Edit project renders | **PASS** | 3 rows, 1 `Primary`, `Save`/`Cancel` disabled until dirty, no error |
| Save | **PASS** | renamed to `WP17A06 Fixture Renamed`; `GET /api/project-v2` returned the new name, roots untouched |
| Cancel | **PASS** | typed `Should Discard`, pressed Cancel; persisted name stayed `WP17A06 Fixture Renamed` |
| Remove folder | **PASS** | draft went 3 → 2 rows and the count read `2 folders`; Save persisted `[backend, database]`, `defaultRoot` unchanged |
| Physical folder survives | **PASS** | `fixtures\frontend\src\app.tsx` still present after the association was removed |
| Dark theme | **PASS** | emulated `prefers-color-scheme: dark`, 2 rows, 1 primary, panel background `rgb(16, 17, 24)` |
| Restart persistence | **PASS** | same `prj_186639c4a00106JrSj3l9RPIpB`, name `WP17A06 Fixture Renamed`, roots `[backend, database]`, primary `backend` |
| Conversations preserved | **PASS** | both session ids still present, both with `location.directory` = backend |
| Single project entry | **PASS** | exactly one sidebar entry |
| Native folder picker | **NOT VERIFIED** | needs an operator or a supported automation seam; unchanged from 17A.06 |
| Agent `grep` / `read` in a live conversation | **NOT VERIFIED** | no provider configured; tool-level evidence is 17A.04/17A.05 |

![Edit project, light](wp17a08/01-edit-project-light.png)

![Edit project, dark](wp17a08/02-edit-project-dark.png)

![Edit project reopened after quit and relaunch on the same profile](wp17a08/03-after-restart.png)

## 6. Verification commands

| Check | Command | Result |
| --- | --- | --- |
| New matcher | `cd packages/app && bun test --conditions=solid --preload ../openbots/ui/test/solid-jsx.ts --preload ./happydom.ts ./src/settings/servers/inventory.test.ts` | **8 pass / 0 fail**, 14 assertions (5 new + the 3 pre-existing) |
| Settings suite | `bun test … ./src/settings` | **86 pass / 1 fail** — the known pre-existing `theme.test.ts` provider failure (81 → 86 because `inventory.test.ts` grew from 3 to 8 cases) |
| Edit-project view | `bun test --conditions=browser … ./test-browser/project-folders-view.test.tsx` | **9 pass / 0 fail** |
| App typecheck | `cd packages/app && bun run typecheck` | **0 errors**, 1,640 files |
| Changed-file lint | `bunx oxlint src/settings/shell.tsx src/settings/servers/inventory.ts src/settings/servers/inventory.test.ts` | **0 errors**, 5 warnings (repo-wide spacing class) |
| Desktop build | `cd packages/desktop && bunx electron-vite build` | **exit 0** |
| Core suites (unchanged by this fix) | re-run in 17A.07 | **80 pass / 0 fail** |

No full-repository suite, no migration, no dependency, no git write command.

## 7. Remaining blockers

1. **F5-2 / ISO-3 (High)** — blocks release; needs caller-to-project identity (D-WP17-7). Multi-folder grouping
   must not be described as isolation until then.
2. **F5-1 / R-1 (High)** — junction escape inside any authorized folder, including every associated folder;
   needs the canonical-containment decision (D-WP17-1).
3. **F-2 / G-4 (High)** — `Session.move` can place a session outside its project roots. A hard refusal would
   break the documented missing-location recovery flow, so this needs an explicit product decision
   (refuse vs. re-home) before code.
4. **N-1 native picker, N-2 agent runtime, N-3 4 GB, N-4 MCP boundary** — verification/decision gaps.
5. **F5-4/F5-5 (W-1/W-2), S-1 (B-4)** — pre-existing WP-17 defects.

## 8. Final status

- Remediation of **F6-1: PASS**, verified in the real Electron app end to end.
- Security findings **not** downgraded and **not** claimed resolved.
- **WP-17A.08: PARTIAL.** WP-17A stays **IN PROGRESS**; the WP-17A.07 release decision remains **NOT READY**.
