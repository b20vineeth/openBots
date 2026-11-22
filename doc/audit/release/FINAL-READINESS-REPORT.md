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
| D04 | Post-crash execution recovery | **Resolved on Windows** | SCRIPT-RECOVERY-A/B pass; settlement invariant rejects success with a running tool | — |
| D05 | Cancellation reported as failure | **Resolved (tool result)** | interrupted/declined tools classify `cancelled`; SCRIPT-DESKTOP-D pass | — |
| D06 | File Activity for scripts | **Resolved on Windows** | SCRIPT-DESKTOP-A mounts summary and panel names `acceptance-artifact.txt` | modified/deleted desktop shots missing |
| D07 | Junction containment test | Fixed and verified | real junction created, denial asserted, cleanup; 1 pass (17.4s) | — |
| D08 | Gate 2 drive allocation | Fixed and verified (2 cases infrastructure-blocked) | 20 unit pass; integration 2 pass / 2 blocked by host letter exhaustion | host-specific |
| D09 | Electron launch ACL | **Fixed in packaging; installer E2E blocked** | Installer now grants `S-1-15-2-1` (ALL APPLICATION PACKAGES) and `S-1-15-2-2`; `afterPack` grants the unpacked build. Packaged app reaches renderer and hardened prefs. NSIS compression failed with `Internal compiler error #12345: error creating mmap` on this host | installer not run |
| D10–D13 | Popup tabs, inventory, targeting | **Harness verified; production pane not accepted** | 54 browser E2E pass against production page/popup implementations. The harness card is not the shipped right-side pane, and packaged launch did not reach the shell/backend-ready state | browser acceptance gap |
| D14–D16 | CAPTCHA notice, pause/resume | Implemented, **not verified end-to-end** | exact notice + four actions + seven states; live Google NOT TESTED | automation safety gap |
| D17 | Challenge detection scope | Fixed and verified (unit) | tightened paths/frames; 40 tests pass | — |
| D18 | Google authentication compatibility | **Not tested** | requires a live account flow | unknown |
| D19 | macOS behaviour | **Not tested** | no macOS host | platform gap |
| D20 | CI verification | **Infrastructure blocked** | every check run failed before start with a billing annotation | no CI signal |

## Recovery evidence (D04)

`SCRIPT-RECOVERY-A` and `SCRIPT-RECOVERY-B` now pass on the real application
(47.2 s and 52.3 s). The app and backend are killed during a long script, the same
profile is relaunched, the abandoned execution is reclaimed, and the follow-up
script runs to a verified result. `SCRIPT-RECOVERY-B` proves a second live
instance's execution is left untouched. The settlement invariant additionally
refuses to publish `Execution.Succeeded` while any tool is still running, so the
earlier stuck-tool signature becomes a visible failure rather than a false
success.

A real freeze found on the way is fixed: reclaiming a stale drive whose target
was deleted called `subst <drive> /d` without a bound, blocking the backend event
loop (`server thrashing detected`, 1.6 GB RSS, `fetch failed`). The call is now
bounded to 10 s, and a letter that is still mapped keeps its ledger entry instead
of losing its ownership record.

The earlier stuck-tool signature is covered by two regression tests in
`packages/core/test/session-execution.test.ts` (42 pass).

## Browser evidence (2026-11-22)

Command (from `packages/desktop`): `bun run test:e2e:browser` after
`bun run e2e/browser/build.ts`, or `npx playwright test --config
e2e/browser/playwright.config.ts`.

| Group | Result |
| --- | --- |
| Acceptance scenarios 1–4, 6, 8 | **6 pass** |
| Embedded browser layout, input, history, OIDC, handoff | **33 pass** |
| Popups, opener session, budget, refused scheme, retry | **6 pass** |
| Zoom, auto-fit, per-site choice | **8 pass** |
| Browser process metrics | **1 pass** |
| Packaged application | **2 pass / 3 fail** — hardened preferences and the shipped pane/operations archive pass; the shell never becomes backend-ready (`Couldn't start OpenBots`, retry screen), so the three lifecycle tests fail |
| Installer | **skip** — opt-in; NSIS build failed before producing a runnable installer (`mmap` compiler error) |

This is real Chromium driving real pages through the production `createBrowserPage`
and `createBrowserPopups`; it is not a screenshot or a mock. It does **not** close
D10–D13, because the harness mounts `session-ui`'s embedded card while the shipped
app presents the right-side browser pane, and no packaged-pane scenario completed.
The five failures are recorded as failures, not as skipped or passed.

### D09 correction

Electron 44 refuses to start when the installed directory has an AppContainer ACE
but no `ALL APPLICATION PACKAGES` (`S-1-15-2-1`) entry. The NSIS include only granted
`S-1-15-2-2`. It now grants both, and `electron-builder`'s `afterPack` applies the
same `S-1-15-2-1:(OI)(CI)(RX)` grant to the unpacked build so a packaged launch and
the packaging test exercise the installed ACL. The packaged application advanced
past the previous fatal ACL check and reached its renderer with sandbox,
context isolation, no Node integration and no webview tag.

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
- `doc/audit/script-execution/screenshots/script-file-activity.png` captures the
  mounted Response Changes panel for SCRIPT-DESKTOP-A.
- Recovery captures (`crash-script-running.png`, `crash-after-restart.png`,
  `crash-new-execution.png`) now accompany passing RECOVERY-A/B runs.

## Merge sequence (recommended, not executed)

1. PR #133 (Gate 2 foundation) after the two blocked integration cases are
   re-run on a host with free drive letters.
2. PR #131 now has passing D04, D05 and D06 desktop/recovery evidence.
3. PR #132 still needs managed-tab/CAPTCHA acceptance in the harness.

Runtime acceptance is no longer the blocker; the browser acceptance gap remains,
and CI cannot provide a signal until the billing restriction is
resolved.
