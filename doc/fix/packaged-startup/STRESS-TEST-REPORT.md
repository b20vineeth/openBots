# Stress and reliability — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Captured 2026-11-23.

## 1. Result: NOT EXECUTED

| Scenario | Proposed cycles | Executed | Result |
| --- | ---: | ---: | --- |
| Cold application startup | 20 | 1 | single pass (53.9 s) |
| Warm application startup | 20 | 0 | blocked by the reuse defect |
| Normal application shutdown | 50 | 0 | blocked — quit hangs |
| Installation and first launch | 5 | 1 | see `WINDOWS-INSTALLER-REPORT.md` |
| Uninstall and reinstall | 5 | 0 | not run |
| Application upgrade | 5 | 0 | no previous artifact |
| Backend crash and recovery | 20 | 0 | not run |
| Multiple application instances | 20 | 0 | not run |
| Profile isolation verification | 20 | 0 | the one scenario that exists fails deterministically |
| Packaged feature smoke tests | 20 | 0 | not run |

## 2. Why not

A 240 s-per-scenario packaged suite takes 9.6 minutes for six tests; the shutdown scenarios each consume the full 240 s
budget by hanging. Repeating a hang 50 times measures nothing except the timeout, and warm-startup repetitions cannot
run at all until the backend survives a quit. The honest order is:

1. fix shutdown/reuse (`PROFILE-ISOLATION.md`);
2. then run shutdown × 50, warm × 20, instances × 20 — roughly 40–60 minutes of suite time;
3. then cold × 20 and crash × 20 — the expensive group.

## 3. Resource observations (single run, not a leak test)

- 4 processes, 0.51 GB working set at the shell with no tabs.
- No process-count assertion was made before or after a quit, so "no leak" is **not** verified. The one quit that did
  complete left the app process count at 0 (`expect.poll(... running(exe) ...).toBe(0)` passed in scenario 2 before its
  later assertion failed).
