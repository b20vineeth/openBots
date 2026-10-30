# WP-17A — Final Handover: Multi-Folder Project Support

**Repository:** `D:\app\proj\opencode-dev`
**Date:** 2026-10-29
**Branch / HEAD at handover:** `main` @ `2c90427` (`refactor: begin OpenTunnel removal and consolidate core workspace & task audit baselines`)
**Working tree:** 49 dirty paths on entry, none created by this phase and none reset, stashed, cleaned, committed,
pushed or switched. The phase's own output is this document plus bookkeeping in
[WP-17A-PLAN.md](../planning/WP-17A-PLAN.md) and
[MASTER-IMPLEMENTATION-TIMELINE.md](../planning/MASTER-IMPLEMENTATION-TIMELINE.md).
**Mode:** read-only review plus documentation. **No production file, schema, migration, test, dependency,
permission or decision was changed, and no suite was executed in this phase** — every test count below is the
one its owning phase recorded, re-read rather than re-run.
**Platform of the runtime evidence reviewed:** Windows 11 Home `10.0.26300`, Bun `1.4.4`, Electron `44.9.1`,
15.7 GB RAM.

**WP-17A OVERALL: IN PROGRESS — release decision NOT READY. 9 of 9 phases documented; 3 complete, 1 complete for
implementation, 4 PARTIAL, 1 audit closed as NOT READY.**

---

## 1. Executive summary

The feature exists end to end for one user's own repositories: a project keeps one identity and a primary folder,
can carry several source folders, and the agent can search and read across them under folder-scoped approvals.
The parts that make it *releasable* are not there:

1. **Ownership is unproven.** The HTTP surface has no caller-to-project identity, so a known foreign session ID is
   still served (`session-location.ts:25–26`). Folder grouping is a convenience, not an isolation boundary.
2. **Containment is lexical.** A junction or symlink inside any authorized folder — primary or associated — is
   classified internal and readable (`file-access.ts`, `project-roots.ts`).
3. **`Session.move` can leave the project.** A session moved outside its project's roots keeps `projectV2ID` and
   gains the destination as its internal boundary.

Everything else is verified: the data model, persistence across restart, stable IDs, conversation integrity,
Add/Remove/Save/Cancel in the real application, association removal without touching disk, single-folder
backward compatibility, and both themes. The one defect found in the real app during acceptance (**F6-1**: Edit
project rendered an empty settings surface) was fixed and re-verified (WP-17A.08).

The honest one-line verdict: **the UI and data model are ready; the security boundary is not, and release policy
cannot waive it.**

---

## 2. Document inventory

| Document | Present | Status recorded |
| --- | --- | --- |
| [WP-17A-01-AUDIT.md](./WP-17A-01-AUDIT.md) | yes | COMPLETE (audit, 20/0 `project-v2.test.ts`, F-1…F-8, G-1…G-12) |
| [WP-17A-02.md](./WP-17A-02.md) | yes | COMPLETE (data model + persistence) |
| [WP-17A-03.md](./WP-17A-03.md) | yes | COMPLETE (implementation), Electron runtime NOT VERIFIED at the time |
| [WP-17A-04.md](./WP-17A-04.md) | yes | PARTIAL (tool access; F4-1 blocked, runtime NOT VERIFIED) |
| [WP-17A-05.md](./WP-17A-05.md) | yes | PARTIAL (20-case security matrix; F5-1 FAIL, F5-2 BLOCKED) |
| [WP-17A-06.md](./WP-17A-06.md) | yes | PARTIAL (Electron run; F6-1 blank Edit project) |
| [WP-17A-07-RELEASE-READINESS.md](./WP-17A-07-RELEASE-READINESS.md) | yes | COMPLETE audit / **NOT READY** |
| [WP-17A-08-REMEDIATION.md](./WP-17A-08-REMEDIATION.md) | yes | PARTIAL (F6-1 fixed and verified) |
| [WP-17-CODE-REVIEW.md](./WP-17-CODE-REVIEW.md) | yes | upstream review; ISO-3, R-1, W-1/W-2, S-1 carried |
| [WP-17A-PLAN.md](../planning/WP-17A-PLAN.md) | yes | package plan and decision register |
| [MASTER-IMPLEMENTATION-TIMELINE.md](../planning/MASTER-IMPLEMENTATION-TIMELINE.md) | yes | WP-17A row, consolidated status, verification rows |

**No document is missing.** No phase was marked complete on the strength of a prompt: every status above names an
evidence file, and every PARTIAL names what is unverified.

---

## 3. Phase completion matrix

"Implementation" = code landed. "Tests" = focused suites green. "Runtime" = observed in the real Electron app.
"Security" = boundary verdict, not just a passing suite.

| Phase | Implementation | Tests | Runtime (Electron) | Security acceptance | Status |
| --- | --- | --- | --- | --- | --- |
| **17A.01** audit | n/a (read-only) | 20/0 service model | n/a | recorded ISO-3/R-1 as dependencies | **COMPLETE** |
| **17A.02** model + persistence | yes (`project-v2.ts` +34/−4) | 12 new + 32/0 with the pre-existing suite | n/a | no permission granted by association (asserted) | **COMPLETE** |
| **17A.03** Edit-project UI | yes (2 new components, 3 extended) | 20 model + 9 view | **not at the time** — surface unreachable (F6-1) | client validation not treated as a boundary | **COMPLETE (impl)** |
| **17A.04** agent/tool access | yes (`project-roots.ts`, `search-targets.ts`, prompt block) | 28 new + 155/56/264 related | **NOT VERIFIED** | F4-1 blocked on R-1 | **PARTIAL** |
| **17A.05** security regression | yes (`file-access.ts` +14/−9, H5-1) | 20 new (49 assertions) + 105/0 | n/a (tool-level) | F5-1 FAIL, F5-2 BLOCKED | **PARTIAL** |
| **17A.06** Electron acceptance | none | none new | identity, conversations, restart, themes **PASS**; Edit project **FAIL** | F5-1/F5-2 carried | **PARTIAL** |
| **17A.07** release audit | none (audit) | 114/0 re-run, 3 typechecks, lint | re-audited 17A.06 | **NOT READY** | **COMPLETE (audit)** |
| **17A.08** remediation | yes (`shell.tsx`, `inventory.ts`, 5 cases) | 8/0 file, 86/1 settings (1 pre-existing) | Save/Cancel/Remove/dark/restart **PASS** | findings not downgraded | **PARTIAL** |
| **17A.09** handover | none (documentation) | none executed | re-read only | statuses preserved | **COMPLETE** |

Aggregate focused evidence currently on record: **114 pass / 0 fail** (17A.07 re-run), **20 pass** security matrix,
**28 pass** tool suite, **8 pass** matcher file, three package typechecks at **0 errors**, root lint at **0 errors**
(1,910 pre-existing warnings).

### Files the package changed

| Path | Phase | Change |
| --- | --- | --- |
| `packages/core/src/project-v2.ts` | 02 | duplicate roots rejected; removal refused while a session resolves inside |
| `packages/core/test/project-v2-roots.test.ts` | 02 | 12 tests / 43 assertions (new) |
| `packages/app/src/settings/workspaces/project-folders.ts` | 03 | draft model (load/add/remove/make-primary/save/cancel) |
| `packages/app/src/settings/workspaces/project-folders-view.tsx` | 03 | the Source folders section |
| `packages/app/src/settings/workspaces/project.tsx`, `project-model.ts`, `project.css` | 03 | host screen, mirroring, styles |
| `packages/app/src/settings/workspaces/project-folders.test.ts` | 03 | 20 model tests |
| `packages/app/test-browser/project-folders-view.test.tsx` | 03 | 9 view tests |
| `packages/core/src/project-roots.ts` | 04 | stored-state-only folder context |
| `packages/core/src/tool/search-targets.ts` | 04 | folder search targets (labels, dedupe, limits) |
| `packages/core/src/session/runner/project-folders-prompt.ts` | 04 | compact `<project_folders>` block |
| `packages/core/test/project-folders.test.ts` | 04 | 28 tests over the real tool runtime |
| `packages/core/src/file-access.ts` | 05 | `authorizeMutation` re-resolves the folder at approval time (H5-1) |
| `packages/core/test/project-folders-security.test.ts` | 05 | 20-case security matrix |
| `packages/app/src/settings/shell.tsx` | 08 | project gate uses `matchSettingsProject` |
| `packages/app/src/settings/servers/inventory.ts` | 08 | `matchSettingsProject` via `sameDirectory` |
| `packages/app/src/settings/servers/inventory.test.ts` | 08 | 5 new cases (3 pre-existing kept) |

No schema change, no migration, no protocol change, no generated-client change, no dependency, no permission-rule
change, no MCP change and no execution-engine change across the whole package.

---

## 4. Verified feature contract

| # | Requirement | Verdict | Evidence |
| --- | --- | --- | --- |
| 1 | Multiple source folders under one project | **PASS** | `project_v2.roots`, three roots persisted and rendered in the real app (17A.02, 17A.06) |
| 2 | Stable project identity | **PASS** | `prj_186639c4a00106JrSj3l9RPIpB` unchanged across rename, folder edit and relaunch (17A.06, 17A.08) |
| 3 | Primary folder selection | **PASS** | `defaultRoot ∈ roots`; `Primary` badge and `Make primary`; primary stayed `backend` after restart (17A.02, 17A.08) |
| 4 | Add, Remove, Save, Cancel | **PASS** for Remove/Save/Cancel in the real app; **Add: draft state only, NOT VERIFIED at runtime** | 17A.08 Save renamed the project, Cancel discarded it, Remove took the draft 3 → 2; the Add path needs the native dialog |
| 5 | Persistent folder associations | **PASS** | re-open test (17A.02) and a real quit/relaunch (17A.06) |
| 6 | Existing conversations preserved | **PASS** | both session ids and their `location.directory` intact after folder edits and restart (17A.06, 17A.08) |
| 7 | Multi-folder agent search and read | **PASS at tool level; runtime NOT VERIFIED** | `scope: "project"`, per-root labels, dedupe, limits (17A.04); no provider in the disposable profile |
| 8 | Terminal and Git working directories | terminal **PASS (cwd gating)**; Git **NOT VERIFIED** | `shell` resolves cwd and every parsed `cd` through `FileAccess` (17A.04/17A.05); no git tool exists, so "repository = the workdir you name" |
| 9 | Folder authorization and project isolation | authorization **PASS**; project isolation **BLOCKED** | 20-case matrix incl. foreign folder, removed folder, traversal, zero-side-effect denials (17A.05); ISO-3 open |
| 10 | Safe removal without physical deletion | **PASS** | removal is association-only; `fixtures\frontend\src\app.tsx` still on disk after the association was removed (17A.08); in-use roots refused (17A.02) |
| 11 | Single-folder compatibility | **PASS** | one root is the one-element case; legacy rows and sessions untouched (17A.02 tests 14/15); legacy `Default Project` loaded in the app (17A.06) |
| 12 | Light and dark themes | **PASS** | shell captured in 17A.06; the Edit-project dialog captured in both themes in 17A.08 (`wp17a08/01`, `wp17a08/02`) |

---

## 5. Security acceptance status

**SECURITY ACCEPTANCE: BLOCKED.** No WP-17 finding is closed, reclassified or downgraded by this package.

| Finding | Severity | Location | Current evidence | Dependency |
| --- | --- | --- | --- | --- |
| **F5-2 / ISO-3** — no caller-to-project identity | High | `packages/server/src/middleware/session-location.ts:25–26` | A foreign session UUID is served; WP-17.FIX-ISO3 reproduced read/messages/inbox/`PATCH`/`DELETE` with one credential | **D-WP17-7** (not approved) |
| **F5-1 / R-1** — lexical containment | High | `packages/core/src/file-access.ts` (`FSUtil.contains`), `packages/core/src/project-roots.ts:38–41` | 17A.05 test 18: a junction inside an authorized folder is internal and readable | **D-WP17-1** (open) |
| **F-2 / G-4** — `Session.move` escapes project roots | High | `packages/core/src/session/move.ts:74–90` | Move resolves the destination and the *legacy* project, never `projectV2ID` roots | product decision (refuse vs. re-home) |
| **F5-3 / F4-2 / N-4** — MCP outside the boundary | Medium | `packages/core/src/mcp/client.ts:221,268` | One directory advertised; nothing widened by this package | scoped-exposure decision |
| **F5-4 / W-1** — approved shell not confined | High (pre-existing) | `packages/core/src/tool/plugin/shell.ts` | cwd selection only; an approved command can reach anywhere | WP-17 |
| **F5-5 / W-2** — saved approvals keyed by command | Medium (pre-existing) | shell approval resources | Unchanged by multi-folder | WP-17 |
| **S-1 / B-4** — provider text unredacted in logs | Medium (pre-existing) | `core/src/util/error-summary.ts:26` | This package adds no logging of credentials or paths | **D-WP17-6** |

What the package *did* prove inside its own scope: a removed folder stops authorizing on the next call (H5-1, fixed
in 17A.05), denied writes leave files byte-identical, a subagent cannot widen the project scope, a forged or
foreign project id is refused, and reading a folder association grants no permission by itself.

**Consequence for release:** two exploitable conditions (cross-project access, filesystem escape) remain, so
multi-folder support must not be described as a security boundary in release notes.

---

## 6. Electron verification status

**ELECTRON RUNTIME: PARTIAL.** Real runs only — no claim rests on a Solid/happydom test.

Verified in the real application (17A.06 and 17A.08, disposable profile, isolated sidecar, CDP-driven):

- one project entry for three roots; no duplicate projects;
- two conversations created through the project menu, same session ids and backend working directory;
- identical id, name, roots and primary after quit and relaunch;
- light and dark shells;
- **Edit project** renders three folder rows with one `Primary` badge (after F6-1 was fixed);
- Save persisted a rename; Cancel discarded one; Remove persisted `[backend, database]` with the primary unchanged;
- the removed folder's files were still on disk;
- dialog captured in both themes.

**NOT VERIFIED:** the native folder picker (needs an operator or a supported automation seam), the agent
`grep`/`read` path in a live conversation (no provider in the disposable profile), any git repository selection
(no git tool exists), and 4 GB hardware (host has 15.7 GB).

Measurements on record: entry → ready 51 ms, window 120 ms, renderer served 188 ms, bundle 215 ms, process tree
946 MB (Bun sidecar 302 MB), `PATCH /api/project-v2/:id` 3–7 ms.

---

## 7. Known limitations

1. **Folder grouping is not isolation.** Ownership is unenforced at the HTTP boundary until D-WP17-7 is decided.
2. **Links escape.** Without canonical containment a junction inside any authorized folder is readable.
3. **`Session.move` is unconstrained.** It is also the documented missing-location recovery, so tightening it is a
   product decision, not a patch.
4. **No git tool.** "Correct repository" means the working directory the command names; there is no repository
   selection surface and no auto-commit behaviour.
5. **Shell reach.** Working-directory selection is not a sandbox (W-1).
6. **MCP has one directory.** MCP servers are outside the folder boundary and deliberately not extended.
7. **No folder health state.** A missing or unmounted folder has no per-root UI state (`rootStatus` deferred).
8. **No legacy backfill.** Pre-existing conversations still appear under "Unassigned" until assigned (D-WP17A-2).
9. **Settings route is directory-keyed.** Folderless projects stay unreachable (route half of D-WP17A-1).
10. **Root removal force path.** In-use removal is refused; there is no explicit force (D-WP17A-3 force half).

---

## 8. Remaining risks

| Risk | Likelihood | Impact | Mitigation now |
| --- | --- | --- | --- |
| Release described as multi-tenant isolation | Medium | High | This handover and the timeline say it is not; F5-2 stays BLOCKED |
| Junction/symlink escape read by an agent | Medium | High | Recorded as **F5-1**; needs D-WP17-1 |
| A session relocated outside its project roots | Low (user/API action, no agent tool) | High | Recorded as **F-2/G-4**; needs a decision |
| A removed folder keeps authorizing a queued write | Low | High | **H5-1 fixed** in 17A.05: approval-time re-resolution, zero-side-effect assertion |
| Native picker or agent path regressions ship unseen | Medium | Medium | Flagged NOT VERIFIED; retest list in §10 |
| 4 GB target never measured | High | Medium | Recorded NOT VERIFIED; do not claim support |

---

## 9. Master timeline changes (WP-17A.09)

Documentation only; no WP identifier, status or decision was renumbered or reopened.

1. **§2 Summary** — the WP-17A paragraph now includes **17A.09 COMPLETE** with a link to this document.
2. **§2 Summary** — a new consolidated block, *WP-17A consolidated status (handover, WP-17A.09)*, with the scope
   sentence and a nine-row area table (data model, UI, agent access, authorization, ownership, containment,
   `Session.move`, runtime, release decision).
3. **§3 master table, WP-17A row** — status cell gains `17A.09 ✅ handover / release NOT READY`; the next-action
   cell records the handover and that no phase status was raised.
4. **§7.2 Next eligible tasks, item 5** — records the handover outcome and names **WP-15** as the next eligible
   bounded package.
5. **§8 Verification performed** — one new row for WP-17A.09 with the commands (git state, document reads) and the
   reconciled result.
6. **[WP-17A-PLAN.md](../planning/WP-17A-PLAN.md)** — new §4 subsection for 17A.09, the phase diagram extended with
   it, and the stale "83 pass" settings-suite figure corrected to the verified **86 pass / 1 pre-existing fail**.

WP-17.01–17.07 rows and every other package (WP-01 … WP-26) are untouched. WP-18 … WP-26 keep their identifiers.

---

## 10. Recommended next work package

**WP-15 — Removal, approvals and checkpoint safety.**

- **Why it is eligible:** WP-15 sits in Wave 0 of the timeline with **no decision gate**, its only prerequisite is
  WP-01 (complete), and it is PENDING with zero implementation. The other Wave-0 candidates either need a decision
  (WP-04 P2.05 thresholds, WP-17 B-3), are verification reruns rather than implementation (WP-09.06, WP-03
  closure), or are larger features (WP-12, WP-24, WP-25 Phase 1).
- **Why it is the right neighbour for this package:** WP-17A.02 changed exactly these paths — folder
  association removal, `projectV2.archive`/`restore`, and refusal while conversations still live inside a root.
  WP-15 is the regression suite for removal, archive/restore, orphaned sessions and the checkpoint flow, so it
  pins the behaviour WP-17A.02 introduced before anything else builds on it.
- **Objective:** a focused, temporary-fixture regression suite over workspace removal, project archive/restore,
  sessions orphaned by a removal, approval behaviour on the affected paths, and the checkpoint flow.
- **Dependencies:** WP-01 ✅; reuse the fixtures and harness patterns from `project-v2-roots.test.ts`,
  `project-folders-security.test.ts` and the WP-17 runner rather than inventing a new one.
- **Recommended first action:** enumerate the real removal / archive / restore / checkpoint entry points in
  `packages/core` and `packages/app`, then write the first honest case (removal of an associated folder leaves the
  directory and its conversations intact) against a disposable temp fixture — no production change until a case
  demonstrates a defect.

**Do not start it in this phase.** It needs its own authorisation.

Three decisions also remain open and are **not** implementation work: **D-WP17-7** (project-scoped caller
identity), **D-WP17-1** (canonical containment with an explicit TOCTOU position) and the refuse-vs-re-home
decision for `Session.move`. Any of them can raise WP-17A's security acceptance; none can be taken inside it.

---

## 11. Final handover report

- **AUDIT STATUS: COMPLETE** — all nine phase documents and the upstream review read; nothing missing.
- **WP-17A OVERALL: IN PROGRESS.**
- **PHASES VERIFIED: 3 complete** (17A.01, 17A.02, 17A.09), **1 complete for implementation** (17A.03),
  **4 PARTIAL** (17A.04, 17A.05, 17A.06, 17A.08), **1 audit complete with a NOT READY decision** (17A.07).
- **FUNCTIONAL ACCEPTANCE: PASS** with one gap — Add Folder is still NOT VERIFIED at runtime.
- **SECURITY ACCEPTANCE: BLOCKED** (ISO-3, R-1, `Session.move`).
- **ELECTRON RUNTIME: PARTIAL** — the repaired dialog verified end to end; native picker, agent path, git and
  4 GB NOT VERIFIED.
- **BACKWARD COMPATIBILITY: PASS** — legacy projects, conversations, session directories, archive behaviour and
  project-first navigation unchanged.
- **UNRESOLVED FINDINGS: 10** — F5-2/ISO-3, F5-1/R-1, F-2/G-4, F5-3/F4-2/N-4, F5-4/W-1, F5-5/W-2, S-1/B-4;
  verification gaps N-1 (picker), N-2 (agent runtime), N-3 (4 GB); plus half-open decisions D-WP17A-1 (route),
  D-WP17A-2 (backfill), D-WP17A-3 (force).
- **MASTER TIMELINE UPDATED: YES.**
- **NEXT ELIGIBLE WORK PACKAGE: WP-15** — removal, approval and checkpoint safety regression suite.

No production code, schema, migration, test, dependency or decision was changed by this phase.

---

## 12. Update — R-1 remediated after this handover (2026-10-29)

[WP-17-SECURITY-BLOCKER-CLOSURE.md](./WP-17-SECURITY-BLOCKER-CLOSURE.md) re-verified all six findings against
current source and fixed **R-1**: `FileAccess.resolve` now classifies containment on the resolved target, so a
symlink or NTFS junction inside an authorized folder needs the approval the outside path would need. Verified with
a real NTFS junction plus flipped regression tests and two zero-side-effect cases; POSIX symlinks were skipped on
this Windows host and the TOCTOU window is recorded as open.

Read §5, §8 and §11 above with that in mind: **F5-1/R-1 is fixed**, and **ISO-3 (F5-2) is now the only security
blocker this package inherits**. The release decision is unchanged — **NOT READY** — because ISO-3 and F-2/G-4
remain open, and no WP-17 finding is closed by this package.
