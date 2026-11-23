# WP-R11 P0 Defect Tracker — Extension Permissions

Branch: `feature/OB-project-permissions`
Base: `origin/main` at `b11fac9d`
Implementation commit: `79b56869`

| ID | Severity | Status | Defect | Resolution / next step |
| --- | --- | --- | --- | --- |
| R11-P0-EXT-01 | P0 | **FIXED** | Privileged extension accessors received no explicit project execution context; `policy.decide` took a project that no caller supplied. | Immutable `ExecutionContext` built at the invocation boundary from manifest, live journal, caller signal and a backend-confirmed project. Propagated with `AsyncLocalStorage`; validated for expiry and cancellation. |
| R11-P0-EXT-02 | P0 | **FIXED** | Grants were application-wide only, so one approval reached every project. | Version 2 journal adds `projects[extension][trustedProjectId]`, explicit `denied` status, installation identity, revocation and bounded audit. Project approval never applies to another project or installation. |
| R11-P0-EXT-03 | P0 | **FIXED** | No backend enforcement tied an invocation to a project; `server.endpoints` and `window.embed` were treated as application capabilities. | Capabilities are classified application/project. `host.call` requires every declared project capability for a project-authorized invocation; `host.allow` enforces the scope per accessor. Missing, undeclared, disabled, uninstalled, removed-project, stale and revoked all deny. |
| R11-P0-EXT-04 | P0 | **FIXED** | A renderer-supplied project id would have been the only project identity available. | The host resolves the project through the server's own `/api/project` list (and `/api/session/:id` for the session) using the desktop credential. Unknown, traversal and cross-project ids never resolve. Bindings are re-confirmed every 30 s and cleared on window close. |
| R11-P0-EXT-05 | P0 | **FIXED** | The grant/revoke RPC and Settings UI had no project scope, explicit denial, or trusted project choice. | RPC carries `server`, `project` and `decision`; the host validates the project and refuses undeclared/unknown permissions. Settings lists backend-confirmed projects with approve/deny/revoke per project and the current authorized project. |
| R11-P0-EXT-06 | P0 | **FIXED** | A newer installation could inherit an older project approval. | Project approvals record the installation version; `reconcile` drops entries for another installation on enable/install, and policy refuses an installation mismatch. New capabilities remain pending. |
| R11-P0-EXT-07 | P0 | **FIXED** | Uninstall, project removal and disable had no authorization effect on project grants. | Uninstall calls `Capabilities.forget`; project removal stops resolving and `forgetProject` is available; disable is answered by `enabled: false`. |
| R11-P0-EXT-08 | P0 | **BLOCKED / OPEN** | The Electron permission workflow was not executed. The page is development-only and no installed-extension fixture can execute a project-scoped main invocation through the packaged E2E harness. | Add a development-mode Electron harness plus an installed test archive that calls a project-sensitive accessor; drive grant, cross-project denial, revocation, restart and disable. |
| R11-P0-EXT-14 | P0 | **OPEN** | Installed main bundles run inside the desktop main process and `mainImportAllowed` permits `electron` and Node builtins, so an archive can reach `fs`, `child_process` or `ipcMain` without any capability; `process.getBuiltinModule` and `module.constructor` bypass a restricted require list too. Capability grants therefore constrain SDK access, not a malicious installation. | Move installed extensions into an isolated utility process or worker with a restricted module loader, and gate its privileged RPCs. This is an architectural prerequisite for treating capabilities as a security boundary. |
| R11-P0-EXT-13 | P0 | **BLOCKED** | The Electron settings smoke never reaches renderer startup: the app elects a background service reporting `0.0.0-phase-1-verification-202611131931` while the desktop stages `0.0.0-main-202611151406`. Two runs with fresh profiles and the orphaned backend removed reproduced the 90 s titlebar timeout. | Align the E2E isolated backend/CLI version with the desktop's staged CLI, then rerun the suite. Startup-failure screenshot: `doc/fix/regression/evidence/electron-startup-blocked.png`. |
| R11-P0-EXT-09 | P1 | **OPEN** | Installed extensions cannot load renderer bundles yet, so renderer-side files/browser/screenshot/embed APIs are not exercised by project grants for installed code. | When installed renderer bundles ship, call `ExecutionContext.require` from the renderer privileged APIs, using the same confirmed project. |
| R11-P0-EXT-10 | P2 | **OPEN** | The Settings project list is requested from the desktop's own server (`sidecar`). | The RPC already carries a server id; pass the bound session's server from the page when a non-sidecar project is routed. |
| R11-P0-EXT-11 | P0 | **BLOCKED** | macOS verification. | No macOS host is available. Run the focused suites and the Electron workflow on macOS before calling this verified. |
| R11-P0-EXT-12 | P2 | **OPEN** | No pull request was created; `gh` is not installed on this host. | Push the branch and open the PR from the compare URL recorded in `R11-FINAL-ACCEPTANCE.md`. |

## Pre-existing failures and environmental limitations

- Repository lint reports 59,862 warnings across the many existing worktrees. They are warnings,
  not errors, and `bun run lint` exits 0.
- `bun run check` reports 0 errors; all 34 tasks succeed.
- The Electron settings smoke uses a throwaway profile and an isolated backend, so it does not
  touch a real user's project or credentials.
- No sandbox policy code changed. Sandbox regression suites were not re-run for this change.

## Acceptance status

- **Project-scoped extension permissions:** PARTIAL.
- **WP-R11:** NOT READY (permission E2E and macOS are unverified; other release-blocking criteria
  were not re-run).
