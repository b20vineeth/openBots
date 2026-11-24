# WP-R11 — Windows regression

Host: Windows 11 x64, 12 logical processors. Repository worktree `D:\app\proj\openbots-dev\.w\verify`.
Branch `feature/OB-r11-integration`, head `23165ba9` (integration repair base `666aabe4`).
Runtime: Bun 1.4.4, Node.js v24.14.1, Electron 44.9.1, Java OpenJDK 21.0.12.1 LTS, Maven 3.9.6.

## Executed

| Area | Command | Result |
|---|---|---|
| Root typecheck/lint/generate | `bun run check` at repository root | 34/34 tasks successful; 0 type errors; 0 lint errors |
| Client generation | `packages/client`: `bun run generate`, `bun run check:generated` | pass |
| Core focused | `packages/core`: 18-file run | 375 pass, 5 skip, 9 fail; 1 new failure repaired, 8 pre-existing remain |
| Location/tool inventory | `packages/core`: `bun test test/location-layer.test.ts` | 16 pass, 5 skip, 0 fail |
| Scheduler model | `packages/core`: `bun test src/scheduler/model.test.ts` | 13 pass, 0 fail |
| Protocol | `packages/protocol`: `bun test` | 9 pass, 0 fail |
| Browser plugin | `packages/plugin-browser`: `bun test` | 92 pass, 0 fail |
| Composer/timeline unit | `packages/app`: `bun test --conditions=solid --isolate src/composer src/session/timeline` | 182 pass, 0 fail |
| Production lifecycle | `packages/desktop`: `playwright test --config e2e/lifecycle/playwright.config.ts` | 2/2 pass |
| Production settings | `packages/desktop`: `playwright test --config e2e/settings/playwright.config.ts` | 7/7 pass |
| Production plan/TODO | `packages/desktop`: `playwright test --config e2e/plan/playwright.config.ts` | 10/10 pass |
| Production File Activity | `packages/desktop`: `playwright test --config e2e/file-activity/playwright.config.ts` | 5/5 pass |
| Production browser | `packages/desktop`: `playwright test --config e2e/browser-app/playwright.config.ts` | 4/4 pass |
| Production quote/navigation | `packages/desktop`: `playwright test --config e2e/quote/playwright.config.ts` | 9 pass, 1 fail, 5 did not run |

## Verified behaviours

- Production application launches, reaches backend readiness and exits cleanly; backend process stops and the port
  is released (lifecycle suite).
- Settings navigation, extension execution-boundary screen, and persistence work in the production build.
- Plan/TODO lifecycle covers restart, narrow window and plan isolation.
- File Activity summary/panel, per-response changes, themes and stale-state clearing pass.
- Browser pane opens, navigates back/reloads, agent tools capture viewport/full-page screenshots, and popups become
  managed tabs.
- Project creation now requires a workspace folder; the quote fixtures were corrected to create real roots rather
  than bypassing the rule.

## Failed or unverified

- `OB33-E2E-05 a quoted draft survives chat switching and restart` fails: after opening the source conversation,
  a quote card for the source's own user message appears, while the injection conversation has the correct quote.
  This is recorded as D-R11-05 (P0). `OB33-E2E-06` through `OB33-E2E-10` did not run because the suite is serial.
- No packaged application or installer was produced, so packaged startup, CLI staging, AppContainer sandbox
  confinement, Windows notifications and installer behaviour are unverified.
- The memory leak / soak and concurrency matrices were not executed.

## Evidence

- Quote failure: `packages/desktop/e2e/quote/artifacts/results/quote-OB33-E2E-05-a-quoted-b6e40--chat-switching-and-restart/`
  (local Playwright artefacts; ignored by Git).
- Run manifest: `doc/audit/screenshots/.run.json` points at run `20261124T080639Z-666aabe`.
- Additional screenshot runs are under `doc/audit/screenshots/{plan,quote,file-activity,browser-app}/`.
