# WP-PROJECT-MULTIROOT-05 — Release Readiness Audit

**RELEASE STATUS: NOT READY.**

Multi-folder projects work: one project identity, many independent physical roots, conversations
bound to the project rather than a folder, and agent tools that derive the whole authorized root set
from stored state on every call. Persistence, the Edit Project dialog, the project menu, discovery,
search and per-folder write approvals all verify as PASS.

Release is still blocked by the same root cause it has been blocked by since ISO-3 was opened:
**there is no server-side comparison between a caller and the session or project it addresses.**
Two consequences specific to this feature are severe enough to be P0 on their own — cross-project
`session.move` silently widens the filesystem boundary, and Project V2 root metadata is mutable by any
credential holder. Neither is caused by multi-root work; both are reachable *through* it.

This was a read-only audit. No production file was modified. Findings below cite source, not the
earlier evidence documents, and the documents were treated as claims to check.

---

## 1. Repository state

| Item | Value |
| --- | --- |
| Branch | `main` |
| HEAD | `de084ea chnages` (previous: `1cb7969`, `2c90427`) |
| Runtime | Bun `1.4.4`, Windows 11 |
| Modified tracked | 11 paths — `packages/core/test/project-folders.test.ts` plus 10 files in `packages/app` (settings/workspaces, project-first sidebar, i18n, view test) |
| Untracked | 4 evidence documents for WP-PROJECT-MULTIROOT-01…04, and `packages/app/src/settings/workspaces/folder-availability.ts` |
| Concurrent work | the `@opentunnel` removal in `packages/cli` (from `2c90427`) — untouched here, and the source of the only failing typecheck task |

No reset, stash, clean, commit, push or branch switch. The working tree is left exactly as found.

## 2. Prerequisite matrix

| Work package | Claimed status | Verified in source | Verdict |
| --- | --- | --- | --- |
| MULTIROOT-01 | COMPLETE / PARTIAL | roots persist, directory survives removal, reveal narrowed to saved roots | **PASS** (file explorer absent) |
| MULTIROOT-02 | verified, no new capability | prompt rebuilt per step, `search-targets`, per-folder write approval | **PASS** |
| MULTIROOT-03 | BLOCKED at §2 gate | gate holds: no execution change was made | **BLOCKED** (correctly) |
| MULTIROOT-04 | PARTIAL | availability + reconnect implemented; no widening | **PASS** for its scope |
| WP-17-ISO3-02A | COMPLETE | credential verification, no principal-to-project claim | **PASS** (foundation only) |
| WP-17-ISO3-02B | — | **no code, no evidence document exists** | **ABSENT** |
| WP-17-ISO3-02C | — | **no code, no evidence document exists** | **ABSENT** |
| WP-17 remediation | B-3 BLOCKED | `WP-17-ISO3-REMEDIATION.md` records a reproduction; middleware source still matches | **BLOCKED, confirmed** |

`doc/fix/evidence/` contains `WP-17-ISO3-01-ARCHITECTURE.md`, `-02-IMPLEMENTATION.md` (the blocked
plan), `-02A-IMPLEMENTATION.md`, `-REMEDIATION.md` and `-DECISION-01.md`. There is no 02B or 02C
document, and `session-location.ts` is unchanged from the blocked analysis — so the absence is real
rather than documentation drift.

## 3. Multi-root integration matrix

| Capability | Status | Basis |
| --- | --- | --- |
| Multiple roots per project | **PASS** | `project_v2.roots` + `default_root`; core suites |
| Roots on different drives | **PASS** | absolute-path storage, no shared-root assumption; `isAbsolutePath` accepts `C:\`, `\\server\share`, `/` |
| Stable project ID | **PASS** | update keeps `id`; no re-create on save |
| Stable primary root | **PASS** | `default_root` preserved; removal of primary refused |
| Folder ordering | **PASS** | stored array order; reopen test |
| Duplicate rejection | **PASS** | canonical compare (`sameFolder` / server-side duplicate error) |
| Removal never deletes files | **PASS** | asserted with `stat` on the directory |
| Restart restores associations | **PASS** | reopened database test (three roots) |
| Conversation ownership | **PASS** | `session.create({ projectV2ID, location: defaultRoot })`; no duplicate project created |
| Project switching isolation | **PASS** | two seeded projects, disjoint folder sets both directions |
| Agent root context | **PASS** | `<project_folders>` built from the stored row per step |
| Discovery / glob / grep across roots | **PASS** | one bounded ripgrep per outermost root, absolute result paths |
| Per-folder write approval | **PASS** | `writeApproval` per associated folder, not blanket |
| Terminal cwd selection | **PASS** | associated root accepted, foreign path needs `external_directory` |
| Edit Project dialog | **PASS** | name, cards, full path, primary badge, reveal, remove, cancel, save |
| Project menu | **PASS** | exactly New Conversation, Edit Project, Pin/Unpin, Remove; `+` creates a conversation |
| File explorer / multi-root tree | **MISSING** | no such surface exists (`P1-01`) |
| MCP roots | **BLOCKED** | one root advertised (`P1-02`) |
| Revocation of in-flight work | **MISSING** | removal denies the next call only (`P1-03`) |

## 4. Security findings

### P0-01 — Session-addressed routes have no ownership comparison

- **Severity:** P0.
- **Source:** `packages/server/src/middleware/session-location.ts:25` resolves the session purely by
  the ID in the route (`sessionInfo(sessions, route.params.sessionID)`) and provides its location to
  the handler. `packages/server/src/middleware/authorization.ts` (`authorizationLayer`) verifies the
  bearer credential or session cookie and provides `ServerAuth.RequestAuthorization`, but that
  context carries no project or session claim, so nothing downstream can compare.
- **Reproduction:** authenticate as owner, then `GET /api/session/{any-id}`, `PATCH` it, `DELETE` it,
  `POST /api/session/{any-id}/move`. Recorded in `WP-17-ISO3-REMEDIATION.md` §3 (200/204, title
  rewritten, row deleted) and enshrined by `packages/server/test/isolation.test.ts` case 3, which
  asserts a foreign read is served rather than refused.
- **Expected:** a caller may only address sessions of projects it is authorized for; unknown or
  foreign IDs are refused identically to missing ones.
- **Actual:** any holder of the owner credential — including another local process that reads the
  credential file, a limitation the decision record itself states — reaches every session, and
  therefore every project's folders.
- **Impact:** cross-project read, mutation and deletion; the multi-root folder scoping beneath it is
  precise but is applied *after* an unverified addressing decision.
- **Remediation:** ISO-3 Phase 02B — a principal→project claim and one comparison in the session
  middleware, applied uniformly because all session routes share it.
- **Coverage:** reproduction exists; there is no regression test asserting refusal, because refusal
  is not implemented.

### P0-02 — Cross-project `session.move` shifts the filesystem boundary

- **Severity:** P0.
- **Source:** `packages/protocol/src/groups/session.ts:329` exposes `session.move`;
  `packages/core/src/session/move.ts:85` resolves the destination's project from the requested
  directory and publishes `SessionEvent.Moved`; `packages/core/src/session/projector.ts:483-498`
  applies that event by rewriting `directory`, `path`, legacy `project_id` and `workspace_id` — but
  **not** `project_v2_id`. `packages/core/src/file-access.ts:152` treats the *session location* (and
  its legacy project directory) as internal.
- **Reproduction (code path):** move a session owned by Project A into Project B's folder. Its
  location becomes B's path, so `FileAccess.resolve` reports B's files as internal — `root`
  undefined, no `externalDirectory`, no approval — while `ProjectRoots.forSession` still returns
  Project A's roots because `project_v2_id` never changed.
- **Expected (D-ISO3-6, approved):** cross-project moves refused by default; session location and
  authoritative project ownership never disagree; no automatic re-homing.
- **Actual:** the move is credential-only and succeeds; the two authorities now point at different
  projects, and the destination subtree gains approval-free read reach.
- **Impact:** an approved-decision violation and a cross-project read path that does not even need a
  forged root argument.
- **Remediation:** refuse a move whose destination is outside the session's project roots; require
  the admin credential for any future explicit transfer; either keep `location` inside the project's
  roots or make `project_v2_id` move atomically with it — never one without the other.
- **Coverage:** `packages/core/test/session-move.test.ts` exercises placement and delivery; it asserts
  nothing about `project_v2_id` or the resulting access boundary. Not empirically exercised here.

### P0-03 — Project V2 root metadata is mutable by any credential holder

- **Severity:** P0.
- **Source:** `packages/server/src/handlers/*` for `projectV2.update` sit behind the credential
  middleware only — the same middleware shape as P0-01.
- **Reproduction:** call `projectV2.update` with another project's `projectID` and a new `roots`
  array; the collection is replaced.
- **Expected:** root collections are mutable only by a caller authorized for that project.
- **Actual:** any credential holder can add a folder to a project they do not own, which then becomes
  an authorized root for every conversation in it.
- **Impact:** the multi-root collection is the authorization unit for read/search/write; being able to
  rewrite it remotely converts P0-01 from "read someone else's project" into "attach an arbitrary
  directory to a project".
- **Remediation:** covered by 02B/02C; the folder-draft UI already stages changes and persists once,
  so the server is the only place this needs to change.
- **Coverage:** app-level draft tests cover validation; no server-level ownership test exists.

### P1-01 — No file explorer or multi-root tree

**Source:** no explorer component exists (`packages/app/src` has no file-tree surface); `fs.list` is
exposed by the server but unused by the app. **Impact:** users cannot browse a multi-root workspace in
the product; multi-root discovery is agent-only. **Remediation:** separate work package, lazy per-root
tree. **Coverage:** n/a.

### P1-02 — MCP advertises one root (BLOCKED)

**Source:** `packages/core/src/mcp/client.ts` `roots/list` returns exactly
`[{ uri: pathToFileURL(directory) }]` — the session location. **Impact:** third-party servers see one
folder. **Blocker:** widening it needs the N-4/F5-3 product decision *and* P0-01, since MCP capability
cannot be scoped to a caller today. **Coverage:** `mcp-security.test.ts` (in the suite run) covers the
existing boundary.

### P1-03 — No revocation of in-flight operations

**Source:** `SessionExecution.interrupt` is user- or shutdown-driven; removing a root re-derives state
for the *next* tool call only. **Impact:** a search or shell already running in a removed folder
completes with the authority it started with. **Remediation:** define a revocation policy (cancel on
save, or re-validate at each tool boundary). **Coverage:** Phase 01 case 14 covers new operations.

### P1-04 — Subagent isolation lacks execution-level evidence

**Source:** inheritance is code-level only — child created with the parent's location, continuation
guarded by `parentID === context.sessionID` (`packages/core/src/tool/plugin/subagent.ts`). No test
runs a subagent against a removed or foreign root. **Verdict:** per §12 this cannot be marked PASS.

## 5. Usability findings

- **P2-01 — Availability cannot distinguish missing from denied.** `packages/server/src/handlers/fs.ts`
  maps every listing failure to `FileNotFoundError`, so the badge says "Folder unavailable" for both.
- **P2-02 — Availability probe cost.** The probe uses `fs.list` and discards the entries, so cost is
  proportional to the root's top-level entry count. A stat-style route would remove it.
- **P2-03 — No watcher for project roots.** `filesystem/watcher.ts` is subscribed only by config,
  instruction, skill and plugin-source modules. Nothing to leak on removal, but also no refresh when a
  folder changes or a drive returns; availability is re-asked only when the dialog opens.
- **P2-04 — Two Windows skips.** `FileAccess containment > symlinked file/directory outside the
  workspace` skip on this host (symlink privileges). The junction case in `project-folders.test.ts`
  (case 22) does run here, and the POSIX cases run in CI.
- **P2-05 — Probe anchor.** When a project's first root is itself gone, availability is reported
  unavailable for every folder rather than guessed; documented, not a defect.

## 6. Runtime and performance

| Item | Result |
| --- | --- |
| Electron runtime | **NOT VERIFIED** — no packaged application was launched in this audit |
| macOS | **NOT VERIFIED** |
| Light/dark themes | **PASS by token** (`--v2-state-fg-warning`, themed in both default schemes); not visually inspected this audit |
| Long paths | **PASS by construction** — ellipsis plus `title`/`bdi` in both surfaces; not visually inspected |
| 4 GB target | **NOT VERIFIED** — no measurement taken |
| Watcher count | zero for project roots (see P2-03) |

No performance numbers are claimed. The structural bounds that *are* verified: one ripgrep per
outermost root sharing a result budget; no index; no startup scan; one project-row read per tool call;
availability probed once per opened dialog, in parallel, only for that project's roots.

## 7. Verification performed

| Check | Command | Result |
| --- | --- | --- |
| Core multi-root, containment, move | `bun test test/project-folders.test.ts test/project-folders-security.test.ts test/project-v2-roots.test.ts test/file-access.test.ts test/file-access-escape.test.ts test/tool-search.test.ts test/session-move.test.ts` (`packages/core`) | **116 pass / 3 skip / 0 fail**, 331 assertions, 14.90 s, exit 0 |
| Server isolation baseline | `bun test ./test/isolation.test.ts` (`packages/server`) | **5 pass / 0 fail**, 36 assertions, exit 0 — case 3 asserts the foreign read is *served* |
| App folder + sidebar model | `bun test --conditions=solid --isolate --preload ../openbots/ui/test/solid-jsx.ts --preload ./happydom.ts src/settings/workspaces src/project-first` (`packages/app`) | **53 pass / 0 fail**, 134 assertions, exit 0 |
| Edit Project DOM | `bun test --conditions=browser --isolate --preload … ./test-browser/project-folders-view.test.tsx` (`packages/app`) | **11 pass / 0 fail**, 41 assertions, exit 0 |
| Typecheck core | `bun typecheck` | no errors, **1,703 files**, exit 0 |
| Typecheck app | `bun typecheck` | no errors, **1,641 files**, exit 0 |
| Canonical repo check | `bun run check` (root) | lint stage **PASS**; typecheck **FAIL** at `@openbots/cli#typecheck` (`Cannot find module '@opentunnel/client/effect'`) — 33/34 tasks succeeded, app and core passed, `packages/cli` untouched here and failing from the in-progress OpenTunnel removal |

Totals: **185 passed, 3 skipped, 0 failed.** The 3 skips are the two Windows symlink cases and one
`Session.move` recovery case, all pre-existing host-dependent skips.

## 8. Release decision

**NOT READY.**

Gates met: multi-root persistence, Edit Project UI, project menu, conversation ownership, agent
multi-root context, search/discovery, per-folder read and write controls, terminal cwd authorization,
folder-removal revocation for new work, project switching.

Gates not met: cross-project isolation (P0-01), session-move boundary integrity (P0-02), project root
metadata ownership (P0-03). Per §20 this cannot be READY, and per §20's "do not silently exclude it"
clause, MCP stays in scope as **BLOCKED** rather than being dropped.

`CONDITIONALLY READY` was considered and rejected: all three P0s are live, reachable from a normal
authenticated client, and one of them (P0-02) contradicts an already-approved decision.

## 9. Next work packages, in order

1. **WP-17-ISO3-02B** — principal→project claim plus one ownership comparison in the session
   middleware; refusal must be indistinguishable from not-found. Closes P0-01, and is the prerequisite
   for P0-03's enforcement point and P1-02.
2. **WP-17-ISO3-02C** — endpoint coverage: `/api/event`, session list/active, jobs, shells, and every
   project-scoped route.
3. **ISO3-MOVE-01** — refuse cross-project moves; keep `location` and `project_v2_id` in agreement.
   Closes P0-02 and implements D-ISO3-6 in code.
4. **MULTIROOT-06** — execution-level subagent and revocation tests (P1-03, P1-04).
5. **MULTIROOT-07** — file explorer over the authorized root set (P1-01).
6. **MCP-ROOTS-01** — multi-root advertisement, gated on N-4/F5-3 and 02B (P1-02).

## 10. Final report

- AUDIT STATUS: **COMPLETE**
- PHASE 01: **PASS** · PHASE 02: **PASS** · PHASE 03: **BLOCKED** (correctly) · PHASE 04: **PASS** (scoped)
- PROJECT PERSISTENCE: **PASS** · EDIT PROJECT UI: **PASS** · PROJECT MENU: **PASS**
- CONVERSATION OWNERSHIP: **PASS** · MULTI-ROOT AGENT CONTEXT: **PASS** · FILE SEARCH: **PASS**
- FILE READ SECURITY: **FAIL** (caller scope — P0-01) / PASS (folder scope)
- FILE WRITE SECURITY: **FAIL** (caller scope — P0-01, P0-03) / PASS (per-folder approvals)
- TERMINAL AUTHORIZATION: **PASS** (cwd + approvals; inherits P0-01)
- SUBAGENT ISOLATION: **NOT VERIFIED** (code-level only — P1-04)
- MCP AUTHORIZATION: **BLOCKED** · FOLDER REMOVAL REVOCATION: **PASS** (new work) / FAIL (in-flight)
- PROJECT SWITCHING: **PASS** · WORKSPACE RECOVERY: **PASS**
- ELECTRON RUNTIME: **NOT VERIFIED** · 4 GB PERFORMANCE: **NOT VERIFIED**
- FOCUSED TESTS: **185 passed / 3 skipped / 0 failed**
- TYPECHECK: **PASS** (core, app) / root `check` fails in unrelated `@openbots/cli`
- LINT: **PASS** (repo-wide lint stage completed)
- P0 FINDINGS: **3** · P1 FINDINGS: **4** · P2 FINDINGS: **5**
- RELEASE STATUS: **NOT READY**
- EVIDENCE: this document

**Stopped after the audit.** No remediation was implemented and no release step was taken.
