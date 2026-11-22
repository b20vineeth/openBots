# P0 Consolidation — Status and Evidence

Date: 2026-11-22. Branches: `fix/OB-script-authorization`, `fix/OB-browser-captcha`,
`fix/OB-gate2-ledger`. None merged.

This document records what was implemented, what the executed tests actually
showed, and what remains unresolved. A defect is only marked resolved when a test
that fails on `origin/main` passes here.

## Defect matrix

| ID | Defect | Status | Evidence |
| --- | --- | --- | --- |
| D01 | Script runs requested permission but no prompt rendered | Resolved | SCRIPT-DESKTOP-H passes (20.3s): prompt appears, no side effect before approval |
| D02 | Python source interpreted as a shell command | Resolved | `critical.ts` classifies `script_execute` from structured metadata; `assessScript` floors risk at high |
| D03 | Destructive scripts approvable as low risk / saved | Resolved | `save: []`, `model` forcing, `unknown: true`; rejection blocks the run (H) |
| D04 | Post-crash execution recovery fails to start a new script | **Unresolved** | SCRIPT-RECOVERY-A fails after restart with `TypeError: fetch failed`; SCRIPT-RECOVERY-B did not finish |
| D05 | Cancellation reported as generic failure | **Not implemented** | `SessionExecution` interrupts the run fiber before the tool can return a cancelled result |
| D06 | File Activity / Response Changes do not mount for scripts | **Partially fixed** | Root cause fixed: `ChangeSet.reconcile` returned early with no configured limit, so command-created files were never recorded. Tool metadata now lists `acceptance-artifact.txt`. The desktop turn summary still does not mount (SCRIPT-DESKTOP-A fails on that assertion) |
| D07 | Junction containment test could not create a junction | Resolved | Production test creates the junction, asserts denial outside it, and cleans up; 1 pass (17.4s) |
| D08 | Gate 2 drive allocation not transactional | Resolved (2 integration cases blocked) | Transactional allocation `59dd2dc3`; `sandbox-drive` 20 pass; 2 integration cases blocked by host drive-letter exhaustion |
| D09 | Electron needs a manual ACL grant | Resolved for tests; installer fix absent | Exact cause: inherited AppContainer package ACE without `ALL APPLICATION PACKAGES`. Narrow helper grants `*S-1-15-2-1:(OI)(CI)(RX)` on the Electron dist during e2e only |
| D10–D13 | Popups are not managed tabs | Implemented, **unverified** | `pane.ts` adopts `createWindow` WebContents as tabs, keeps auth hosts native, removes destroyed targets. Existing e2e harness tests the legacy popup window path, not the pane |
| D14–D16 | CAPTCHA notice, pause and resume | Implemented, **unverified end-to-end** | Exact notice text, four actions, seven states; live Google challenge NOT TESTED |
| D17 | Challenge detection too broad | Resolved (unit level) | `authentication-challenge` tightened to `/sorry` path segment, `speedbump`, embedded verification frames; 40 tests pass |
| D18 | Google authentication compatibility | **NOT TESTED** | Requires a live Google account flow; not exercised |

## Implemented corrections

### Script authorization

- `packages/core/src/permission/critical.ts`: `script_execute` is recognized from
  `metadata.kind` and its structured `metadata.script`; language-specific
  categories (remove, directory remove, database, credential access).
- `packages/core/src/permission/risk.ts`: `assessScript` floors every script at
  high risk, so an `import` prefix cannot lower it.
- `packages/core/src/shell/authorize.ts`: `save` option; scripts pass `save: []`.
- `packages/core/src/tool/plugin/script.ts`: full plan in the request metadata
  (purpose, language, runtime, workdir, args, source preview, grants,
  credentials, hash), `unknown: true`, `destructive_shell`.
- `packages/app/src/session/requests/permission-card-model.ts` + i18n: script
  category and its fields.
- `packages/session-ui/src/tools/tool-renderer.tsx`: **the render failure**. Both
  slot call sites used `slot?.(...)` — a JSX node with no `when` — as the
  condition, so the card was created and discarded. Now
  `<Show when={slot}>{(card) => card()({...})}</Show>`.
- `packages/core/src/session/execution/restart.ts`: an interrupted script turn is
  terminalized on restart instead of replayed.

### File activity

- `packages/core/src/change-set.ts`: `reconcile` now always reads the Git working
  tree. Previously it returned immediately when no file-count limit was
  configured, so files created by a script or shell command were never recorded;
  the limit now only decides whether the result reports an overflow.

### Browser

- `packages/gui-extensions/src/browser/pane.ts`: foreground `window.open` and
  `target=_blank` adopt the WebContents Electron already created as a managed tab
  of the authorized pane; background requests keep background behavior; sign-in
  hosts (`accounts.google.com`, Microsoft, Apple) keep a native window; a
  destroyed WebContents leaves the inventory and closes its page.
- `panel.tsx`/`i18n`: verification notice with Open Browser Tab, Resume
  Automation, Open in External Browser, Cancel; states Running, Waiting for User
  Verification, Waiting for Authentication, Resuming, Completed, Failed,
  Cancelled.
- `packages/util/src/authentication-challenge.ts`: narrower detection.

### Gate 2

- `packages/core/src/shell/drive.ts`: allocation persists intent, maps, verifies
  the mapping names the directory, records the owner, and only then returns; a
  letter that cannot be recorded is never mapped. See
  `doc/p0/GATE2-RUNTIME-SECURITY.md`.

## Test evidence

| Command | Result | Exit |
| --- | --- | --- |
| `bun typecheck` (packages/core) | 2,126 files, no errors (11.85s) | 0 |
| `bun test --conditions=solid ./test/change-set.test.ts` | 14 pass, 0 fail | 0 |
| permission-risk suite | 13 pass | 0 |
| app permission card model | 19 pass | 0 |
| `authentication-challenge` unit suite | 40 pass | 0 |
| `bun typecheck` (desktop, browser worktree) | 2,864 files, no errors (6.13s) | 0 |
| `bun typecheck` (core, gate2 worktree) | no errors | 0 |
| `sandbox-drive` unit suite | 20 pass, 0 fail | 0 |
| sandbox integration suite | 2 pass, 2 fail (drive letters exhausted) | 1 |
| junction containment | 1 pass (17.4s) | 0 |
| real Python script execution | 1 pass (22.9s) | 0 |
| SCRIPT-DESKTOP-H | 1 pass (20.3s) | 0 |
| SCRIPT-DESKTOP-A | **fail**: turn summary not mounted | 1 |
| SCRIPT-RECOVERY-A | **fail**: `TypeError: fetch failed` after restart | 1 |
| browser suite | 53 pass, 1 skipped, 6 failed (2.7m) | 1 |

Browser failures: five `packaged.spec.ts` cases require a packaged build artifact
that is not present in this environment; one back/forward case
(`embedded-browser.spec.ts:503`) did not observe the `/next` navigation.

## Remaining blockers

1. **D04 recovery.** After an application restart the follow-up run receives its
   model requests but the new script never starts, and the harness's next backend
   call fails with `fetch failed`. The restarted backend is not reachable for the
   new run. This needs a focused investigation of which backend instance the
   restarted application is bound to; it is not a timeout problem.
2. **D06 UI mount.** The turn still renders no Response Changes summary even though
   the tool part now carries `files`. The timeline slot's activation condition
   needs inspection in the running application.
3. **D05 cancellation.** Cancelling interrupts the run fiber, so the tool cannot
   produce a cancelled result. This needs a schema/lifecycle change (a cancelled
   tool status) and was not attempted in this pass.
4. **D10–D16 acceptance.** The managed-tab path is not exercised by the existing
   harness, which reimplements the pane and tests the legacy popup window.
   Verifying it requires the desktop application against a popup fixture.
5. **Live Google verification** cannot be claimed from fixtures; it is NOT TESTED.
6. **macOS** is NOT TESTED (no host).
7. `bun run check` and `bun run verify:local --all` were not run in this pass; the
   per-package typechecks above are narrower.

## 2026-11-22 closure pass — host blocker and recovery ownership

Branch `fix/OB-p0-gate-closure`, based on `origin/main` `f2f13afc` (PR #131/#133 already
merged). Full matrix: `doc/audit/security/GATE-CLOSURE-REPORT.md`.

- The desktop gates cannot run on this host: Smart App Control is enabled
  (`VerifiedAndReputablePolicyState=1`) and refuses the unsigned launcher
  (`launcher_blocked`; running `openbots-sandbox.exe` directly exits 126 "Permission
  denied"). The product fails closed, so no script executed in this pass.
- SCRIPT-RECOVERY-A was reproduced against latest `main`: before building the launcher it
  refused with `launcher_missing`; after building it refused with `launcher_blocked`. The
  script never started, so the reported post-crash re-execution defect could not be
  exercised here. This is an infrastructure block, not a pass.
- D04–D06 remain **unresolved and unverified**. The earlier report's status for them is
  unchanged.
- New correction, verified at unit level: `ScriptStore.sweep` now detects a reused PID by
  comparing the recorded staging time with the OS process start time, so an abandoned
  execution is reclaimed even when its old PID is live again. Unknown start times are kept.
  `script-store.test.ts` 12 pass / 0 fail; core typecheck clean.
- No gate is marked complete.
