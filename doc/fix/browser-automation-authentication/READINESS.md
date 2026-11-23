# Readiness — WP-R05

Branch `fix/OB-browser-auth`, base `origin/main@e8211fdf`. Captured 2026-11-22.

**Decision: PARTIALLY VERIFIED.** The built-in browser's navigation, page engine, popup manager and unit-level security
are verified on Windows. The production pane/panel/IPC layer, packaged browser, real identity providers, CAPTCHA
continuation, automation cancellation, stress repetitions and every non-Windows platform are not verified.

## Gate table

| Gate | State | Evidence |
| --- | --- | --- |
| Actual production browser tests pass | **partial** | E2E drives production `chromium.ts` + `popup.ts`: 54/54. Pane/panel/IPC not driven |
| Previously failing browser tests reconciled | **yes** | 53/6/1 → 54 pass, 0 fail non-packaged; 6 failures are packaged-build ENOENT |
| Popup management reliable | **partial** | 5 popup scenarios pass in-suite, including the previously flaky one; nested/multi-popup untested |
| Authentication lifecycle verified | **no** | no identity provider, no account |
| External browser handoff | **no** | not executed |
| CAPTCHA waiting and manual continuation | **no** | detection unit-tested (40/40); no live challenge |
| Session persistence | **partial** | partition naming unit-tested; no restart scenario |
| Automation targets the correct production tab | **partial** | tool/queue/security units 91/91; no agent-driven production tab run |
| Automation cancellation | **no** | not executed |
| Project and session isolation | **partial** | unit-level only |
| Credential protection | **partial** | OB-ENV path unchanged; no secret-leak assertion |
| Mandatory browser security tests | **partial** | hardening flags read from source; no negative TLS/injection probe |
| Packaged browser verified | **no** | no `dist/win-unpacked`, `openbots-cli.exe` ENOENT |
| No unexpected browser process leaks | **not measured** | — |
| Production UI screenshots | **partial** | E2E evidence screenshots exist under `doc/audit/screenshots/browser/`; no packaged UI capture |
| No unresolved critical browser defects | **no** | BR-01/02 pane & IPC coverage gap; BR-04/13 authentication; BR-07 packaged |

## What would move this to VERIFIED

1. Replace the harness's own shell with `createBrowserPane` + `panel.tsx` + `ipc.ts` so the shipped interface is what
   fails CI (BR-01/BR-02).
2. A local controlled IdP covering OAuth/OIDC/MFA/SAML, plus external-browser handoff (BR-04/BR-13).
3. A packaged Windows build with the CLI binary in `resources` (BR-07).
4. Cancellation, session-restart and stress rows actually executed (BR-11/BR-14).
5. macOS and Linux hosts, or an explicit statement that they are unsupported (BR-15).

## Merge posture

The branch contains verification and documentation only; it changes no product code. It is safe to merge as a record of
what is proven, provided nobody reads "PARTIALLY VERIFIED" as "browser ready".
