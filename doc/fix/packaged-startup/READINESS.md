# Readiness — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Captured 2026-11-23.

**Decision: BLOCKED for release; the build itself is production-shaped and verified on Windows.**

The Windows packaging chain runs end to end and produces a working installer, but two P0 lifecycle defects reproduce
deterministically (shutdown hang; backend does not survive quit), the artifact is unsigned, no upgrade was verified and
no macOS or Linux host exists.

## Gate table (§28)

| Gate | State | Evidence |
| --- | --- | --- |
| Clean builds are reproducible | **yes** (with the documented `electron-vite` invocation) | `ARTIFACT-MANIFEST.md` |
| Required packaged dependencies available | **yes** | CLI 263,373,312 B + version, sandbox launcher + manifest, `conpty.node`, asar |
| Windows installer verification passes | **see** `WINDOWS-INSTALLER-REPORT.md` | install → launch → upgrade → uninstall |
| Clean installation succeeds | **yes** (temp profile, first launch reached its interface) | installer E2E |
| Cold and warm startup reliable | **no** — cold works, warm cannot be reached | `STARTUP-PERFORMANCE.md` |
| Duplicate backend startup prevented | **yes** (one backend per launch) | packaged E2E |
| Application shutdown reliable | **no** — `app.close()` hangs | `PROFILE-ISOLATION.md` |
| Profile isolation verified | **partial** — registration is per profile and the machine file is untouched; reuse fails | same |
| Upgrade verification passes | **no** — not executed | `UPGRADE-VERIFICATION.md` |
| User data preserved | **unverified** — depends on upgrade testing | same |
| Packaged security enforcement verified | **partial** — hardened prefs, sandbox launcher packaged; runtime enforcement not run | `PACKAGED-SECURITY.md` |
| Production feature smoke tests pass | **no** — module matrix blank | `PRODUCTION-SMOKE-TESTS.md` |
| No unexpected process/resource leaks | **not measured** | `STRESS-TEST-REPORT.md` |
| Release artifacts have documented checksums | **yes** | `ARTIFACT-MANIFEST.md` |
| Supported platform verification accurately reported | **yes** — Windows only, stated | macOS/Linux reports |
| No unresolved P0 packaging defects | **no** — two, reproducible | `RELEASE-BLOCKERS.md` |

## Private/unsigned build readiness

Usable for internal testing on Windows: install, launch, browser, sandbox launcher packaging all work. Not usable as a
release artifact.

## Public release readiness

**Not ready.** Blockers 1–6 in `RELEASE-BLOCKERS.md` must close first; signing, notarization and auto-update remain in the
separately approved release-signing work package and are not attempted here.

## What would move this forward

1. Repair the quit path so `app.close()` completes in under the shutdown limit, then make the profile's backend outlive
   the app (`PROFILE-ISOLATION.md` §3).
2. Build N and N+1 and run the upgrade matrix in `UPGRADE-VERIFICATION.md` §4.
3. Run the packaged module matrix (`PRODUCTION-SMOKE-TESTS.md` §2) with a seeded profile.
4. Decide the identity migration in `RELEASE-BLOCKERS.md` §2 and apply it once, with a data migration.
5. Get macOS/Linux hosts, or state that only Windows is supported.
