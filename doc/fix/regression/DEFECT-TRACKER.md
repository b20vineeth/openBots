# R11 P0 Defect Tracker — Extension Startup, Isolation and Permissions

Status values: **OPEN**, **BLOCKED**, **RESOLVED**, **MITIGATED**. A defect is RESOLVED only when its
verification evidence is recorded; MITIGATED means the unsafe path is closed but the requested
capability is not delivered.

| ID | Severity | Status | Evidence | Required next action |
| --- | --- | --- | --- | --- |
| R11-P0-EXT-13 | P0 | **RESOLVED** | Stale dev CLI and shared version sidecar caused the startup timeout. One sidecar per executable, argv CLI selection, source CLI for E2E, explicit channel/version. Two launches reached the title bar; settings spec 7/7 in 11.2 s. | None. Keep the per-executable sidecar contract when adding a new binary name. |
| R11-P0-EXT-14 | P0 | **MITIGATED / OPEN** | Installed bundles are no longer evaluated in the main process; activation and Ipc are refused while `isolation.ts` reports blocked, and Electron/Node imports are refused. No verified isolated process exists, so installed extensions cannot execute at all. | Build a verified separate process (OS restriction + capability-scoped SDK bridge), then re-enable activation and test a malicious fixture. |
| R11-P0-EXT-08 | P0 | **BLOCKED** | Real Electron permission workflow needs an executing installed extension and a project fixture. Startup, production Settings and permission unit tests pass; authorized-operation, cross-project and post-restart execution steps were not executed. | Provide a verified isolated runtime plus an installable fixture and a project in the isolated profile, then run the 20-step workflow. |
| R11-P0-EXT-15 | P1 | **OPEN** | Installed renderer bundles are not loaded (`manager.ts` loads built-in renderer entries only). | Define renderer bundle loading behind the same isolation/capability boundary and a CSP. |
| R11-P0-EXT-16 | P1 | **OPEN** | Extension filesystem access delegates to the server sandbox; symlink, junction and traversal cases were not re-run for extension accessors in this task. | Add canonical-root and symlink/junction regression tests once an installed extension can execute. |
| R11-P0-EXT-12 | P2 | **RESOLVED** | Draft PR [#171](https://github.com/b20vineeth/openBots/pull/171) targets `main` from `fix/OB-extension-isolation`. | Run required CI and mark ready only after the isolation/workflow blockers close. |

## Verified in this change

- Production Settings opens without a renderer error and reports the execution boundary.
- Startup selects the current CLI, registers the expected service file and reaches the shell.
- Application approvals cannot authorize project-scoped access.
- A live permitted access renews a long-running invocation; expired or cancelled invocations cannot.
- The audit remains bounded and records denials, revocations and installation resets.

## Not verified

- macOS startup and isolation.
- Installed execution under a real sandbox.
- The 20-step Electron permission workflow.
- Renderer extension loading.
- Symlink/junction filesystem denial for extension accessors.
