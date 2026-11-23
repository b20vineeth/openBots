# WP-R11 Final Acceptance — Evidence-Backed Decision

**Decision: BLOCKED — NOT READY FOR WP-13.**
Mandatory verification cannot complete (no macOS host, no soak window), and confirmed defects remain
(two real-Electron UI-state mismatches, no approval UI, project-scoped grants unimplemented).
Every number below was produced in this pass, on this host, from the candidate named here.

## 1. Repository and candidate

| Item | Value |
| --- | --- |
| Repository | `b20vineeth/openBots` |
| `origin/main` at verification | `6810d83012dd5ed8a38dc45279c9ff1ccf51c1d7` (Merge PR #165), fetched fresh |
| Integration candidate | branch `fix/OB-r11-closure` in `.worktrees/OB-r11-closure` |
| Candidate base | `origin/main` @ `6810d830` |
| Candidate commits | `7751d457` (P0 repairs + reports), `53f267cc` (report status), `47217338` (capability enforcement, E2E fixture repair, this report) |
| Push | `origin/fix/OB-r11-closure` at `47217338`, confirmed with `git ls-remote` |
| PR | **none** — the GitHub CLI is not installed on this host; open one at `https://github.com/b20vineeth/openBots/pull/new/fix/OB-r11-closure` |
| Merged? | **No.** `git merge-base --is-ancestor origin/fix/OB-r11-closure origin/main` → false |
| Unrelated changes in the source checkout | none; source checkout still on `fix/OB-project-folder-icons` with its pre-existing untracked files |
| Host | Windows 11 Home 10.0.26300 x64, 15.72 GB |
| Runtime | Bun 1.4.4, Node 24.14.1, Electron 44.9.1 |

**Main is not verified.** The P0 repairs required for acceptance exist only on the candidate branch.
Acceptance therefore applies to `fix/OB-r11-closure` on top of `6810d830`, and WP-13 must start from a
merge of that branch, not from `main` as it stands.

Merged PRs on `main`: #160 (lifecycle P0), #161 (extension SDK), #162 (code intelligence), #163 (P0
verification), #164 (R11 regression docs), #165 (R13 release docs). Nothing outstanding that carries
WP-R07/08/10/11 code: the feature branches are ancestors of `main`. The only branch ahead of `main`
that matters to this gate is the candidate itself.

## 2. What this pass changed

The previous R11 pass left one P0 open: capability enforcement was implemented but unimported. This
pass closed it at the backend, and repaired two stale Electron fixtures.

- `packages/desktop/src/main/extension/policy.ts` (new) — maps each privileged host accessor to a
  manifest permission and returns an audited decision.
- `packages/desktop/src/main/extension/host.ts` — activation now requires every declared permission
  to be approved; `storage`/`stores`, `cli`, `serverEndpoints`, `embeds` and `lifecycle.restart`
  enforce at access; `grant`/`revoke` persist and audit. Built-ins remain trusted by installation.
- `packages/desktop/src/main/extension/capabilities.ts` — `allowed`/`denied` audit actions, optional
  project field, bounded audit (512 entries).
- `packages/desktop/src/main/extension/policy.test.ts` (new) — 8 backend tests.
- `packages/desktop/e2e/execution/execution.spec.ts`, `e2e/tabs/tabs.spec.ts` — create their project
  with a real source folder, the product's precondition for a new chat. No assertion was relaxed.
- `doc/fix/regression/*` — reports and tracker updated with this pass's evidence.

## 3. P0 acceptance matrix

| Gate | Required | Result | Evidence |
| --- | --- | --- | --- |
| A | WP-R07 Stop/Hold/Resume/Edit/Cancel/Revert/Undo | **PARTIAL** | hold + selective revert/undo unit suites pass (1 + 2), queue E2E suite not run this pass, prompt editing unexercised, checkpoint resume not driven |
| B | WP-R08 SDK, enforcement, lifecycle | **PARTIAL — enforcement now real** | 77 desktop extension tests pass incl. 8 new policy tests; activation gate + five accessors enforced; no E2E installs an extension; no approval UI |
| C | WP-R10 code intelligence, Java, SQL, agent tools | **PARTIAL** | 26 index/callers/references tests pass; no JDT language server, no SQL analysis tool found, no log/stack RCA |
| D | Core and server suites | **FAIL** | core: 7,535/165 baseline, clean run incomplete at 57 (host restart); server: **151 pass / 13 fail** |
| E | Security sandbox and project authorization | **PARTIAL** | filesystem-scope + security 51 pass; capability escalation now denied in backend tests; 12 negative cases only partly exercised (see §6) |
| F | Real Electron workflows | **PARTIAL — 27 scenarios pass** | lifecycle 2, execution 6, tabs 10, file-activity 5, script-recovery 2; permission 1 fail, plan 2 pass/1 fail |
| G | Windows and macOS | **WINDOWS PARTIAL / macOS BLOCKED** | Windows artifacts above; no macOS host |
| H | Crash recovery, stress, performance | **PARTIAL / NOT TESTED** | crash teardown + normal quit pass in real Electron; soak not run |
| I | CI and release candidate integrity | **PARTIAL** | `bun run check` 34/34 exit 0; PR and CI not run (no PR: `gh` absent; no push of this pass yet) |

## 4. Commands and results (this pass)

| Command | Working dir | Result |
| --- | --- | --- |
| `bun run check` | candidate root | **exit 0**, 34/34 turbo tasks |
| `bun test src/main/extension` | `packages/desktop` | **77 pass / 0 fail** (69 existing + 8 policy) |
| `bun test` | `packages/server` | **151 pass / 13 fail**, 170 tests / 50 files, 172.10 s, exit 1 |
| `electron-vite build` + Playwright | `packages/desktop` | build exit 0 |
| `playwright test e2e/lifecycle` | `packages/desktop` | **2 passed** (27.7 s) — after the enforcement change |
| `playwright test e2e/execution` | `packages/desktop` | **6 passed** (59.8 s) after fixture repair; first run failed on the project-folder dialog |
| `playwright test e2e/tabs` | `packages/desktop` | **10 passed** (30.2 s) after fixture repair |
| `playwright test e2e/file-activity` | `packages/desktop` | **5 passed** (25.1 s) |
| `playwright test e2e/script-recovery` | `packages/desktop` | **2 passed** (1.2 m) |
| `playwright test e2e/permission` | `packages/desktop` | **1 failed**, 5 did not run (serial stop) |
| `playwright test e2e/plan` | `packages/desktop` | **2 passed / 1 failed**, 7 did not run |

Runs are serial and a failure stops the remainder, so "did not run" is a consequence of the first
failure, not a separate result. Logs: `.r11-evidence/e2e-suite.log`, `e2e-rerun.log`,
`server-final.log`, `check3.log` (working evidence, not committed).

## 5. Remaining failures

### Server (13)
Single-use ticket returns 403; Git provider selection/501; agents API create/update/delete; Git init in a
markerless project and location refresh; same-directory session isolation selector; plugin API lifecycle;
project permission decisions report; LocationNotFound recovery; pending-request routing; CLI catalogs
without credentials; HttpApi Basic auth parity; session view error. These are the D14 cluster, reduced
from 18 by the free-model fix; each is a real endpoint/contract mismatch, not a skip.

### Core
No clean full total exists: the only clean run was terminated by an infrastructure restart at 57
recorded failures. Focused post-fix suites are green (see §4); the 8 remaining `session-runner`
failures are pre-existing (present in the baseline extract) and belong to runner interruption
semantics, not to this work package.

### Real Electron (2)
1. **Permission card never reports `data-state="approved"`** — it goes `executing` → `completed`, while
   its accessible label reads "Terminal execution — Approved". The approval is applied, the transitional
   state is not observable. Product/test disagreement about state vocabulary.
2. **Completed to-do checklist does not collapse** — the panel stays `data-open="true"` with
   `data-complete="true"` and `data-state="warning"`. Either the collapse-on-settle behaviour regressed,
   or the warning state is correct and the scenario's assumption is stale. A warning on a complete
   checklist is itself suspicious.

Neither is data loss or a security boundary. Both are confirmed as observed application behaviour
(screenshots in `e2e/*/artifacts/results/...`), recorded as D22/D23, and block a "READY" claim because
Gate F requires the workflows to pass.

## 6. Security verification

| Negative case | Result | Basis |
| --- | --- | --- |
| Unauthorized workspace access | **PASS (scoped)** | `filesystem-scope` + security suites, 51 pass |
| Removed-project execution | **NOT TESTED** this pass | no scenario driven |
| Project boundary violations | **PASS (scoped)** | same 51 tests; refusal carries a reason and a driver |
| Credential exposure | **NOT TESTED** this pass | — |
| Secret redaction | **NOT TESTED** this pass | — |
| Extension capability escalation | **ENFORCED, backend-tested** | undeclared denied even when granted; unapproved blocks activation; revocation immediate; 8 policy tests |
| Unauthorized network access | **NOT TESTED** this pass | — |
| Subprocess restrictions | **PARTIAL** | launcher + AppContainer ACL exercised by lifecycle E2E; no negative subprocess scenario |
| Script modification after approval | **NOT TESTED** this pass | — |
| Unsafe file rollback | **PASS (scoped)** | selective revert/undo suites, 2 pass |
| Prompt injection | **NOT TESTED** this pass | — |
| Browser session isolation | **NOT TESTED** this pass | browser E2E not run |

Enforcement for capabilities is in the main process, not the UI: the refusal is thrown by the host
before an accessor yields a value, and it is journaled. Scope limits are stated in D21 (grants are app
scoped) and D20 (no approval screen).

## 7. Electron evidence

Screenshots and traces were captured by the suites under `packages/desktop/e2e/<suite>/artifacts/`
(`exec-b-tool-activity`, `todo-10-inline-checklist`, tab and permission captures, failure PNGs). They
are artifacts of the run, **not** visually reviewed by me in this pass; only their assertions were.

## 8. Windows verification

Real Windows host, real Electron, real backend: startup and project creation (execution/tabs
harnesses), streaming answers, tool activity, plans, file activity, script recovery, crash teardown
(2.3 s) and clean quit (982 ms), AppContainer ACL grant on the Electron dist. Sandbox launcher built and
packaged by CI/packaging config (`test.yml`, `electron-builder.config.ts`), classified dev-setup only.

## 9. macOS verification

**BLOCKED.** No macOS host is attached to this environment. Startup, window controls, provider/model
selector, workspace permissions, browser automation, agent execution, process cleanup and restart are
all unverified on macOS. Nothing here may be read as macOS evidence.

## 10. Crash recovery and stress

Crash recovery: verified for an idle session — a killed Electron process tears down in 2.3 s and the app
restarts cleanly. Crash with queued work, checkpoint resume after a mid-run kill, and queue restoration
were **not** driven.

Stress and soak: **NOT TESTED.** The 1,550-iteration / 8-hour soak, repeated create/cancel, queue
stop/resume loops, concurrent conversations, extension lifecycle churn, browser tab cleanup and
large-repository indexing with memory/CPU monitoring were not executed in this pass. No iteration
counts or durations can be reported because none ran.

## 11. Release candidate integrity

- Mandatory P0 fixes present in the candidate: yes, including the newly wired capability enforcement.
- Required tests pass: **no** — server 13, core incomplete, 2 Electron scenarios.
- Unresolved security defects: none proven in the exercised areas; large parts of the matrix untested.
- Known data-loss defects: none observed.
- CI workflows: **not executed for this candidate** (no PR, `gh` unavailable). `bun run check` passes.
- Branding: no rebrand regression found in the exercised flows; server tests still show rebrand-path
  drift (`x-opencode-directory`, `/opencode` suffix), which is a correctness issue, not branding.
- Runtime dependencies: launcher built in this worktree and provisioned by CI/packaging; ripgrep is a
  host/CI dependency, absent here by default.
- User files: no unauthorized writes; E2E uses temp profiles and artifact directories.
- Marketplace: untouched.
- Traceability: all changes are committed on the candidate branch; `main` is unchanged.

## 12. Remaining defects

D10 auto-OAuth pending; D11 watchdog race; D12 ModelsDev remote-catalog tests; D13 session identity and
shell timeouts; D14 13 server failures; **D20 no capability approval UI**; **D21 grants not
project-scoped**; **D22 permission card state**; **D23 to-do collapse**. D1 is fixed at the backend.

## 13. Status

**BLOCKED.** Two mandatory gates cannot be completed in this environment (macOS, soak), and the
candidate is not otherwise ready: Gate F has two confirmed failures, Gate D has 13 server failures and
no clean core total, and Gate B still lacks an approval surface. WP-13 must not start.

*Not checked by me: macOS behaviour of any kind, packaged installer installation, the 14-workflow
Electron matrix beyond the suites listed, and the soak. Screenshots were captured by tests but not
visually reviewed.*
