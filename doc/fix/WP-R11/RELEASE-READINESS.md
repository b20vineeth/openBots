# WP-R11 — release readiness decision

Integration branch `feature/OB-r11-integration`, repair head `23165ba9091de4320f7364551bf8979b39788480`,
based on `origin/main@9c1add58f7d4e9a2fa9838df1b34208df380ae2e`. Windows 11 x64, 2026-11-24.

# Status: NOT READY

Not `CONDITIONALLY READY`: a confirmed P0 chat-navigation defect, blocked extension/sandbox gates and the absence
of macOS verification are not acceptable non-blocking limitations. Not `READY FOR WP-13`.

## Current summary

| Category | Result |
|---|---|
| Integration candidate | `feature/OB-r11-integration` @ `23165ba9` |
| Baseline | `9c1add58` (`origin/main`) |
| Branches consolidated | 9 open P0 branches, all based on `9c1add58` |
| Root check | 34/34 successful, 0 type errors, 0 lint errors |
| Production Electron suites | lifecycle 2/2, settings 7/7, plan 10/10, File Activity 5/5, browser-app 4/4 |
| Quote/navigation suite | 9 passed, 1 failed, 5 did not run |
| Core focused tests | 375 pass, 5 skip, 8 pre-existing failures after repair |
| App composer/timeline | 182 pass, 0 fail |
| Protocol / browser plugin | 9 / 92 pass |
| Windows status | PARTIAL |
| macOS status | **BLOCKED** |
| Security acceptance | PARTIAL / BLOCKED |
| Performance | **NOT MEASURED** |
| Storage | measured; management UI not verified |
| P0 defects resolved | 0 product fully; 4 integration/test blockers |
| P0 defects remaining | quote scope, extension permission/renderer, sandbox, background execution, production scenarios, performance/storage, macOS |
| WP-13 readiness | **NOT READY** |

## Why not READY

1. **D-R11-05 quote draft isolation fails in production.** A source conversation shows a quote card for its own
   user message after switching back, while the injection conversation holds the correct quote. The serial quote
   suite aborts and 5 tests do not run.
2. **Extension execution is not proven.** EXT-08 and EXT-15 remain open; the Settings boundary screen is not a
   grant/deny/revoke execution test.
3. **Sandbox/build verification is blocked.** The AppContainer launcher is absent on this host; the product
   correctly fails closed, but build/test/script verification has no end-to-end evidence.
4. **Production coverage is incomplete.** Only lifecycle, settings, plan, File Activity, browser-app and quote
   suites ran. Scenarios D–L, closed-app scheduler, notifications, checkpoints/revert, knowledge/code retrieval,
   document export and crash recovery did not.
5. **macOS is BLOCKED.** No host and no execution; Windows results cannot establish cross-platform readiness.
6. **Performance, stress and soak are unmeasured.**
7. **CI is unavailable.** GitHub Actions jobs fail at start due the account payment/spending-limit condition, not
   test results.

## What would move this forward

1. Fix D-R11-05 and get the full quote suite to 15/15 without weakening assertions.
2. Run EXT-08/EXT-15 on a packaged build and verify grant, denial, revocation during execution, disable and
   uninstall.
3. Produce an internal packaged build with the confinement launcher and run sandbox/build/script verification.
4. Execute the remaining production Electron scenarios and record screenshots/logs.
5. Generate and reopen DOCX, XLSX, PDF and PPTX artifacts in production.
6. Measure performance and run stress plus an eight-hour soak.
7. Run the macOS checklist on a real host.
8. Re-run CI after the billing condition is resolved.
