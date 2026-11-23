# WP-R11 P0 Closure and Screenshot Recovery — Report

Branch `feature/OB-screenshot-verification`, worktree `.worktrees/OB-screenshot`.
Base: `origin/main` @ `c47dd14c`. The branch is one commit ahead of that base and zero behind it, so no
rebase was needed.

| Pass | Commit | Scope |
| --- | --- | --- |
| Previous | `92a957e0` | Browser element/region/viewport capture, PNG dimensions, permission-card approved state |
| This pass | `6cea363f` | Screenshot comparison, to-do collapse repair, extension capability approval surface |

## 1. Environment

| Item | Value |
| --- | --- |
| Repository | `b20vineeth/openBots` |
| Worktree / branch | `.worktrees/OB-screenshot` / `feature/OB-screenshot-verification` |
| Base commit | `c47dd14c` (Merge PR #166) |
| Host | Windows 11 Home 10.0.26300 x64 |
| Runtime | Bun 1.4.4, Node 24.14.1 |
| Image runtime | Photon (`@silvia-odwyer/photon-node` 0.3.4), already a `packages/core` dependency |

No dependency was installed and no lockfile changed in this pass.

## 2. What this pass implemented

### P0-04 Screenshot comparison — IMPLEMENTED and unit-verified

- `packages/core/src/screenshot/compare.ts` decodes both PNGs through the Photon runtime this build
  already ships for image normalization. No new dependency was added.
- Per-channel tolerance (`0–255`), an allowed changed-pixel ratio (`0–1`), and excluded dynamic
  regions (animations, clocks, live counters) are configurable per comparison.
- Output: exact changed-pixel counts and ratio, bounding box, square clusters of changed tiles
  (largest first), the excluded regions, a difference PNG (changed pixels red, unchanged pixels
  dimmed), and a verdict of `identical`, `changed` or `dimensions_changed`.
- A dimension change is compared pixel for pixel with each image's own row stride, so the new area is
  reported as a difference instead of being cropped or shifting every row.
- The tool (`screenshot.compare`) requires `screenshot.compare` permission, refuses a non-PNG and any
  path outside the project before reading it, writes the difference image inside
  `.openbots/screenshots`, and states that a visual difference is evidence, not a confirmed
  regression.
- The Photon loader was extracted to `packages/core/src/image/photon-loader.ts` and reused by
  `image/photon.ts`, so the runtime guard exists once.

Evidence: 7 tests in `packages/core/test/screenshot-compare.test.ts`, 3 in
`packages/core/test/screenshot-tool.test.ts`, all passing. The traversal and non-PNG refusals are
covered.

### P0-06 To-Do state regression — FIXED at the model layer

Root cause: `session-task-panel.tsx` collapsed a checklist only when the mounted panel had observed
the plan *unfinished* first (`wasUnfinished.has(plan.id)`). A settled plan read after mount had never
been watched settling, so it stayed expanded — exactly the `TODO-E2E-02` failure.

- `collapsesWhenSettled(plan, chosen)` in `packages/session-ui/src/timeline/task-panel-model.ts`
  folds a settled plan unless the reader explicitly chose that plan's expansion.
- `SessionTaskPanel` uses it on every snapshot apply, including the first load, and the now-redundant
  `unfinished` signal was removed.
- Verification wording is now protected by tests: incomplete verification reads `Needs verification`
  with a warning tone, failed verification reads `Verification failed` with a danger tone, and a
  report that has not loaded does not fabricate a warning.

Evidence: 10 tests in `packages/session-ui/src/timeline/todo-collapse.test.ts`, all passing. The
Electron plan suite was **not re-run** in this pass, so the browser-level assertion remains
unconfirmed.

### P0-01 Extension permission architecture — PARTIAL

Implemented in this pass:

- `ExtensionGrant` / `ExtensionRevoke` RPCs, IPC handlers, renderer bridge methods, and the `grants`
  set in the installed-extension payload.
- An approval surface in the extensions settings page lists every declared capability of an installed
  extension as `Approved` or `Not approved — this capability is denied`, with Approve and Revoke
  actions. Built-ins are trusted by installation and show nothing to approve.
- Grants and revocations persist in the existing journal and every decision is audited; the backend
  still fails closed at activation and at each privileged accessor (`policy.decide`).

Still missing:

- **Project-scoped grants.** The extension host creates one app-scoped context per extension instance
  and its privileged getters are read without a window or project in scope. A correct project scope
  needs a window-scoped privileged context (or an equivalent per-call scope) before the check can
  name a project; today's `allow(id, capability)` cannot. Implementing it with a "last window's
  project" would be a cross-project authorization hole, so it was not done.
- Capability enforcement for the new screenshot tools is through the existing Permission service, not
  the GUI-extension capability policy; the two systems are unrelated.

Evidence: `packages/desktop/src/main/extension` 77 pass / 0 fail (7 files), unchanged by this pass;
`bun run check` passes. No Electron scenario installed an extension or drove the approval UI.

## 3. What remains unimplemented

| Requirement | Status | Reason |
| --- | --- | --- |
| P0-02 Electron application screenshot capture | **NOT IMPLEMENTED** | Agent tools run in the server sidecar; `webContents.capturePage()` lives in the desktop main process and no server→main capture channel exists. Adding one means a new authenticated loopback control channel with window-ownership validation, which this pass did not build. |
| P0-03 Screenshot AI analysis | **NOT IMPLEMENTED** | `Generate` exposes text-only generation; a vision call needs a new media-capable generation entrypoint plus a model-capability check and a transmission approval. Not attempted rather than faked with heuristics. |
| P0-05 File Activity / Task Replay / To-Do evidence | **NOT IMPLEMENTED** | No renderer surface consumes screenshot evidence as an image yet. |
| Project-scoped extension grants | **BLOCKED on host context design** | See §2. |
| P0-07 Core/server/browser regression closure | **NOT RUN** | No fresh full core, server or app suites were run in this pass; the prior pass's 13 server failures and incomplete core total still stand. |
| P0-08 Real Electron verification | **NOT RUN** | The app was not launched in this pass. |
| P0-09 Security negative suite | **PARTIAL** | Path confinement and non-PNG refusal are covered for `screenshot.compare`; the broader negative matrix was not executed. |
| P0-10 macOS | **BLOCKED** | No macOS host. |

## 4. Commands and results (this pass)

| Command | Working dir | Result |
| --- | --- | --- |
| `bun run check` | worktree root | **exit 0**, 34/34 turbo tasks (24 cached), 30.1 s |
| `bun test test/screenshot-compare.test.ts` | `packages/core` | **7 pass / 0 fail** |
| `bun test test/screenshot-tool.test.ts` | `packages/core` | **3 pass / 0 fail** |
| `bun test test/playwright.test.ts test/config/image.test.ts` | `packages/core` | **26 pass / 0 fail** |
| `bun test --conditions=browser src` | `packages/session-ui` | **394 pass / 0 fail** |
| `bun test src/main/extension` | `packages/desktop` | **77 pass / 0 fail** |
| `bun typecheck` | `packages/core`, `packages/session-ui`, `packages/desktop`, `packages/gui-extensions` | all exit 0 |

A first session-ui run without `--conditions=browser` failed one Solid client-only API test; the
package's documented test script uses `--conditions=browser`, and with it the suite is green. That
failure was an invocation error, not a product defect.

## 5. Git

- Source and tests: commit `6cea363f41c34ed575e3a50383353b972538a67c` on
  `feature/OB-screenshot-verification`, pushed and confirmed with `git ls-remote` as the branch tip.
- The worktree's pre-existing `doc/audit/screenshots/.run.json` modification and two untracked audit
  directories were left untouched and uncommitted.
- No pull request was opened: the GitHub CLI is not installed on this host.

## Second pass (2026-11-23)

The desktop bridge contract, the server-side authorization half and the `screenshot.capture` tool are
implemented and verified at the unit boundary (9 tests, `bun run check` 34/34). The Electron host that
would attach to the bridge and capture the application window is **not implemented**, so P0-02 remains
open: the tool fails closed with `[desktop.unavailable]` and no application screenshot exists.
P0-03 (vision analysis), project-scoped grants (D21), evidence surfaces and the real Electron matrix
were not started in this pass. The branch is level with `main` (`feff63ad`) and the decision stays
**NOT READY**.
