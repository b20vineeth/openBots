# Session persistence and isolation — WP-R05

Branch `fix/OB-browser-auth`, base `origin/main@e8211fdf`. Captured 2026-11-22.

## 1. Implementation

- Partition for a browser profile: `openbots-browser-${auth.profile}` (`packages/gui-extensions/src/browser/auth.ts:4`).
  The pre-rebrand `opencode-browser-` prefix is gone; `auth.test.ts` asserts the shipped prefix (WP-F05 F3).
- Cookies and storage live in that partition's Electron session, so they persist across restarts by default and are
  per-profile by construction.
- Clearing is explicit: logout/clear acts on the named partition only; normal application shutdown does not clear it.

## 2. Verified

| Property | Method | Result |
| --- | --- | --- |
| Correct namespace | `bun test src/browser` in `packages/gui-extensions` (`auth.test.ts`) | pass (86/86 suite) |
| Per-profile partition separation | same suite | pass |
| Cookies survive within a run and across a reload | browser E2E navigation scenarios | pass |
| Session not shared between unrelated profiles | unit-level only | unit pass, **no two-project E2E** |

## 3. Not verified

| Property | Why |
| --- | --- |
| Session restoration after application restart (T04/T24) | not executed in this pass |
| Two-project cookie isolation end-to-end (T16) | needs two projects driven through the app |
| Logout and session clearing through the UI | no scenario |
| Temp/ephemeral partitions for untrusted previews | not exercised |

## 4. Risk

Partition naming is unit-tested, so the rebrand and per-profile split are correct at the string level. The behaviour that
actually protects users — that project A's cookies are never visible to project B through the running app — is inferred
from the partition key rather than observed. Until a two-project scenario runs, BR-08 and BR-12 stay open.
