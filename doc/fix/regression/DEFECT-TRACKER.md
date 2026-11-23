# WP-R11 Defect Tracker

Candidate `6cea363f` on `feature/OB-screenshot-verification`, base `c47dd14c`. Host Windows 11
10.0.26300 / Bun 1.4.4 / Node 24.14.1. Status values: **FIXED** (change plus focused verification in
this pass), **OPEN**, **BLOCKED** (environment or prerequisite), **CLASSIFIED** (accepted
non-blocking or environment-only, with evidence), **NOT TESTED**.

| ID | Sev | Area | Defect | Root cause | Action | Status |
| --- | --- | --- | --- | --- | --- | --- |
| D1 | P0 | Extension security | Declared capabilities are never enforced at runtime | `capabilities.ts` was unwired | `policy.decide` consulted by every privileged accessor; activation requires every declared permission; grants persist and audit | **FIXED** (prior pass) |
| D2 | P1 | CLI resolution | `platform` argument ignored for path semantics | host path APIs used | `path.win32` / `path.posix` selected from `platform` | **FIXED** (prior pass) |
| D3 | P1 | Model catalog | Free-model disable missed `openbots-go` | stale upstream id | filter names `openbots-go` | **FIXED** (prior pass) |
| D4–D9 | P2 | Tests | Platform, launcher, capability-notice, catalog and model-free expectations | stale test assumptions | corrected to the product contract | **FIXED / CLASSIFIED** (prior pass) |
| D10 | P1 | Providers / OAuth | Auto OAuth stays `pending` in `integration.test` | forked settle never completes | not fixed | **OPEN** |
| D11 | P1 | Sandbox | Watchdog state leaks between executions | per-execution isolation is racy | not fixed | **OPEN** |
| D12 | P1 | Models | Six `ModelsDev` tests assert a remote catalog the build disables | tests not updated | not changed | **OPEN** |
| D13 | P1 | Session | Project-identity test and two 5 s shell timeouts fail | project identity refresh / shell spawn | not fixed | **OPEN** |
| D14 | P1 | Server | 13 failures: ticket 403, Git provider/init, agents API, plugin API, permission report, HttpApi auth, session view | mixed rebrand drift, auth, timing | not fixed | **OPEN** |
| D15–D17 | P1 | Dev setup | Missing launcher, missing `rg`, long suite | environment | classified; no source change | **CLASSIFIED** |
| D18 | — | macOS | No macOS host | environment | none | **BLOCKED** |
| D19 | — | Soak | Soak not executed | no window | none | **NOT TESTED** |
| D20 | P1 | Extension security | No UI surface asked a person to approve a declared capability | renderer had no approval flow | `ExtensionGrant`/`ExtensionRevoke` RPCs, IPC handlers, bridge methods, granted set in the installed payload, and an approve/revoke section in the extensions settings page with i18n keys | **FIXED** (surface and backend wiring; no Electron scenario drove it) |
| D21 | P2 | Extension security | Grants are app-scoped, not project-scoped | privileged getters run without a window or project in scope; a correct per-window privileged context does not exist | audit accepts a `project` field, but no caller supplies one; doing it with a shared "last project" would permit cross-project access | **BLOCKED** (host context redesign required) |
| D22 | P2 | UI state | Permission card never exposes `data-state="approved"` | approved state was not separately observable | `permissionStatus` now reports `approved` after the tool completed | **FIXED in `92a957e0`; E2E NOT RERUN** |
| D23 | P2 | UI state | A completed to-do checklist stays expanded | collapse required the mounted panel to observe the plan unfinished first, so a settled plan read on load never collapsed | `collapsesWhenSettled` folds a settled plan on load unless the reader chose its state; `unfinished` signal removed; 10 model-level tests | **FIXED (unit); Electron E2E NOT RERUN** |
| D24 | P1 | Tests | `execution` / `tabs` E2E created a project without a source folder | product began requiring a folder | fixtures use `createProjectAt` | **FIXED** (prior pass) |
| D25 | P0 | Screenshot | Electron application window cannot be captured; `screenshot_capture` capability is unregistered | tools run in the server sidecar; `capturePage()` is desktop-main only and no server→main channel exists | not implemented | **OPEN** |
| D26 | P0 | Screenshot | `screenshot_analyze` does not exist | `Generate` exposes text only; no vision entrypoint, model-capability check or transmission approval | not implemented | **OPEN** |
| D27 | P1 | Screenshot | File Activity, Task Replay and the To-Do checklist do not display screenshot evidence | no renderer surface reads screenshot artifacts | not implemented | **OPEN** |
| D28 | P2 | Screenshot | Browser popup capture is not separately exercised | popups are selectable tabs; no scenario runs one | not implemented | **OPEN** |

## Fixed-source summary (this pass)

- `packages/core/src/screenshot/compare.ts` — PNG comparison with tolerance, allowed ratio, excluded
  regions, changed-region clustering and a difference image, using the existing Photon runtime.
- `packages/core/src/image/photon-loader.ts` — extracted runtime loader shared with `image/photon.ts`.
- `packages/core/src/tool/plugin/screenshot.ts` — `screenshot.compare` with permission assertion and
  project-confined paths; registered in `packages/core/src/plugin/internal.ts`.
- `packages/session-ui/src/timeline/task-panel-model.ts` — `collapsesWhenSettled`.
- `packages/app/src/session/timeline/session-task-panel.tsx` — collapse on load; removed `unfinished`.
- `packages/desktop/src/shared/ipc-rpc/extensions.ts`, `main/ipc-handlers/extensions.ts`,
  `main/extension/host.ts`, `renderer/extensions.ts` — grant/revoke RPCs, handlers, granted set.
- `packages/gui-extensions/src/sdk/bridge.ts` — `permissions`/`grants` and `grant`/`revoke`.
- `packages/app/src/runtime/extension/settings-page-dev.tsx` — capability approval surface.
- `packages/app/src/runtime/i18n/en.ts` — English source copy for that surface.

Tests added: `packages/core/test/screenshot-compare.test.ts`,
`packages/core/test/screenshot-tool.test.ts`,
`packages/session-ui/src/timeline/todo-collapse.test.ts`. Two test doubles gained the new bridge
methods so they still implement the interface; no assertion was weakened.

No assertion was removed or loosened to obtain a green result.

### Second pass (2026-11-23)

- **D25 (application capture)** — moved from "not implemented" to **PARTIAL**. The bridge contract
  (`experimental.desktop`), its server-side authorization, timeouts, cancellation and the
  `screenshot.capture` tool exist and pass 9 focused tests. The Electron main-process handler that
  attaches and calls `webContents.capturePage()` does not exist, so capture still fails closed and no
  application screenshot has been produced. **OPEN**.
- **D26 (screenshot analysis)** — unchanged, **OPEN**.
