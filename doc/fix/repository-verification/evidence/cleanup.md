# Verification report — PASSED

- Groups: cleanup
- Base: `origin/main` (merge base `397d35dac7`)
- Host: win32, Node v24.14.1, Playwright present
- Concurrency 3, per-command timeout 1800s
- Started 2026-11-22T21:23:33.248Z, finished 2026-11-22T21:23:34.881Z, duration 1.6s

## Stages

| # | Stage | Status | Passed |
| --- | --- | --- | --- |
| 1 | preflight | NOT RUN | 0/1 |
| 2 | dependencies | NOT RUN | 0/1 |
| 3 | lint | NOT RUN | 0/2 |
| 4 | typecheck | NOT RUN | 0/1 |
| 5 | unit tests | NOT RUN | 0/7 |
| 6 | integration tests | NOT RUN | 0/3 |
| 7 | security tests | NOT RUN | 0/2 |
| 8 | CLI build | NOT RUN | 0/3 |
| 9 | desktop build | NOT RUN | 0/3 |
| 10 | Electron e2e | NOT RUN | 0/3 |
| 11 | packaged application | NOT RUN | 0/2 |
| 12 | process and resource cleanup | PASSED | 1/1 |

## Steps

| Stage | Step | Status | Duration | Source | Detail |
| --- | --- | --- | --- | --- | --- |
| 1 | environment | NOT RUN | 0s | WP-R01 preflight (no workflow job) | not selected; run with --group preflight |
| 2 | dependencies | NOT RUN | 0s | setup-bun action / desktop vendor job | not selected; run with --group deps |
| 3 | lint | NOT RUN | 0s | check.yml / typecheck | not selected; run with --group check |
| 3 | lint-changed | NOT RUN | 0s | check.yml / lint changed files | not selected; run with --group check |
| 4 | typecheck-tsc | NOT RUN | 0s | check.yml / typecheck | not selected; run with --group check |
| 5 | client-generated | NOT RUN | 0s | test.yml / unit (linux) | not selected; run with --group unit |
| 5 | codemode-publish | NOT RUN | 0s | test.yml / unit (linux) | not selected; run with --group unit |
| 5 | effect-rule-tests | NOT RUN | 0s | test.yml / unit (linux) | not selected; run with --group unit |
| 5 | effect-simplifications | NOT RUN | 0s | test.yml / unit (linux) | not selected; run with --group unit |
| 5 | protocol-generated | NOT RUN | 0s | test.yml / unit (linux) | not selected; run with --group unit |
| 5 | sdk-package | NOT RUN | 0s | test.yml / unit (linux) | not selected; run with --group unit |
| 5 | unit-tests | NOT RUN | 0s | test.yml / unit | not selected; run with --group unit |
| 6 | integration-session | NOT RUN | 0s | server integration suites (no workflow job) | not selected; run with --group integration |
| 6 | integration-task-events | NOT RUN | 0s | server integration suites (no workflow job) | not selected; run with --group integration |
| 6 | search-core | NOT RUN | 0s | test.yml / search | not selected; run with --group integration |
| 7 | isolation | NOT RUN | 0s | server isolation suites | not selected; run with --group security |
| 7 | security-suite | NOT RUN | 0s | repository security gate (no workflow job) | not selected; run with --group security |
| 8 | cli-build | NOT RUN | 0s | test.yml / build | not selected; run with --group build |
| 8 | node-build | NOT RUN | 0s | test.yml / build (Node 26.4.0) | not selected; run with --group build |
| 8 | workspace-libraries | NOT RUN | 0s | test.yml / build (linux) | not selected; run with --group build |
| 9 | desktop-build | NOT RUN | 0s | test.yml / desktop and desktop vendor | not selected; run with --group desktop |
| 9 | desktop-splash | NOT RUN | 0s | test.yml / desktop (windows) | not selected; run with --group desktop |
| 9 | desktop-vendor | NOT RUN | 0s | test.yml / desktop vendor (windows, macOS) | not selected; run with --group desktop |
| 10 | e2e-app | NOT RUN | 0s | test.yml / e2e suite | not selected; run with --group e2e |
| 10 | e2e-app-components | NOT RUN | 0s | test.yml / e2e suite | not selected; run with --group e2e |
| 10 | e2e-session-ui | NOT RUN | 0s | test.yml / e2e suite | not selected; run with --group e2e |
| 11 | packaged-cli | NOT RUN | 0s | WP-R01 packaged application stage | not selected; run with --group packaged |
| 11 | packaged-desktop | NOT RUN | 0s | WP-R01 packaged application stage | not selected; run with --group packaged |
| 12 | resource-cleanup | PASSED | 0s | WP-R01 cleanup stage | no OpenBots-owned process, temporary directory or sandbox drive appeared during the run |

## Notes

- A stage is FAILED if any selected step failed, BLOCKED if any was blocked, SKIPPED if any was skipped,
  and NOT RUN when no step of it was selected. An unselected stage is never reported as passed.
- A timeout is BLOCKED, not FAILED: the command produced no verdict.
- An out-of-memory exit is BLOCKED with the concurrency and heap remediation.
- This mirrors the workflow commands, not the GitHub-hosted platform matrix.
