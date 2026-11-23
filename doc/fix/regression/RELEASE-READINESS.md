# WP-R11 Release Readiness

**Decision: NOT READY — WP-R11 remains BLOCKED.**

Final acceptance evidence: `R11-FINAL-ACCEPTANCE.md`. This pass closed the capability-enforcement P0 at
back-end, so that section's WP-R08 row below is superseded by the matrix there; the decision is unchanged
because macOS and soak cannot run and Gate F has two confirmed UI-state failures.

The candidate is traceable (`6810d830`), builds, passes `bun run check`, and the real Electron crash/quit
lifecycle is verified. That is not enough for release readiness under the package's own acceptance rules.

## Gate-by-gate

| Acceptance criterion | Result | Basis |
| --- | --- | --- |
| WP-R07 mandatory functionality integrated | **PARTIAL** | hold, selective revert and undo exist and their tests pass; prompt edit is UI-only and untested; checkpoint resume and queue-crash recovery untested |
| WP-R08 capability enforcement and lifecycle pass | **FAILED** | journal exists but the host never enforces it (P0); lifecycle suites pass |
| WP-R10 required intelligence tools pass | **PARTIAL** | indexing and caller analysis pass; no JDT LS, no log/stack RCA, no persisted graph |
| Core regressions resolved or formally non-blocking | **FAILED** | open failures in OAuth, sandbox watchdog, session identity, ModelsDev |
| Server regressions resolved | **FAILED** | 18 failures open |
| No unresolved P0 defects | **FAILED** | D1 extension capability escalation |
| Security boundary tests pass | **PARTIAL** | sandbox/folder/capability-journal tests pass; escalation possible because enforcement is unwired |
| Real Electron workflows pass | **PARTIAL** | 2/2 lifecycle scenarios pass; the 14-workflow matrix not executed |
| Windows verification | **PARTIAL** | startup, crash, quit, launcher, folders verified; UI matrix not driven |
| macOS verification | **BLOCKED** | no host |
| Crash recovery | **PARTIAL** | idle crash verified; crash-with-queued-work not tested |
| Stress and soak | **NOT TESTED** | 1,550 iterations / 8-hour soak not run |
| Evidence reproducible | **YES** | commands and extracts committed under `doc/fix/regression/evidence/2026-11-23/` |
| No confirmed data-loss defect | **UNKNOWN** | no data-loss scenario was exercised; cannot claim absence |

## Blocking items to close before WP-13

1. **Wire capability enforcement** (D1): approval at install/enable, persistence of the journal, and
   `Capabilities.assert` at every privileged host/SDK operation, with an Electron negative test.
2. **Fix or explicitly re-baseline** the open core/server failures (D10–D14); none may be silently skipped.
3. **Run the Electron workflow matrix** (Stop → Hold → Resume → Edit → Cancel → Revert → Undo, extensions,
   intelligence, browser, OAuth, MCP/UTCP, multi-agent, restart).
4. **Run crash recovery with queued and cancelled work.**
5. **Run the approved soak** and record iterations, duration, memory.
6. **Run macOS** on real hardware or mark the platform unsupported for this release.

## What this pass improved

- Two product defects fixed with tests: platform-correct CLI path resolution and `openbots-go` free-model
  disabling.
- Roughly 40 stale/flaky failures corrected without weakening the assertions' intent.
- Real Electron lifecycle verified on Windows, including AppContainer ACL and crash teardown.
- The launcher question settled: packaging and CI already provision it; only a fresh development worktree
  lacked it.
- Launcher/ripgrep provisioning gaps identified as environment setup, with reproducible commands.
