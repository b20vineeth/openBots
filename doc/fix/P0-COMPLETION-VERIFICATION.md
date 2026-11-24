# P0 Completion Verification Gate — WP-R07, WP-R08, WP-R10

Verification-only pass. No feature work was performed and no product source was changed; the only change on
this branch is this report. Every claim below is tied to a source location, a registered entry point, or a
command that was actually run on this machine.

## 1. Repository state

| Item | Value |
| --- | --- |
| Repository | `openbots-dev` (`b20vineeth/OpenBots`) |
| Verification worktree | `.w/p0v` |
| Branch | `docs/OB-p0-verification` (from `origin/main`) |
| `origin/main` HEAD | `03ace4c6` — *Merge pull request #159 from b20vineeth/feature/OB-official-extensions* |
| Host | Windows 11 x64, Bun 1.4.4 |
| Electron evidence worktree | `.w/r09f` (identical source to `03ace4c6`, plus one test-only harness edit) |

`AGENTS.md` rules applied: no direct commits to `main`, conventional commits, `bun run check` from the root,
no Changesets.

### 1.1 Status of the three delivery branches

None of the three packages is merged. This alone invalidates any "complete" reading of the earlier reports.

```
$ git merge-base --is-ancestor <branch> origin/main
fix/OB-task-lifecycle      UNMERGED   (f5fd275d)
fix/OB-extension-sdk       UNMERGED   (57c21e23)
fix/OB-code-intelligence   UNMERGED   (41f1e22d)
```

Everything in sections 3–5 therefore distinguishes **what `main` contains today** from **what an unmerged
branch contains**.

### 1.2 Commits merged after the previous completion reports

`#156` (`cb044bee`, intelligence audit + `findCallers`), `#157`–`#159` (official-extensions line of work).
None of them touch the R07 revert/queue path, the extension capability grant path, or the code tool registry.

---

## 2. Headline finding

**The durable Queue Hold exists on the server and is called by nothing.** `session.queue` is a registered
HTTP endpoint (`packages/server/src/handlers/session.ts:533` → `session.hold(...)`), and a repository-wide
search over all non-test sources in `packages` for `session.queue(` / `.queue({` returns **zero** callers.
The desktop Stop button instead calls `interrupt({ resume: true })`
(`packages/app/src/session/composer/adapter.ts:44`, `packages/app/src/session/composer/queue.ts:196`), which
is the opposite of holding: it resumes the runner after the interrupted turn.

Consequences, all P0:

- Stopping from the Electron UI cannot persist a hold, so quitting and restarting the app cannot "keep work
  stopped" — the queue resumes on the next turn.
- No client (desktop or TUI) can reach the hold, so the feature's only proof is backend tests. This is exactly
  the failure mode the WP-R10 brief names: a service method is not complete when no authorized execution path
  reaches it.

---

## 3. WP-R07 completion matrix

Requirement IDs are this report's own, mapped to the labels used by
`doc/fix/conversation-lifecycle/R07-REPORT.md` and to e2e spec names where they exist.

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| R07-01 | Durable Stop / Queue Hold | **PARTIAL** | Server: `session.queue` route → `session.hold` (`packages/server/src/handlers/session.ts:533-539`); protocol endpoint `packages/protocol/src/groups/session.ts:350`. **Runtime entry point reachable by the UI: none.** Automated: `packages/core/test/session-execution.test.ts` 44/44. Electron: not reachable, so not verified. |
| R07-02 | Explicit Resume | **PARTIAL** | `SessionExecution.interrupt({resume})` (`packages/core/src/session/execution.ts:305`), `resume` (`:320`); app resumes via `interrupt({resume:true})`. There is no UI action that holds, so "resume after hold" has no path. |
| R07-03 | Checkpoint recovery / restart recovery | **PARTIAL** | Claim-preservation comment at `execution.ts:117` covers a surviving claim. No automated restart test was found that proves recovery end-to-end. |
| R07-04 | Running and queued cancellation | **VERIFIED** | `packages/app/src/session/composer/queue.ts:64,116,128,189,211` cancel inbox items; `region.tsx:279`. Covered by `session-execution.test.ts` 44/44. |
| R07-05 | Selective file rollback | **NOT ON MAIN** | `session.revert.stage` payload is `{ messageID, files: boolean }` only (`packages/protocol/src/groups/session.ts:529`) — all-or-nothing. The `paths` variant exists only on unmerged `fix/OB-task-lifecycle` (`f5fd275d`), with "restores only the chosen paths" passing there. |
| R07-06 | Conflict detection before rollback | **NOT STARTED** | No conflict detection exists on `main` or on the branch (branch report: QR-14 outstanding). |
| R07-07 | To-Do state consistency | **FAILING** | Real Electron `test:e2e:plan`: **1 failed, 2 passed**. `TODO-E2E-02` resolves the checklist to `data-complete="true" data-state="warning" data-open="true"` — it reports completion while staying open in a warning state. Reproduced 62 times inside the 30 s timeout, i.e. not a timing artefact. |
| R07-08 | File Activity consistency | **VERIFIED (stage scope)** | Real Electron `test:e2e:file-activity`: **5/5 passed** (`OB-RC-02`…`OB-RC-05`: per-response files, totals, diff, collapsing repeats, themes, no stale changes). |
| R07-09 | Task Replay consistency | **NOT VERIFIED** | No replay spec was run in this gate; nothing in the R07 report evidences it. |
| R07-10 | Undo after commit | **NOT STARTED** | Staged revert + `clear`/redo exist (`packages/app/src/session/revert.ts`); undo of a committed revert does not. |
| R07-11 | Original prompt editing | **PARTIAL** | Staged revert and prompt resubmission exist; the full "edit original prompt, re-run and preserve later turns" flow has no passing test in this gate. |

**Electron UI→backend API audit (R07):** `session.interrupt` ✅ (`adapter.ts:44`, `queue.ts:196`,
`region.tsx:327`, `session-running-menu.tsx:134`), `session.inbox.cancel` ✅ (five sites), `session.revert.stage` ✅,
`session.queue` ❌ **never called**.

**WP-R07 verdict: PARTIAL.** The backend primitives are real and tested; the user-facing Stop is not wired to
them, selective rollback is not on `main`, and the To-Do checklist has a live, reproducible consistency defect.

---

## 4. WP-R08 completion matrix

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| R08-01 | TypeScript SDK / Common Services SDK | **PARTIAL (pre-existing)** | `packages/plugin/src` + `packages/desktop/src/main/extension/*` exist and are covered by 62 passing desktop extension tests. No new SDK surface was added by this package. |
| R08-02 | Capability permission grants at runtime | **NOT ON MAIN** | `packages/desktop/src/main/extension/capabilities.ts` **does not exist** on `03ace4c6`. It exists only on unmerged `fix/OB-extension-sdk` (`57c21e23`) with 69/69 extension tests including grant/revoke journal and fail-closed decode — and is **not wired into `HostApis`**. |
| R08-03 | Manifest permissions declared | **VERIFIED (declaration only)** | `packages/desktop/src/main/extension/manifest.ts:53`. Declared permissions are not enforced by any runtime journal on `main`. |
| R08-04 | Dynamic configuration UI | **NOT STARTED** | No schema-driven settings surface was found. |
| R08-05 | Extension UI contributions | **PARTIAL (pre-existing)** | `host-apis.tsx` renders extension panels; 86/86 gui-extension tests reported earlier. Unchanged by this package. |
| R08-06 | Install / update / rollback of extensions | **PARTIAL (pre-existing)** | Installer path exists (`e2e/browser/installer.spec.ts`); version rollback of an installed extension is not evidenced. |
| R08-07 | Context providers | **NOT STARTED** | No provider contract on `main` or on the branch. |
| R08-08 | Automatic retrieval | **NOT STARTED** | Depends on R08-07. |
| R08-09 | Slash commands / @ mentions from extensions | **NOT STARTED** | Composer supports built-in `@` and slash; no extension-supplied registration was found. |
| R08-10 | Scheduler capability integration | **NOT STARTED** | No scheduler capability in the manifest or host API surface. |

**WP-R08 verdict: PARTIAL.** A well-tested grant journal exists on an unmerged branch but is not connected to
any execution path; the rest of the SDK surface is either pre-existing or unimplemented. Per the gate brief,
no Marketplace or third-party work was attempted.

---

## 5. WP-R10 completion matrix

All rows were checked through **registered agent tools**, not direct service calls.

| ID | Requirement | Status | Evidence |
| --- | --- | --- | --- |
| R10-01 | Code indexing (Tree-sitter, SQLite, incremental) | **VERIFIED** | `packages/core/src/code-index.ts` + `code-index/*`; registered `code_index_project` / `code_get_index_status`; `tool-code.test.ts` 11/11; `code-index.test.ts` passing. |
| R10-02 | Agent-accessible caller/callee tools | **NOT ON MAIN → VERIFIED ON BRANCH** | `CodeIndex.findCallers` exists on `main` with no tool. `code_find_callers` exists only on unmerged `fix/OB-code-intelligence` (`41f1e22d`), where `tool-code.test.ts` 11/11 proves controller→service→repository callers at depth 1 and 2, and `builtin-agent-tools.test.ts` 3/3 proves the production registry holds the name. Callees remain unimplemented. |
| R10-03 | Persisted graph relationships (extends/implements, impact set) | **NOT STARTED** | No relationship table or impact query exists; only name/import/reference/caller resolution. |
| R10-04 | Eclipse JDT LS | **NOT STARTED** | No `jdt`/`language-server`/`lsp` implementation in `packages/core/src` (only unrelated hits in `config/normalize.ts`, `tool/html-markdown.ts`). |
| R10-05 | Spring Boot tracing | **PARTIAL** | Endpoint extraction is registered and tested (`code_find_spring_endpoints`, `endpoints` assertion in `tool-code.test.ts`). No controller→service→repository→entity graph. |
| R10-06 | SQL / schema analysis | **PARTIAL** | `code_sql_analyze` is registered and tested ("analyzes SQL schema and a supplied plan without executing anything"); read-only by construction — no execution path. No dialect-specific CTE/join structure work. |
| R10-07 | Production log RCA | **NOT STARTED** | No `rootCause`/`logAnalysis` source anywhere in `packages/core/src`. |
| R10-08 | Automated test generation | **NOT STARTED** | No `test_generate`/`generateTests` source. |
| R10-09 | Skill selection | **PARTIAL** | Built-in agents declare tools (`packages/core/src/builtin-agent.ts`), enforced by `builtin-agent-tools.test.ts` 3/3. No intent-based routing to the analysis skills. |
| R10-10 | Context optimization | **NOT STARTED** | Depends on the R08-07 provider contract that does not exist. |
| R10-11 | Large-repository performance (INT-T25) | **NOT RUN** | Not attempted; no benchmark harness was executed. |

**WP-R10 verdict: PARTIAL.** Indexing, endpoint extraction, SQL analysis and agent tool declaration are real and
verified; every capability that needs a language server, a persisted relationship graph, log analysis or test
synthesis is unimplemented, and the caller tool that would unlock impact analysis sits on an unmerged branch.

---

## 6. Source-level evidence index

| Concern | File:line |
| --- | --- |
| Queue Hold route | `packages/server/src/handlers/session.ts:533-539` |
| Queue Hold API contract | `packages/protocol/src/groups/session.ts:350` |
| Stop uses resume, not hold | `packages/app/src/session/composer/adapter.ts:44`; `queue.ts:196` |
| Inbox cancellation | `packages/app/src/session/composer/queue.ts:64,116,128,189,211`; `region.tsx:279` |
| Revert payload (no `paths` on main) | `packages/protocol/src/groups/session.ts:529` |
| Interrupt/resume semantics | `packages/core/src/session/execution.ts:39,305,320` |
| Extension manifest permissions | `packages/desktop/src/main/extension/manifest.ts:53` |
| Capability grants (branch only) | `fix/OB-extension-sdk` → `packages/desktop/src/main/extension/capabilities.ts` |
| Code tools registry | `packages/core/src/tool/plugin/code.ts` |
| `findCallers` service | `packages/core/src/code-index.ts:892` (interface), `code-index/schema.ts:210-240` |
| Agent tool declarations | `packages/core/src/builtin-agent.ts` |

## 7. Test results and failures

| Command | Working directory | Result |
| --- | --- | --- |
| `bun test test/session-execution.test.ts` | `packages/core` | **44 pass, 0 fail** |
| `bun test test/session-revert.test.ts` | `packages/core` | **1 pass, 0 fail** (only the all-or-nothing case is on `main`) |
| `bun test test/tool-code.test.ts` | `packages/core` | **11 pass, 0 fail** |
| `bun test src/main/extension` | `packages/desktop` | **62 pass, 0 fail** |
| `bun run test:e2e:file-activity` | `packages/desktop` | **5 passed (32.2 s)**, exit 0 |
| `bun run test:e2e:plan` | `packages/desktop` | **2 passed, 1 failed (53.6 s)**, exit 1 |
| `bun run check` (branch `fix/OB-code-intelligence`) | repo root | **34/34 tasks**, lint 0 errors, 4,599 warnings |

Failure detail — the only failing automated evidence in this gate:

```
x  3 e2e\plan\plan.spec.ts:163:1 › TODO-E2E-02 the checklist reports persisted progress and collapses (30.0s)
   Error: expect(locator).toHaveAttribute(expected) failed
   62 × locator resolved to <section data-open="true" data-state="warning" data-complete="true"
         aria-label="To-Do Checklist" data-component="todo-checklist">…</section>
```

The checklist reaches `data-complete="true"` but never collapses (`data-open="true"`) and carries a warning
state. This is pre-existing on `main`, not caused by any of the three packages, and it is a P0 because it makes
the To-Do panel contradict itself in the shipped UI.

**Not run:** INT-T25 benchmark, full `bun run check` on `main` itself (only on the R10 branch), macOS anything.

## 8. Real Electron verification

Performed against a main-based worktree with the packaged dev build:

- File Activity (R07-08): **5/5 pass** — per-response file list, totals, recorded diff, collapse of repeated
  files, theme switching, narrow-window overlay, Escape close with no stale data.
- To-Do (R07-07): **1 failure** as above.
- Stop/Queue Hold (R07-01/02): **not verifiable from the UI** — no control invokes `session.queue`, so no
  workflow could be executed. This is a product gap, not a test-harness limitation.
- Extension capability grants (R08-02), selective rollback (R07-05), caller analysis (R10-02): **not executable
  on `main`** because those code paths are only on unmerged branches.
- Workflows A–F from the WP-R10 brief: **not executed.**

## 9. Security findings

1. **Capability enforcement gap (highest).** Manifest permissions are declared (`manifest.ts:53`) but on `main`
   nothing enforces them at call time, and the journal that would (`capabilities.ts`) is unmerged and not wired
   into `HostApis`. Extensions therefore hold whatever the host exposes.
2. **Dead privileged endpoint.** `session.queue` mutates durable hold state and is reachable over the local HTTP
   API while having no legitimate client. Any process able to reach the loopback server can stop all sessions.
   No route-level origin or ownership check was found on the handler (`session.ts:533-539`); a server-wide
   middleware check was not audited, so this is a flagged risk, not a confirmed vulnerability.
3. **Rollback granularity.** `session.revert.stage` accepts only `files: boolean`, so any rollback is
   all-or-nothing across the message's files — the opposite of the "selective" requirement, and a data-loss risk
   when a user wants one file back.
4. **Positive findings.** `code_sql_analyze` analyzes schema and plans without an execution path; `CodeIndex`
   authorizes by project-directory containment (`NotAuthorizedError`); the new `code_find_callers` reuses the
   same permission assertion as the other code tools.
5. No secrets, tokens or credentials were read, printed or committed during this gate.

## 10. Remaining P0 defects

1. Desktop Stop does not call `session.queue`; durable hold is unreachable from the product.
2. `TODO-E2E-02` failure: completed checklist stays open with `data-state="warning"`.
3. Selective rollback is absent from `main` (exists only on `fix/OB-task-lifecycle`).
4. Conflict detection before rollback does not exist anywhere.
5. Capability grant enforcement is absent from `main` and unwired on its branch.
6. `code_find_callers` is absent from `main`; caller/impact analysis is unavailable in the shipped registry.
7. Three packages' worth of work is unmerged; `main` cannot satisfy any of their acceptance criteria as-is.

## 11. Dependency-ordered implementation backlog

| Order | Item | Depends on | Est. effort (assumption: one experienced engineer, this codebase, no new infra) |
| --- | --- | --- | --- |
| 1 | Wire Stop/Resume to `session.queue` in desktop + TUI, with optimistic state and restart proof | — | 2–3 d |
| 2 | Fix checklist completion/collapse state (make `data-state`, `data-open`, `data-complete` agree) | — | 2–4 h |
| 3 | Merge `fix/OB-task-lifecycle` (selective revert) after rebase; add per-file UI | 1 | 1–2 d |
| 4 | Merge `fix/OB-code-intelligence` (caller tool) after rebase | — | 4–6 h |
| 5 | Revert conflict detection + undo-after-commit | 3 | 3–5 d |
| 6 | Wire `capabilities.ts` into `HostApis` with an approval UI; fail-closed by default | — | 3–4 d |
| 7 | Context provider contract + automatic retrieval (unblocks R08-07/08 and R10-10) | 6 | 5–7 d |
| 8 | Persisted relationship graph (extends/implements/impact set, affected tests) | 4 | 8–12 d |
| 9 | Eclipse JDT LS integration | 8 | 10–15 d |
| 10 | Spring controller→entity graph over the existing endpoint extractor | 8 | 4–6 d |
| 11 | Production log analysis + RCA | 8 | 6–9 d |
| 12 | Test generation from the index + `build_verify` | 8 | 6–10 d |
| 13 | Large-repository benchmark (INT-T25) and budget claims | 8 | 2–3 d |
| 14 | macOS verification pass | 1–13 | 2 d + hardware |

Estimates exclude review latency and are deliberately coarse; they assume the existing index and tool registry
are reused, as the brief requires.

## 12. Readiness decision for WP-R11

**WP-R11 is NOT READY.**

WP-R11 is comprehensive regression and release readiness. A regression baseline cannot be declared while:

- a shipped UI control (Stop) contradicts the documented durable-hold behaviour and cannot be verified in the
  product at all;
- a mandatory Electron checklist workflow fails on `main` (`TODO-E2E-02`);
- three delivery branches carrying P0 behaviour are unmerged, so `main` is known not to satisfy the R07, R08 and
  R10 acceptance criteria;
- capability grants — the security boundary for every extension — are unenforced on `main`.

Minimum gate to open WP-R11: backlog items 1, 2, 4 and 6 merged with their tests green, item 3 rebased and merged,
and a clean `bun run check` plus the file-activity and plan suites passing on the resulting `main`.

Verification performed by reading current source, running the suites above, and executing two real Electron
workflows. Nothing in this report was inferred from a previous report alone, and no screenshot or test result was
invented.

---

# Post-gate update — Phase A implementation (2026-11-23)

## What changed since the gate

Branch `fix/OB-lifecycle-p0` (`83a6d12d`), based on `fix/OB-task-lifecycle` (`f5fd275d`) so selective rollback is
inherited rather than reimplemented. Worktree `.w/r07p`.

| Defect from §10 | State now |
| --- | --- |
| 1. Desktop Stop does not call `session.queue` | **FIXED** — Stop holds the queue, then interrupts with `resume: false`; the next submission releases the hold. `packages/app/src/session/composer/{adapter,queue}.ts`, `packages/app/src/composer/{adapter,submit}.ts`, `packages/app/src/new-session/composer-adapter.ts`. Evidence: `submit.test.ts` 15/15 asserts the release precedes admission (including the retry), app typecheck clean, root `check` 34/34. |
| 2. `TODO-E2E-02` checklist contradiction | **OPEN — needs an owner decision.** `TODO-E2E-01` requires a fresh checklist `data-open="true"`; `TODO-E2E-02` requires the same finished checklist `data-open="false"`. The fixture completes the plan on arrival, so no single rule satisfies both. A "fold settled, un-toggled checklists" rule made E2E-02 pass and broke E2E-01; it was reverted rather than editing a spec to fit. Current suite: 2 pass, 1 fail (unchanged from the gate). |
| 3. Selective rollback absent from `main` | **Still on an unmerged branch** (`fix/OB-task-lifecycle`, now also in the base of `fix/OB-lifecycle-p0`). Backend test 2/2; no Electron workflow. |
| 4–7 | Unchanged: conflict detection, undo after commit, capability enforcement, `code_find_callers` on `main` all still open. |

## Gate status after Phase A

- **Gate A (WP-R07): NOT PASSED.** Stop/Resume now work through a real application path with unit evidence, but
  conflict detection, undo-after-commit, full prompt editing, Task Replay consistency and a Stop→hold Electron
  workflow are outstanding. Per the execution instruction, **WP-R08 was not started** and WP-R10 was not touched.
- **Gate B / Gate C: BLOCKED** on Gate A by the task's own dependency rule.

## Remaining Phase A backlog (ordered)

1. Electron workflow for Stop → hold → resume (needs a slow-turn fixture; the harness currently answers instantly).
2. Decide the checklist intent behind E2E-01 vs E2E-02, then make the panel and the specs agree.
3. Conflict detection before revert (`QR-14`) plus undo of a committed revert.
4. Full original-prompt editing and Task Replay consistency, each with an Electron workflow.

## Test evidence for this update

| Command | Result |
| --- | --- |
| `packages/app`: `bun test src/composer/submit.test.ts` | 15 pass, 0 fail |
| `packages/app`: `bun typecheck` | clean (1,780 files) |
| `packages/core`: `bun test test/session-execution.test.ts` | 44 pass, 0 fail |
| repo root: `bun run check` | 34/34, 0 lint errors |
| `packages/desktop`: `bun run test:e2e:plan` | 2 passed, 1 failed (pre-existing `TODO-E2E-02`) |

Pre-existing and unrelated: `packages/app` `bun test src/session/composer` fails with "Client-only API called on the
server side" on `main` as well.

---

# Addendum — R10-07 log analysis and RCA (2026-11-24)

The matrix in §5 is a snapshot of the earlier gate and is left unchanged. On branch
`feature/OB-log-diagnostics` (base `origin/main@9c1add58`), **R10-07 is implemented and verified on
the branch**:

- `code_log_analyze` is a registered read-only agent tool for text or one authorized log file;
- it parses common text and JSON logs, extracts IDs and Java/JavaScript/TypeScript/Python/Dart stack
  frames, groups duplicate errors, correlates related lines and redacts credential-shaped values;
- its RCA separates confirmed facts (counts, times, IDs, application frames) from hypotheses and
  explicitly records when no reproduction or source inspection was performed;
- `bun test test/log-analysis.test.ts test/tool-code.test.ts` passes 18/18 with 115 assertions, and
  `bun run typecheck` in `packages/core` reports no type errors.

This does **not** close R10-08 (automated test generation), R10-03 (persisted graph), R10-04 (JDT LS)
or the other open rows. It also does not change any of the R07/R08 gate decisions in this report.
No Electron workflow or macOS run is claimed by this addendum.
