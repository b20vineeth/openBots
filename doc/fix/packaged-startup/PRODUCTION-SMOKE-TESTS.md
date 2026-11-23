# Production smoke tests — WP-R06

Branch `fix/OB-packaged-startup`, base `origin/main@34b21a54`. Captured 2026-11-23.

## 1. Executed against the packaged application

| Check | Result |
| --- | --- |
| Packaged app launches and starts its backend | **pass** (53.9 s to the shell) |
| Packaged window keeps hardened preferences | **pass** |
| Packaged app ships the embedded browser and extensions host | **pass** |
| Clean quit leaves no app process; relaunch reuses the service | **fail** (`app.close()` hang; see `PROFILE-ISOLATION.md`) |
| Profile's backend registration survives the quit and `service stop` works | **fail** (registration removed) |
| Installer end-to-end (install → launch → upgrade → uninstall) | see `WINDOWS-INSTALLER-REPORT.md` |

## 2. Module matrix — status

None of the following was exercised against the installed application in this pass. They need an onboarding-complete
profile, an authorised provider and a model, which are not configured on this host (no credentials were used).

| Module | Status |
| --- | --- |
| Project management | not run |
| Chat + session restore | not run |
| Model selection | not run |
| Agent management | not run |
| To-Do Checklist | not run |
| File Activity | not run |
| Build verification (`build_verify`) | not run |
| Script execution (`script_execute`) | not run |
| Browser navigation, tabs, popups | not run packaged (verified in the dev build, WP-R05) |
| Browser authentication | not run (no provider, WP-R05) |
| Environment credentials | not run |
| Knowledge Base | not run |
| Skills / plugins discovery | not run packaged |
| MCP / UTCP | not run |
| Sandbox enforcement and cleanup | not run |
| Task replay | not run |
| Notifications | not run |
| Scheduler | not run |

## 3. Honest reading

Packaging produced a launchable, hardened application that carries its backend, its browser and its sandbox launcher.
That is all that is proven. The feature matrix above is blank, not green.
