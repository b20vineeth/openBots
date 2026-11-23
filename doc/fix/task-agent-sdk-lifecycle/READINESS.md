# WP-R04 readiness

Branch `fix/OB-task-sdk-lifecycle`, base `origin/main@35f28a08`, HEAD `35f28a08` + this work package's commits.
Captured 2026-11-22.

## Verdict

**BLOCKED — not merge-ready.** Four of the nine baseline failures are resolved and verified with a clean 143-test
regression; five remain open in the SDK instance lifecycle, and every mandatory gate that needs a packaged desktop
build, a crash harness or a non-Windows host was not executed.

## What is ready

| Item | Evidence |
| --- | --- |
| Task verification status is accurate (AG-01) | `task-store` + `task-lifecycle`, 29/29; `verification.test.ts` 10/10 |
| Subagent completion no longer triggers planning (AG-02, AG-03, AG-04) | `subagent-lifetime` 0/3 → 3/3; requests 8 → 2 |
| Parent-child correlation, one notice per child (AG-09) | same suite, including location eviction and cancellation |
| No regression in the surrounding runtime | 143 pass / 0 fail across 10 files; core typecheck clean |
| Minimal, reviewable change | 2 files edited, 1 module added; no test or assertion changed |

## What blocks the work package

1. **SDK instance lifecycle (AG-06, AG-07, AG-08)** — five failing cases; the fix needs the session middleware split into
   access-gate and provision, which re-types every session endpoint. Designed in `SDK-LIFECYCLE.md` §4, not landed.
2. **Desktop integration (AG-13)** — no packaged build on this host, so T24 and the UI evidence are absent.
3. **Crash recovery and restart (AG-11)** — the recovery harness is blocked (WP-R03 A11).
4. **Stress loops** — none executed; see `STRESS-TEST-REPORT.md`.
5. **Cross-platform (AG-14)** — no macOS or Linux host.
6. **Provider fallback / manual model selection (T17, T18)** — not executed; the existing fallback code was reviewed but
   not exercised.
7. **Isolation suites (T19, T20)** — not executed in this pass.

## Recommendation

Do not merge as a fix for the nine failures. It may be merged only as a partial improvement with the SDK items tracked
explicitly, or the SDK middleware refactor should land first so the nine are actually closed. WP-R05 must not start on
this branch.
