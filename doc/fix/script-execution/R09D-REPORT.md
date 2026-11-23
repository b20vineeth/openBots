# WP-R09D — Secure script execution framework

Branch `fix/OB-script-execution`, base `origin/main` `d63c1bee`, worktree `.worktrees/OB-wp-r09d`
(Windows 11 x64, Bun 1.4.4, Electron 44.9.1, Python 3.x on `PATH`).
Status: **PARTIAL** — the mandatory Windows items in §4 are verified; macOS, the packaged matrix and the
330-iteration stress programme are not (§5).

This package completes and verifies the framework that already exists. No second execution path was
added: `script_execute` (`packages/core/src/tool/plugin/script.ts`), the staged-script integrity runner
(`packages/core/src/script/python.ts`), the store (`script/store.ts`), the Code Mode registration, the
approval/credential integration and the Playwright suites (`packages/desktop/e2e/script-execution`,
`packages/desktop/e2e/script-recovery`) are the implementation under test.

## 1. Prerequisites

| Item | State on `origin/main` `d63c1bee` |
| --- | --- |
| WP-R09A | merged (PR #147, `43909072`) |
| WP-R09B | merged (PR #149) — its own acceptance remains PARTIAL |
| WP-R09C | **merged** as `f0ece921` (PR #150): launcher argv fix + change-set note |
| `10edbb36`, `b89dcbfa` | both ancestors of `main` (`git merge-base --is-ancestor`) |
| Scoped `ChangeSet.reconcile` | present in `main` — `packages/core/src/change-set.ts:355` bounds the scan to `path.relative(repository.worktree, location.project.directory)` and passes it as `paths` to `git.changes.status` |

WP-R09C merged while this package was in progress, so `origin/main` moved to `f0ece921` and the branch
merged it in (`9ff7f704`, no rebase). That brings the launcher's PowerShell quoting fix and the change-set
note into the candidate; the launcher was rebuilt from the merged source and the whole verification below
was re-run on the merged tree.

## 2. Requirement outcome

| Requirement | State after this package | Evidence |
| --- | --- | --- |
| SE-01 registered tool | implemented | `tool-script-execute.test.ts` — 26 pass, 0 fail (308 s) |
| SE-02 Code Mode | implemented | same file: `executes through Code Mode with the same approval and evidence` |
| SE-03 interpreter management | implemented (Python + PowerShell paths; no silent install) | discovery rejects non-regular candidates; `missing interpreter` cases pass |
| SE-04 project scope | implemented | containment and removed-project cases pass |
| SE-05 approval | implemented | SCRIPT-DESKTOP-H (denial), I (cancel), J (duplicate), K (3 cycles) |
| SE-06 OB-ENV | implemented, redacted | credential cases in the registered-tool suite |
| SE-07/08 integrity + mutation | implemented (digest check inside the runner) | mutation cases pass |
| SE-09/10 network + subprocess | implemented | host-reachable listener denial, subprocess denial |
| SE-11/12 cancel + stop pending | **fixed here** (D1) | SCRIPT-DESKTOP-D, SCRIPT-DESKTOP-I |
| SE-13 streaming | implemented | live `running` output asserted before Stop |
| SE-14/15 file activity, to-do | file activity verified in the app; to-do not re-verified | SCRIPT-DESKTOP-A activity panel |
| SE-16/17/18 history, audit, replay | backend records verified; UI surfaces not re-verified | §5 |
| SE-19 crash recovery | **verified with a real process kill** | `script-recovery` 2/2 pass, 1.7 min |
| SE-20/21 cleanup, concurrency | implemented | recovery suite + concurrency case |
| SE-22/23 Windows, packaged | Windows dev build verified; packaged **not** verified | §5 |
| SE-24 performance | reconcile stall is fixed on `main` (D3) | 26/26 suite finishes in 308 s with no temporary patch |

## 3. Defects found and corrected

### D1 — a pending approval could not be stopped (A7 / SE-12 / SCR-10)

A pending approval is what makes `SessionRequestModel.blocked()` true, and `showComposer()` is
`!blocked()`, so the composer that carries Stop (`stopping = adapter.working() && blank()`) is not on
screen while a request waits. The approval surfaces — the conversation's inline card under the tool call,
and the dock that stands in for the composer — offered Allow once / Allow always / Reject only. Ending the
turn while a request was pending therefore required answering it. The suite encoded the limitation:
`interrupt()` documented "there is no Stop control to press".

- `packages/app/src/session/requests/inline-permission-card.tsx`: the card's footer actions gain the
  turn's Stop (`data-slot="permission-stop"`), next to Reject and Allow, and only while the request is
  unsettled.
- `packages/app/src/session/requests/model.ts`: `stop(sessionID)` calls the same `session.interrupt`
  endpoint the composer's Stop and the running-session menu use, with the model's existing failure toast.
- `packages/app/src/session/requests/session-permission-dock.tsx` plus
  `session/composer/{region.tsx,session-composer-region.tsx,session-composer-region-controller.ts}`: the
  dock, which replaces the composer when a request is docked rather than inline, carries the same Stop.
- `packages/app/src/session/story-model.tsx`: the story keeps the action local.
- `SCRIPT-DESKTOP-I` now **presses that control** instead of calling the endpoint, so the acceptance case
  covers the affordance a person actually has.

### D2 — the cancellation scenario failed on a harness accounting bug, not on the product

`SCRIPT-DESKTOP-I` failed in a full serial run (`10 passed, 1 failed, 2 did not run`) with no approval
card; the app had recorded the assistant's closing text and no tool call. The model fixture hands one
scripted step per tool-capable request, and scenarios A–H returned while their turn was still asking for
that closing message, so the closing chat of the previous scenario consumed the next scenario's step.

Evidence from the fixture log (added by this package): the failing chat request arrived with
`tools=51 step=1` — the step had already been taken. Reverting to a hypothesis-driven fix (only the
conversation turn may consume a step) did **not** change it, because planning requests advertise no tools
(`tools=0`); the leak is the late chat itself.

- `packages/desktop/e2e/support/quote-provider.ts`: the diagnostic line now reports
  `tools=<n> step=<n>` so this class of failure names itself.
- `packages/desktop/e2e/script-execution/script-execution.spec.ts`: every scenario that leaves a turn
  running now waits for the turn's `idle` record (`finished`) before the next scenario installs a script,
  which is what the file's own helper already documents.

Result: the full suite is **13/13** (3.9 min), including I, J and K.

### D3 — reconcile stall (A10), verified fixed rather than re-patched

Phase B could only pass the registered-tool suite by temporarily applying WP-R02's reconcile scoping, and
recorded timeouts of 120–150 s per case. On this candidate the scoping is committed, and the same file
passes **26/26 in 308 s** with no modification to any source: the largest case is
`executes through Code Mode …` at 16.0 s. Nothing was patched to obtain this run.

## 4. Verification executed on this host

| Check (from the package directory) | Result |
| --- | --- |
| `packages/core`: `bun test test/tool-script-execute.test.ts` | **26 pass, 0 fail**, 136 assertions, 308.15 s; on the merged tree **26/26 in 275.7 s** |
| same, before the launcher was built | 6 pass, **20 fail** — every one `launcher_missing`, refused rather than run unrestricted |
| `packages/desktop`: `test:e2e:script-execution` | **13 pass, 0 fail**, 4.7 min (was 10/1 with 2 skipped); on the merged tree **13/13 in 3.4 min** |
| `packages/desktop`: `test:e2e:script-recovery` (real `taskkill /T /F` of the app tree and its backend) | **2 pass, 0 fail**, 1.7 min; on the merged tree **2/2 in 1.6 min** |
| `bun run check` (repo root) | **34/34 tasks**, exit 0 — before and after the merge |
| Launcher provisioning | `bun run --cwd packages/core build:sandbox-launcher`, exit 0 |

The screenshots the suite captured for this candidate are under
`doc/audit/screenshots/script-execution/<run>-d63c1be/` and `doc/audit/screenshots/application/<run>-d63c1be/`;
each run directory carries its own `run.json` naming the commit and the scenarios.

## 5. Not verified — stated, not claimed

- **macOS**: no host. Nothing in this package ran on macOS.
- **Packaged application** (SE-23 / SCR-38): the dev build was exercised; no packaged artifact was built
  or driven for this candidate.
- **Stress programme** (§25, 330 iterations): **0 executed**. The suites above run each scenario once;
  `SCRIPT-DESKTOP-K` performs 3 approve/cancel cycles, not 30.
- **UI surfaces** for To-Do, Execution History, Security Audit and Task Replay: the backend records exist
  and the tool card / Response Changes / File Activity panels were exercised, but those four surfaces
  were not driven in this pass.
- **GitHub Actions**: every check run on this branch ends after 2–3 s with **0 steps** (account-level
  Actions failure), so CI gives no signal.
- **Launcher build is a prerequisite, not a product step**: a fresh worktree has no
  `packages/core/native/windows-sandbox/bin/openbots-sandbox.exe` (git-ignored), and without it every
  confined command is refused. CI builds it (`.github/workflows/test.yml:180`); a developer must run the
  documented command once. This is reported, not wired into the test scripts.
