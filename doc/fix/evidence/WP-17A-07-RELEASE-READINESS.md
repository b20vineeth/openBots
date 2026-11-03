# WP-17A.07 — Final Consolidated Audit & Release Readiness

**Repository:** `D:\app\proj\openbots-dev`
**Date:** 2026-10-29
**Branch / HEAD:** `main` @ `2c90427`
**Mode:** read-only audit and release gate. No production file, schema, migration, dependency or permission
changed; no fix implemented.
**Platform of the runtime evidence reviewed:** Windows 11 Home `10.0.26300`, Bun `1.4.4`, Electron `44.9.1`,
15.7 GB RAM.

**AUDIT STATUS: COMPLETE — RELEASE DECISION: NOT READY.**

Three mandatory blockers fail or remain unverified: the Edit-project surface does not render at runtime
(**F6-1**), filesystem containment is lexical (**F5-1 / R-1**), and cross-project session ownership is absent
(**F5-2 / ISO-3**). A fourth, `Session.move` outside project roots (**F-2 / G-4**), is confirmed against current
source and was never picked up by a later phase. Nothing was waived, and no WP-17 finding is closed here.

---

## 1. Evidence chain, as verified

| Phase | Claimed status | Audit finding | Independent check |
| --- | --- | --- | --- |
| 17A.01 audit | COMPLETE | Sound: findings F-1…F-8/G-1…G-12 match the code seen here | `project-roots.ts`, `file-access.ts`, `move.ts`, `session-location.ts` still behave as described |
| 17A.02 data model | COMPLETE | Holds: duplicates rejected, removal guarded, no schema change | `packages/core/src/project-v2.ts`; suite re-run green |
| 17A.03 Edit-project UI | COMPLETE (impl), Electron NOT VERIFIED | UI exists and is tested; runtime never verified — and 17A.06 later showed it is **unreachable** (F6-1) | `packages/app/src/settings/workspaces/project-folders*.ts(x)`; 20 + 9 tests re-run green |
| 17A.04 tool access | PARTIAL | Holds for supported paths; F4-1 containment blocked, MCP not extended, runtime not verified | `project-roots.ts`, `file-access.ts`, `search-targets.ts`, `glob/grep/read/shell` |
| 17A.05 security regression | PARTIAL | Matrix and H5-1 fix hold; F5-1/F5-2 remain open | 20-test security suite re-run green; findings still reproduce in source |
| 17A.06 Electron acceptance | PARTIAL | Runtime evidence is real but narrow; Edit project empty, agent path, picker, 4 GB unverified | Screenshots and logs under `doc/fix/evidence/wp17a06/`; source gate confirmed at `settings/shell.tsx:204–205` |

No report is missing. Every "NOT VERIFIED" in the chain is still NOT VERIFIED; none of them was later closed.

---

## 2. Focused verification re-run (this audit)

| Check | Command | Result |
| --- | --- | --- |
| Core model, persistence, folder and security suites | `cd packages/core && bun test ./test/project-v2.test.ts ./test/project-v2-roots.test.ts ./test/project-folders.test.ts ./test/project-folders-security.test.ts` | **80 pass / 0 fail / 0 skip**, 220 assertions, 2.82 s, exit 0 |
| Edit-project model | `cd packages/app && bun test --conditions=solid --preload ../openbots/ui/test/solid-jsx.ts --preload ./happydom.ts ./src/settings/workspaces/project-folders.test.ts` | **20 pass / 0 fail**, 65 assertions, exit 0 |
| Edit-project view | `cd packages/app && bun test --conditions=browser --preload ../openbots/ui/test/solid-jsx.ts --preload ./happydom.ts ./test-browser/project-folders-view.test.tsx` | **9 pass / 0 fail**, 30 assertions, exit 0 |
| Server isolation baseline | `cd packages/server && bun test ./test/isolation.test.ts` | **5 pass / 0 fail**, 36 assertions — pins placement, **not** ownership |
| Typecheck | `cd packages/{core,app,server} && bun run typecheck` | **0 errors** — 1,703 / 1,640 / 1,323 files |
| Lint | `bun run lint` (root) | **0 errors**, 1,910 warnings (pre-existing baseline) |

**Focused tests: 114 passed / 0 failed / 0 skipped.** The 5 isolation tests passing is *not* evidence of project
ownership: two of them assert that a session ID resolves across locations ("a session keeps the placement it was
created with, whatever location asks"), which is ISO-3 by design.

---

## 3. Requirement coverage

| # | Requirement | Status | Source | Tests / evidence |
| --- | --- | --- | --- | --- |
| 1 | One project, multiple source folders | **PASS** | `packages/schema/src/project-v2.ts`; `packages/core/src/project-v2.ts` (`roots`, `defaultRoot`) | `project-v2.test.ts`, `project-v2-roots.test.ts`; 3 roots rendered in the real app |
| 2 | Existing Edit Project dialog reused | **FAIL (runtime)** | `packages/app/src/settings/workspaces/project.tsx` renders `<ProjectFoldersView>`; entry at `project-first/sidebar.tsx:340–344` | Component tests pass; **F6-1** leaves the surface empty in the app |
| 3 | Add Folder works | **NOT VERIFIED (runtime)** | `project-folders.ts` `add`, `project.tsx` → `useDirectoryPicker` | Model/view tests green; native dialog not automatable, surface unreachable |
| 4 | Remove Folder, never deletes files | **PASS (impl)** / runtime NOT VERIFIED | `project-folders.ts` `remove` (draft only, primary guarded); `core/src/project-v2.ts` removal guard | `project-v2-roots.test.ts` tests 5–7; view test "only additional folders can be removed" |
| 5 | Save persists | **PASS (contract)** / runtime NOT VERIFIED | `project-folders.ts:214` `projectV2.update`; API measured in 17A.06 | Model test "save sends … adopts canonical response"; `PATCH` 200 in 3–7 ms |
| 6 | Cancel discards | **PASS (impl)** / runtime NOT VERIFIED | `project-folders.ts` `reset` | Model test "cancel restores name and folders"; view test Save/Cancel disabled until dirty |
| 7 | Primary folder well-defined | **PASS** | `defaultRoot ∈ roots` in `core/src/project-v2.ts`; `Primary` badge + `Make primary` | Tests 1, 2, 8; runtime `defaultRoot` = backend before and after restart |
| 8 | Associations survive restart | **PASS** | SQLite `project_v2.roots`/`default_root` | 17A.02 test 12 (reopen); **real relaunch** in 17A.06 kept all three |
| 9 | Project IDs stable | **PASS** | `update` patches the same row | Tests 2, 10; runtime id unchanged |
| 10 | Conversations/sessions intact | **PASS** | Sessions key on `project_v2_id`; no rewrite on folder edits | 17A.06: two conversations, same ids and directory after restart |
| 11 | Agent search across authorized folders | **PASS (tool)** / runtime NOT VERIFIED | `tool/search-targets.ts`, `glob.ts:72–105`, `grep.ts:92–110` (`scope: "project"`) | 28-test folder suite (project-wide search, labels, dedupe, limit, foreign root refused) |
| 12 | Agent reads across authorized folders | **PASS (tool)** / runtime NOT VERIFIED | `file-access.ts` `resolve(context)`; `read.ts` instruction walk bounded at `target.root` | Folder suite tests 4, 7, 25; `file-access`/`tool-read` suites |
| 13 | Terminal respects folder authorization | **PASS (tool, cwd)** | `shell.ts` resolves `cwd` and parsed `cd` via `FileAccess` | Test 26; **limitation**: an approved shell is not confined (F5-4 / W-1) |
| 14 | Git selects the correct repository | **NOT VERIFIED / N/A** | No git tool exists; `shell` runs where told (`F4-4`) | Nothing to verify; no inference, no auto-commit |
| 15 | Subagents preserve project scope | **PASS** | `core/src/session.ts:313–320` inherits `projectV2ID`, rejects a different one | Folder suite test 13 |
| 16 | MCP permissions not expanded | **PASS (unchanged)** | `core/src/mcp/client.ts:221,268` — one `roots/list` entry | No MCP change in any phase; isolation limitation F5-3 open |
| 17 | Light and dark themes | **PASS (shell)** / dialog NOT VERIFIED | Semantic tokens in `project.css`; app follows `prefers-color-scheme` | Both shells captured in 17A.06; dialog never rendered |
| 18 | Single-folder projects compatible | **PASS** | `roots: [dir]` is the one-element case; legacy row still derived | `project-v2.test.ts` legacy/duplicate/folderless cases; runtime legacy Default Project loaded |

---

## 4. Acceptance matrix

| Area | Status | Evidence | Remaining issue |
| --- | --- | --- | --- |
| Data model | **PASS** | 80 core tests, `project-v2.ts` | none |
| Persistence | **PASS** | reopen test + real relaunch | none |
| Edit Project UI | **FAIL** | F6-1 blank surface; 29 component tests | surface unreachable in the app |
| Primary folder | **PASS** | `defaultRoot ∈ roots`, badge, Make primary | not seen at runtime |
| Project identity | **PASS** | id unchanged across edits and restart | none |
| Conversation integrity | **PASS** | two conversations preserved | none |
| Multi-folder search | **PASS (tool)** | 28-test suite | agent path not driven |
| Multi-folder read | **PASS (tool)** | folder suite + file-access | agent path not driven |
| Terminal context | **PASS (cwd)** | test 26 | approved shell reach (W-1) |
| Git selection | **NOT VERIFIED** | no git tool | requirement has no implementation |
| Subagent isolation | **PASS** | `session.ts:313–320`, test 13 | none |
| MCP isolation | **NOT VERIFIED (limitation)** | single root, unchanged | F5-3 |
| Project ownership | **BLOCKED** | ISO-3 open | cross-project session access |
| Symlink/junction containment | **FAIL** | lexical `FSUtil.contains`; test 18 | R-1 open |
| Permission revocation | **PASS** | H5-1 fix, test 13, live re-read | none |
| Electron runtime | **PASS (launch)** / UI FAIL | 17A.06, real screenshots | F6-1 |
| Light/dark themes | **PASS (shell)** | two captures | dialog not rendered |
| 4 GB performance | **NOT VERIFIED** | 15.7 GB host, 946 MB tree | no representative hardware |

---

## 5. Security closure review

WP-17A's tests exercise boundaries; they do **not** close WP-17 findings, and no closure evidence exists for any
of them.

| Finding | Severity | Location | Evidence | Mitigation now | To close |
| --- | --- | --- | --- | --- | --- |
| **F5-1 / R-1 / D-WP17-1** — lexical symlink/junction containment | High | `packages/core/src/file-access.ts:108–112` (`FSUtil.contains` on the resolved string); `project-roots.ts:38–41` same comparison | 17A.05 test 18: a junction inside an authorized folder is internal and readable; `file-access-escape.test.ts` skips POSIX links on Windows | none — classification unchanged | canonical target containment + TOCTOU decision; own remediation package |
| **F5-2 / ISO-3 / B-3** — no caller-to-project ownership | High | `packages/server/src/middleware/session-location.ts:25–26` (`sessionInfo(sessions, route.params.sessionID)` → `instances.provide(session)`) | WP-17 code review §B-3; ISO-3 remediation left BLOCKED on D-WP17-7; isolation suite **pins** the behaviour | none | caller identity → project scope check at the shared middleware |
| **F-2 / G-4** — `Session.move` bypasses root containment | High | `packages/core/src/session/move.ts:74–90` (stat, `projects.resolve(directory)`, no `projectV2` root check) | 17A.01 F-2; deferred by 17A.02 to 17A.04, which did not implement it | none | validate the destination against the session's project roots, or make it an explicit re-home flow |
| **F5-4 / W-1** — approved shell not confined to its cwd | High (pre-existing) | `packages/core/src/tool/plugin/shell.ts` | WP-17.03; unchanged | working-directory selection only | WP-17 |
| **F5-5 / W-2** — saved shell approvals keyed by command | Medium (pre-existing) | shell approval resources | WP-17.03; multi-folder did not amplify it | none | WP-17 |
| **F5-3 / F4-2** — MCP outside the enforceable boundary | Medium | `core/src/mcp/client.ts:221,268` | one `roots/list`, `cwd = location.directory` | not exposed to folders | follow-up decision |
| **F4-5 / F-1, C-1** — MCP tool responses, collisions | Medium | MCP tool registration | WP-17.04 | unchanged | WP-17 |
| **S-1 / B-4** — secret logging | Medium | `core/src/util/error-summary.ts:26` etc. | WP-17 code review | unchanged; 17A adds no logging of credentials | WP-17 |

**Denied-operation quality inside the new scope is good:** stale folder approval falls back to the external gate
(H5-1), removal revokes tool reach on the next call, denials were asserted to leave files byte-identical, and
subagents cannot widen scope. That does not offset an exploitable cross-project read or a filesystem escape, both
of which remain.

---

## 6. Runtime evidence audit

Real, from the running application (`doc/fix/evidence/WP-17A-06.md`, PNGs under `wp17a06/`): launch, project and
conversation rendering, quit/relaunch persistence, both shell themes, startup marks, memory, HTTP write latency,
clean shutdown. Not real: **native folder picker**, add/remove/save/cancel in the dialog, dialog themes, agent
tool execution, 4 GB behaviour. The component tests (29) are Solid/happydom tests, not Electron.

The empty settings surface is reproducible against current source: `settings/shell.tsx:204–205` renders the
project branch only when `targetServer()?.connection` exists, and `settings/servers/inventory.ts:44` withholds
`connection` while a contributed source is not `ready`. Whether the isolated dev sidecar is the sole trigger is a
hypothesis; the observed behaviour is an empty `.settings-screen` with no error message.

---

## 7. Compatibility and performance review

| Check | Result |
| --- | --- |
| Legacy single-folder projects load | **PASS** — `project-v2.test.ts` legacy cases; legacy `Default Project` loaded in the real app |
| Existing conversations accessible | **PASS** — same ids and directories after restart |
| Session directories not rewritten | **PASS** — no session write on folder edits |
| Project-first navigation unchanged | **PASS** — no sidebar redesign; one project entry |
| Duplicate project records | **NONE** — one entry, stable id |
| Background indexing introduced | **NONE** — no watcher, no index; folder set read per call |
| Folder list efficiency | **PASS** — one `projectV2.list` per load; project-wide search bounded by the existing limit and sequential per root |
| Search cancellation/limits | **PASS** — unchanged code path; limit shared across roots |
| 4 GB RAM acceptance | **NOT VERIFIED** — measured on a 15.7 GB machine (946 MB tree, 2.9 GB free); no representative hardware |

---

## 8. Release decision — **NOT READY**

Blocking items, in order:

| ID | Severity | Location | Reproduction / evidence | Recommended remediation | Owner |
| --- | --- | --- | --- | --- | --- |
| **F6-1** | High | `app/src/settings/shell.tsx:204–205`, `settings/servers/inventory.ts:44` | Project row → Edit project renders an empty `.settings-screen` with no error (17A.06) | Make the project view resolvable (or show a clear unavailable state) in the isolated/dev profile and re-verify the dialog end to end | WP-17A follow-up |
| **F5-2 / ISO-3** | High | `server/src/middleware/session-location.ts:25–26` | Known foreign session UUID remains reachable; ISO-3 remediation BLOCKED on D-WP17-7 | Caller-to-project identity, checked before `instances.provide` | WP-17 |
| **F5-1 / R-1** | High | `core/src/file-access.ts:108–112`, `core/src/project-roots.ts:38–41` | Junction inside an authorized folder is classified internal and readable (17A.05 test 18) | Canonical containment with a TOCTOU decision | WP-17 |
| **F-2 / G-4** | High | `core/src/session/move.ts:74–90` | A session can be moved outside its project's roots while keeping `projectV2ID`; its new directory then becomes its internal boundary | Root check on move, or an explicit re-home flow | WP-17A follow-up |
| N-1 | Medium | runtime verification | Native picker, add/remove/save/cancel and dialog themes never observed in the app | Packaged/managed-profile run | WP-17A.06 retest |
| N-2 | Medium | runtime verification | Agent `grep`/`read` path never driven (no provider in the disposable profile) | Configure a provider and drive one real conversation | WP-17A.06 retest |
| N-3 | Medium | runtime verification | 4 GB hardware never tested | Representative hardware | WP-17A.06 |
| N-4 | Medium | `core/src/mcp/client.ts:221,268` | MCP servers are outside the enforceable folder boundary | Decision on scoped MCP exposure | WP-17 |

Why not CONDITIONALLY READY: two blockers are security (exploitable cross-project access and a filesystem
escape), and one is a mandatory user-facing feature that does not render. Release policy cannot waive those.

---

## 9. Documents updated

- `doc/fix/evidence/WP-17A-07-RELEASE-READINESS.md` (this file)
- `doc/fix/planning/WP-17A-PLAN.md` — 17A.07 COMPLETE, release decision recorded, WP-17A IN PROGRESS
- `doc/fix/planning/MASTER-IMPLEMENTATION-TIMELINE.md` — WP-17A status, next action, verification row

WP-17.01–17.07 statuses are unchanged; no WP-17 finding is reclassified.
