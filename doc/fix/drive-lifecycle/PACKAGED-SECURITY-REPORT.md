# Packaged application security report — WP-R02

Branch `fix/OB-sandbox-drive-lifecycle`, base `origin/main@81e6eff9`. Host Windows 10.0.26300 x64, Bun 1.4.4.
Captured 2026-11-22.

**Result: BLOCKED.** No packaged OpenBots application could be produced or found on this host, so the packaged-security
acceptance tests were **not executed**. Nothing in this document is a pass.

## 1. Why this matters

Development-mode sandbox tests resolve the launcher and the CLI from the repository. A packaged build resolves them
from installation paths, under a different user context and a different file layout. A packaging defect (missing
launcher, wrong path, unsigned launcher rejected by code integrity) therefore cannot be detected in dev mode. The
work package requires packaged evidence, so a dev-mode-only result is reported as blocked, not as verified.

## 2. What was attempted

| Step | Command | Result |
| --- | --- | --- |
| Locate an installed artifact | `find packages/desktop -maxdepth 3 -name "*.exe" -o -name "*.msi"` | none |
| Check build output directories | `ls -d packages/desktop/{dist,out,release,dist-electron}` | none exist |
| Prepare packaged resources | `bun run --cwd packages/desktop prebuild` | **exit 1**, `ENOENT` in `copyCliToResources` (`packages/desktop/scripts/utils.ts:125`) because the CLI bundle it copies was never produced |

The prebuild failure is a cascade of the CLI build failure recorded in WP-R01 (`cli-build`: *Compiled service did not
discover the created plugin*) and of this host's toolchain limits. Log: `.audit-r02-prebuild.log`.

## 3. Environment facts relevant to packaged verification

| Fact | Value | Consequence |
| --- | --- | --- |
| Launcher artifact | `packages/core/native/windows-sandbox/bin/openbots-sandbox.exe` present | development enforcement is testable |
| Launcher signature | **NotSigned** (`Get-AuthenticodeSignature` → `NotSigned`) | a code-integrity policy may refuse it on another machine |
| Launcher start on this host | exits 3 `REQUEST_EMPTY` with empty stdin | it is **not** policy-blocked here; the earlier `launcher_blocked` (exit 126) was recorded on a different machine |
| Virtualization-based security | `SecurityServicesRunning = {2}` (HVCI), `VirtualizationBasedSecurityStatus = 2` | HVCI is active; signing requirements must be documented for release |
| Windows build | 10.0.26300 | — |

## 4. Acceptance checklist (all NOT RUN)

| Packaged check | Status |
| --- | --- |
| Packaged executable discovery | NOT RUN |
| Sandbox executable availability from installation paths | NOT RUN |
| CLI discovery from installation paths | NOT RUN |
| Correct installation paths | NOT RUN |
| Project authorization | NOT RUN |
| Shell execution through the packaged app | NOT RUN |
| Filesystem restrictions | NOT RUN |
| Network restrictions | NOT RUN |
| Process cancellation | NOT RUN |
| Application shutdown | NOT RUN |
| Crash recovery | NOT RUN |

WP-R06 owns the remaining installer-specific acceptance tests (install, upgrade, uninstall, shortcuts). This report
covers only the security behaviour of the packaged runtime and hands that scope to WP-R06 untouched.

## 5. What must run before the packaged gate can pass

1. Build the CLI successfully (`bun run build:cli`), then `bun run --cwd packages/desktop prebuild` and the packaged
   build on a prepared runner.
2. Sign `openbots-sandbox.exe` with a trusted publisher certificate (see `SECURITY-TEST-MATRIX.md` §6 for the Smart
   App Control analysis) or document the enterprise policy exception.
3. Execute the checklist in §4 against the installed application and attach per-case evidence.
4. Record the installer and application versions used.
