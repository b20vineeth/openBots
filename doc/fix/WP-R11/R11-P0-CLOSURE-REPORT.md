# WP-R11 — P0 closure report

Base integration head: `666aabe4`. Repair head: `23165ba9`.

## Closed in this pass

| ID | Defect | Class | Correction | Verification |
|---|---|---|---|---|
| D-R11-06 | Quote/code-block/no-empty-update E2E fixtures created projects without a workspace root, so the mandatory `Project Folder Required` dialog blocked the composer | Test infrastructure | `createProjectAt` with a real temporary root in the three quote spec files | The same suites now reach the composer; 9 quote tests pass |
| D-R11-08 | Merged `code_log_analyze` was absent from both expected tool inventories | Integration | Added it to both lists in `packages/core/test/location-layer.test.ts` | `location-layer.test.ts`: 16 pass, 5 skip, 0 fail |
| D-R11-09 | Generated client was stale after Protocol/HttpApi merges | Integration | Re-ran `bun run generate` in `packages/client`; committed the one-line generated diff | `check:generated` passes; root check 34/34 |
| D-R11-10 | Quote cards and quote insertion could read a route-scoped composer that lagged a tab switch | Product, partial | Quote cards now read the active editor draft; insertion addresses the source conversation's draft explicitly | Composer/timeline unit 182/182, typecheck passes; **OB33-E2E-05 still fails** |
| D-R11-11 | Quote E2E navigation helper could report success while the previous conversation stayed open | Test infrastructure | Header title is asserted after opening a conversation | Navigation is now observable; no weakened assertion |

## Open P0 defects

| ID | Defect | Evidence | Why it blocks |
|---|---|---|---|
| D-R11-05 | A source conversation shows a quote card for its own user message after switching back from the injection conversation, asynchronously | `quote.spec.ts` OB33-E2E-05; screenshot in `packages/desktop/e2e/quote/artifacts/results/...` | Advanced chat navigation/OB-33 cannot be marked verified; the suite aborts and 5 tests do not run |
| D-R11-12 | Real extension permission workflow EXT-08 and installed renderer EXT-15 are not verified | No production 26-step run; execution boundary screen only | Secure extension runtime remains BLOCKED |
| D-R11-13 | AppContainer confinement launcher is absent on this host; build/test execution fails closed | `packages/core/test/build-run.test.ts` failure text | Build/test verification and sandbox acceptance BLOCKED |
| D-R11-14 | Background scheduler execution with the main application closed is unverified | Only scheduler model unit tests ran | Background execution remains BLOCKED |
| D-R11-15 | macOS regression is unexecuted | No host | Cross-platform readiness cannot be claimed |
| D-R11-16 | Required production scenarios D–L (recovery, revert, extension lifecycle, knowledge/code retrieval, documents, scheduler, cross-project isolation, crash recovery) were not run | This pass covered lifecycle, settings, plan, File Activity, browser-app and quote only | Production Electron E2E gate is PARTIAL |
| D-R11-17 | Performance, stress, soak and storage-management UI are unmeasured/unverified | No benchmark or soak output | Performance/storage P0 gates remain open |
| D-R11-18 | GitHub Actions jobs fail at start due account payment/spending limit | Workflow output | No CI result can be used as evidence |

## P1 defects carried

- Eight pre-existing `packages/core` `session-runner` failures (`"cancelled"` vs `"aborted"`, injected capability
  context). They exist on the baseline and were not introduced by the merged branches.
- The full core suite aborts without a final summary; 176 failures were previously recorded and are not all
  individually triaged.
- Server integration failures are environment-bound (CLI runtime absent, network/timeouts).

## Constraints honoured

No test was removed, no assertion was weakened, no sandbox/security control was disabled, and no force-push,
branch deletion or direct `main` merge was performed.
