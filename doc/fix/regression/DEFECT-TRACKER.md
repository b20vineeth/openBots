# R11 P0 Defect Tracker — Extension Startup, Isolation and Permissions

Status values: **OPEN**, **BLOCKED**, **RESOLVED**, **MITIGATED**, **NOT TESTED**. A defect is
RESOLVED only when its verification evidence is recorded; MITIGATED means the unsafe path is closed
but the requested capability is not delivered.

| ID | Severity | Status | Evidence | Required next action |
| --- | --- | --- | --- | --- |
| R11-P0-EXT-13 | P0 | **RESOLVED** | One version sidecar per executable, argv CLI selection, source CLI for E2E, explicit channel/version. Production build reaches the shell; settings spec 7/7. | None. Keep the per-executable sidecar contract when adding a new binary name. |
| R11-P0-EXT-14 | P0 | **RESOLVED (Windows)** | Installed main bundles run in `electron.exe -e <runner>` under the verified Windows AppContainer launcher. Real test: Project A read/write succeeds, Project B traversal/junction and missing grant fail, host secret read is `EPERM`, stop removes the temp tree. Missing launcher fails closed. | Implement the same verified persistent host for macOS, then verify on a macOS host. |
| R11-P0-EXT-08 | P0 | **NOT TESTED** | The isolated runtime and authorization tests pass, but the 26-step production Electron workflow was not executed: no fixture archive/project install path in the E2E profile. | Add two temporary projects and an installable fixture, then run all 26 steps and capture screenshots, decisions and audit events. |
| R11-P0-EXT-15 | P1 | **BLOCKED** | Installed renderer bundles are still not loaded (`manager.ts` loads built-ins only). No arbitrary installed component is executed. | Build a sandboxed renderer contribution surface with CSP, typed renderer IPC and live journal authorization. |
| R11-P0-EXT-16 | P1 | **RESOLVED (Windows)** | Extension accessors resolve canonical project-relative paths, refuse absolute/drive/UNC/traversal paths, check every existing component with `lstat`, refuse junction/reparse points, and are tested for Project A vs Project B and host-secret denial. | Add a real symlink test on a host where symlink creation is available, then repeat on macOS. |
| R11-P0-EXT-12 | P2 | **RESOLVED** | Draft PR [#171](https://github.com/b20vineeth/openBots/pull/171) targets `main` from `fix/OB-extension-isolation`. | Run required CI and mark ready only after the workflow/renderer/macOS gaps close. |
| R11-P1-01 | P1 | **NOT TESTED** | The interrupted 35-test settings suite and its agent-history fixtures were not investigated in this change. | Reproduce the fixture failure, classify it as fixture/environment/application/persistence defect, fix confirmed defects, rerun the suite. |

## Verified in this change

- Installed main-bundle execution in a verified Windows AppContainer process.
- Missing launcher, invalid manifest and failed self-test keep execution blocked.
- Project A read/write; Project B traversal, junction and missing grant denied.
- Confined process cannot read a host secret or inherit a host environment secret.
- Absolute, drive-qualified, UNC and traversal filesystem inputs refused.
- Runtime shutdown terminates the process and removes its temporary tree.
- Production Settings opens and reports the execution boundary; startup spec 7/7.
- Root check 34/34; extension suite 112 pass; runtime 3 pass; focused 47 pass; IPC 4 pass.

## Not verified

- The 26-step Electron permission workflow (EXT-08).
- Installed renderer bundle loading (EXT-15).
- HTTP/AI/browser/screenshot/shell/context/workflow/document/spreadsheet SDK bridge services.
- macOS startup, isolation and filesystem behavior.
- Agent-history suite (P1-01).
- A real distinct symbolic-link (non-junction) case.
