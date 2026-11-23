# Stress and reliability report — WP-R05

Branch `fix/OB-browser-auth`, base `origin/main@e8211fdf`. Captured 2026-11-22.

## 1. Result: NOT EXECUTED

The table below is the WP-R05 proposal. None of these runs were performed in this pass, so none may be read as passed.

| Scenario | Proposed cycles | Executed | Result |
| --- | ---: | ---: | --- |
| Browser tab creation and closure | 100 | 0 | not run |
| Browser navigation | 100 | 0 | not run |
| Popup creation and closure | 50 | 0 | not run |
| Multi-step automation | 20 | 0 | not run |
| Authentication callback processing | 50 | 0 | not run |
| Browser cancellation | 50 | 0 | not run |
| Browser session restoration | 20 | 0 | not run |
| Application restart | 20 | 0 | not run |
| Concurrent browser workflows | 20 | 0 | not run |

## 2. What was run instead

- One full browser E2E pass: **54 passed, 0 failed, 1.4 min**.
- Unit suites: 86 (pane), 91 (plugin), 40 (challenge detection) — all pass.

That is a single pass, which is enough to reconcile the reported 53/6/1 but **not** enough to claim stability for two
scenarios that were flaky earlier (typing + Enter submit; popup error/retry inside a full suite). Both passed in this run.

## 3. Cost of running the matrix

A single non-packaged E2E pass is 1.4 min at `workers: 1`; the harness relaunches Electron per file. Repetition counts of
100 would need roughly 30–60 min per scenario family, and the authentication and restart rows also need a controlled
identity provider and a packaged build (both absent). The realistic order is:

1. tab creation/closure and navigation at 100 cycles (cheap, local fixture);
2. popup and cancellation at 50 (cheap);
3. automation at 20 (needs the agent path);
4. authentication callback at 50 and session restoration/restart at 20 — **after** a local IdP and a packaged build exist.

## 4. Leak and state checks

No resource-leak assertion was made. Electron processes started by the run exited with the run; no assertion counted them
during execution, so "no process leak" is **not** verified (T25).
