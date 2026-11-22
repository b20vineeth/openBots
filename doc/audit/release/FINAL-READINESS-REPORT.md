# OpenBots P0 — Final Integration Verification and Release Readiness

Date: 2026-11-22. Repository: `b20vineeth/openBots` (private).
Base: `origin/main` at `c0abdb8d` (`Merge pull request #130`).

## Verdict

**Not release-ready.** Script approval, junction containment, challenge detection and
Gate 2 drive ownership are corrected and have regression evidence. Post-crash
script recovery still fails, the File Activity panel still does not mount, and
cancellation is unimplemented. Browser managed-tab and CAPTCHA acceptance are
implemented but unverified end-to-end. CI cannot run any job (billing
restriction), so no source-level CI result exists for these branches.

## Branches and pull requests

| Ref | HEAD | Base | Mergeable | Purpose |
| --- | --- | --- | --- | --- |
| `origin/main` | `c0abdb8d` | — | — | merged PR #129/#130 baseline |
| PR #129 `feature/OB-script-execute-hardening` | `8b28d65d` (remote) | — | merged | reported PR, unchanged |
| PR #130 `fix/OB-browser-popups` | `17613cd0` (remote) | — | merged | reported PR, unchanged |
| PR #131 `fix/OB-script-authorization` | `e3590738` + this report commit | `main` | clean | script approval + file activity recording |
| PR #132 `fix/OB-browser-captcha` | `f5887581` | `main` | clean | popup tabs + verification challenge |
| PR #133 `fix/OB-gate2-ledger` | `412ab9b2` + sandbox fix | `main` | clean | transactional drive allocation |

Local integration branch `integration/p0-final` merges all three in order
(#131 → #132 → #133) with **no conflicts**. It is not published and not merged
into `main`.

## Integration verification

| Check | Result |
| --- | --- |
| Three-way merge conflicts | none |
| `bun typecheck` (integrated core) | 2,126 files, 0 errors (7.7s), exit 0 |
| `change-set.test.ts` | 14 pass |
| `permission-risk.test.ts` | 13 pass |
| `sandbox-drive.test.ts` (integrated, includes Gate 2 cases) | 20 pass, 0 fail |

The integration worktree was created from `origin/main`; no security control was
removed to make the branches combine.

## Defect matrix

| ID | Defect | Status | Evidence / remaining issue | Release impact |
| --- | --- | --- | --- | --- |
| D01 | Script permission request never rendered | Fixed and verified | SCRIPT-DESKTOP-H pass (20.3s) | blocks script use |
| D02 | Python source treated as shell command | Fixed and verified | `critical.ts`/`risk.ts`; permission-risk 13 pass | — |
| D03 | Destructive script permanently approvable | Fixed and verified | `save: []`, risk floor high, denial test in H | — |
| D04 | Post-crash execution recovery | **Open** | See "Recovery evidence" | blocks Phase B |
| D05 | Cancellation reported as failure | **Open** | no cancelled tool status; not implemented | affects queue/task status |
| D06 | File Activity for scripts | **Partially fixed** | Tool part now records `acceptance-artifact.txt` (`ChangeSet.reconcile` fix); SCRIPT-DESKTOP-A still finds no mounted summary | evidence gap |
| D07 | Junction containment test | Fixed and verified | real junction created, denial asserted, cleanup; 1 pass (17.4s) | — |
| D08 | Gate 2 drive allocation | Fixed and verified (2 cases infrastructure-blocked) | 20 unit pass; integration 2 pass / 2 blocked by host letter exhaustion | host-specific |
| D09 | Electron launch ACL | Fixed for tests; installer fix absent | AppContainer package ACE without `ALL APPLICATION PACKAGES`; e2e grants `*S-1-15-2-1:(OI)(CI)(RX)` on Electron dist only | packaging follow-up |
| D10–D13 | Popup tabs, inventory, targeting | Implemented, **not verified** | `pane.ts` adoption + destroy cleanup; harness still tests legacy popup windows | browser acceptance gap |
| D14–D16 | CAPTCHA notice, pause/resume | Implemented, **not verified end-to-end** | exact notice + four actions + seven states; live Google NOT TESTED | automation safety gap |
| D17 | Challenge detection scope | Fixed and verified (unit) | tightened paths/frames; 40 tests pass | — |
| D18 | Google authentication compatibility | **Not tested** | requires a live account flow | unknown |
| D19 | macOS behaviour | **Not tested** | no macOS host | platform gap |
| D20 | CI verification | **Infrastructure blocked** | every check run failed before start with a billing annotation | no CI signal |

## Recovery evidence (D04)

`SCRIPT-RECOVERY-A` still fails, but the failure moved and is now precisely
recorded:

1. The long script runs, the application and backend are killed, and the same
   profile is relaunched.
2. Reclamation of the dead execution's staging directory succeeds and the child
   process is gone.
3. The follow-up prompt reaches the provider and its approval card is answered.
4. The follow-up tool part remains `status: "running"`, `executed: false`,
   `metadata: {}`, while the Session reports `outcome: "succeeded"` and goes
   idle. No script process starts, no error is recorded, and the test times out
   waiting for a terminal tool state.

A real freeze found on the way is fixed: reclaiming a stale drive whose target
was deleted called `subst <drive> /d` without a bound, blocking the backend event
loop (`server thrashing detected`, 1.6 GB RSS, `fetch failed`). The call is now
bounded to 10 s, and a letter that is still mapped keeps its ledger entry instead
of losing its ownership record.

`SCRIPT-RECOVERY-B` was not completed.

## Startup, security, performance

- The isolated Electron application launches, starts its backend, shows the
  shell, and restores the project and conversation in every script run above.
  Startup was not instrumented separately, so **cold/warm startup times are NOT
  MEASURED**.
- Project isolation is exercised by every E2E scenario (each uses its own
  isolated profile and project). Project removal revocation was **not** tested.
- OB-ENV credential redaction and script credential grants were **not**
  re-verified in this pass beyond the existing suites.
- No performance, memory, or CPU numbers are reported: none were measured.
- macOS: NOT TESTED.

## CI

All check runs on `e3590738`, `f5887581` and `412ab9b2` concluded
`failure` within 1–2 seconds. Annotations on `unit (linux)`,
`add-contributor-label` and `check-compliance` read: *"The job was not started
because recent account payments have failed…"* — a **billing restriction**, not
a source, build or test failure. No required check was disabled and no billing
setting was changed.

## Screenshots

- `doc/audit/script-execution/screenshots/script-approval-pending.png`
- `doc/audit/script-execution/screenshots/script-approval-denied.png`
- `doc/audit/script-execution/screenshots/script-approval-approved.png`
- Recovery captures (`crash-script-running.png`, `crash-after-restart.png`,
  `crash-new-execution.png`) document the current failure, not a pass.

## Merge sequence (recommended, not executed)

1. PR #133 (Gate 2 foundation) after the two blocked integration cases are
   re-run on a host with free drive letters.
2. PR #131 after D04 and the File Activity panel assertion pass.
3. PR #132 after managed-tab/CAPTCHA acceptance exists in the harness.

None of the three should merge while D04, D05, D06 and the browser acceptance
gaps remain, and CI cannot provide a signal until the billing restriction is
resolved.
