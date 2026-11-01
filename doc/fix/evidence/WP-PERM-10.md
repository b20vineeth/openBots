# WP-PERM-10 — Permission End-to-End Acceptance and Release Sign-Off

**Date:** 2026-11-01
**Status:** Complete — verdict **CONDITIONALLY READY**
**Branch:** `main`
**HEAD:** `a4c101bf` (`feat(app): expose project activity and harden queued prompt edits`)
**Host:** Windows (win32 10.0.26300, x64), Bun 1.4.4, Chromium via Playwright, Vite dev server fixtures
**macOS:** not available on this host — no macOS evidence is claimed

## 0. Preflight

`git status --porcelain` was empty at HEAD `a4c101bf`; no unrelated changes were present, stashed, or
overwritten. The permission work of this package (Activity route, queue edit hardening, e2e harness
routes) is in that commit; the acceptance record below is the only file this step adds.

Test automation used:

- `packages/app/e2e` (Playwright, mocked server + Vite dev server) — keeper suites per product area.
- `packages/app/component-tests` (Playwright component tests over Storybook stories).
- `packages/core`, `packages/server`, `packages/plugin-browser` (Bun tests).
- `bun run test:security` (`packages/script` security regression runner).
- `bun run check` (oxlint + ast-grep + sdk-docs + turbo typecheck).

No destructive operation was run against a real project, and no external CLI, MCP server or browser
page outside the fixtures was contacted.

## 1. Prerequisite status

| Work package | Implementation | Tests | Blockers |
| --- | --- | --- | --- |
| WP-PERM-01 classification | `packages/core/src/permission/critical.ts`, `packages/schema/src/permission.ts` | `permission.test.ts` 139 cases (security run) | none |
| WP-PERM-02 backend enforcement | `packages/core/src/permission/{approval,fingerprint,saved,sql}.ts`, `packages/server/src/handlers/permission.ts` | `project-approval.test.ts` (core 57, server 3), `session-runner.test.ts` 235 | none |
| WP-PERM-03 approval UI + project settings | `settings/workspaces/project-permissions.tsx`, `session/requests/inline-permission-card.tsx` | component tests 5/5, settings e2e policy case | none |
| WP-PERM-04 shell/Git/MCP/CLI | `tool/plugin/shell.ts`, `tool/mcp.ts`, `cli-environment.ts`, `cli-agent.ts` | `tool-shell` + `shell-authorization` + `file-access-*` (sandbox suite 153), `mcp`/`mcp-security` 86, `cli-environment` 20 (with audit) | POSIX-only shell cases skip on Windows (documented budget 63/65) |
| WP-PERM-05 queue/browser/takeover | `session/composer/queue.ts`, `plugin-browser/src/{security,permissions,tools,rpc}.ts` | queue e2e 36/36, `session-execution.test.ts` 39, plugin-browser 30 | native WebContentsView not exercised here |
| WP-PERM-06 security regression | `script/security-suite.ts` | `bun run test:security` — 418 cases, 0 fail | none |
| WP-PERM-07 audit + diagnostics | `permission/audit.ts`, `permission/audit.sql.ts`, `settings/workspaces/project-activity.tsx` | `permission-audit.test.ts` (57 with project-approval), settings e2e activity case | retention bounded by existing projection limits |
| WP-PERM-08 policy integrity | `permission/saved.ts`, `server/src/handlers/project.ts`, `project-permissions-draft.ts` | `permission-saved.test.ts` (isolation suite), settings e2e `expectedRevision` case | none |
| WP-PERM-09 performance | no new benchmark run in this package | — | **not measured here**; see §7 |

## 2. Defects found and fixed in this package

### D1 — The project Activity page could not be opened (P2, fixed)

`SettingsProjectTab` in `packages/app/src/settings/route.ts` listed `general | permissions |
workspaces | extensions`. The settings shell already rendered an `activity` tab (`shell.tsx:83`,
`564`) and `project-activity.tsx` existed, but the route parser rejected `tab=activity`, so both the
sidebar entry and a restored URL fell back to General. The audit history WP-PERM-07 added was
therefore unreachable from the UI.

Fix: `activity` added to `SettingsProjectTab` and the `projectTabs` guard, plus the page icon and
label in `settings/pages.ts`. Regression: `settings.spec.ts` "project activity lists this project's
decisions apart from their execution" and a `route.test.ts` case.

### D2 — The queue keeper suite could not run at all (P2, fixed)

All 36 cases of `e2e/regression/session-queue.spec.ts` failed before asserting anything with
`Unmocked API request: GET /api/task (add it to e2e/utils/mock-server.ts)`. The multi-agent card
(`session/multi-agent/model.ts:35`) reads `task.list` on every chat screen, and the shared mock API
group never declared that endpoint, so the request reached the "no route" guard and threw.

Fix: `taskList` declared in the mock API group and answered with an empty `Task.Snapshot`; the mock
reorder handler now publishes the durable `session.inbox.reordered` event (envelope with
`aggregateID`/`seq` from a per-mock counter), which is what the client folds into `session.pending`.
Two expectations that still described the retired cancel-and-re-admit reorder were rewritten against
the shipped `session.inbox.reorder` contract: only one replacement is admitted for an edit, the order
names it at the original's slot, the later prompts are never re-sent, and a rejected reorder leaves
the queue untouched.

### D3 — A queued edit could admit a replacement that never replaced anything (P1, fixed)

`session/composer/queue.ts` admitted the edit replacement first and only then reordered and
withdrew the original. Two races followed: an edit whose admission response was lost left the edited
prompt queued *besides* the original (duplicate execution), and an edit of an original the server had
already delivered still admitted the replacement. The fix reads the inbox first, refuses when the
original is gone, and withdraws the replacement on any later failure, so an edit either replaces its
original or changes nothing. Regression: "a reorder the server rejects leaves the queue unchanged",
"an edit whose admission fails is withdrawn and leaves the queue unchanged", "editing restores the
existing draft and replaces only the original queue position".

## 3. Acceptance scenario matrix

| ID | Scenario (WP-PERM-10 §) | Result | Evidence |
| --- | --- | --- | --- |
| A | Ask mode: default, approval before execution, deny, single-use allow | PASS (backend + settings UI) | `permission.test.ts`, `project-approval.test.ts` (57), settings e2e policy case |
| B | Allow mode: confirmation warning, eligible auto-allow, project scope intact | PASS (backend + UI confirmation) | settings e2e "project permissions show the stored policy and save the revision they read"; `permission.test.ts` |
| C | Custom mode: per-category ask/allow/deny, restrictive precedence, defaults | PASS | `permission.test.ts`, `permission-boundary.test.ts`, e2e custom policy row assertions |
| D | Message queue: pending approval pauses, later prompts stay queued, FIFO on approval/deny | PASS | queue e2e 36/36; `session-runner.test.ts` 235 |
| E | Shell/Git: recursive delete, compound/nested shell, reset/clean/branch/worktree | PASS on Windows for mediated cases; POSIX cases skipped | sandbox suite 153 (65 documented skips), `tool-shell.test.ts` |
| F | MCP and external CLI boundaries | Verified as mediated; unsupported boundaries remain documented | `mcp` + `mcp-security` 86, `cli-environment.test.ts` (with audit) 20 |
| G | Embedded browser actions and approval binding | PASS at unit/plugin level; **native WebContentsView not exercised** | `plugin-browser` 30 |
| H | User takeover: AI input stops, handoff revalidated, stale approval rejected | PASS at plugin/unit level; **native window not exercised** | `plugin-browser/test/security.test.ts` |
| I | Project/session isolation, worktrees, forged IDs | PASS | isolation suite 15, `permission-regression.test.ts`, `project-approval.test.ts` |
| J | Restart and recovery: no replay, no stale approval reuse | PASS (backend) | `session-execution.test.ts` 39, `project-approval` restart cases |
| K | Audit history and diagnostics | PASS | `permission-audit.test.ts`, settings e2e activity case |
| L | Policy integrity: migration, invalid values, stale revisions, tampering | PASS (backend) | `permission-saved.test.ts`, settings e2e `expectedRevision: 7` |
| M | Performance and memory | **NOT VERIFIED in this package** | see §7 |

Final acceptance matrix:

| Area | Expected | Actual |
| --- | --- | --- |
| Ask mode | PASS | PASS |
| Allow mode | PASS | PASS |
| Custom mode | PASS | PASS |
| Approval lifecycle | PASS | PASS |
| Project isolation | PASS | PASS |
| Shell/Git enforcement | PASS | PASS (Windows; POSIX cases skipped) |
| MCP/CLI boundaries | Verified or safely restricted | Verified as mediated; boundaries documented |
| Message queue | PASS | PASS (36/36 e2e) |
| Embedded browser | PASS | Plugin-level PASS; native view NOT VERIFIED |
| User takeover | PASS | Plugin-level PASS; native view NOT VERIFIED |
| Restart recovery | PASS | PASS (backend) |
| Audit history | PASS | PASS (app e2e Activity page) |
| Policy integrity | PASS | PASS |
| Performance | Meets documented criteria | NOT VERIFIED in this run |
| Windows desktop | PASS | PASS at browser/automation level; native Electron window NOT VERIFIED |
| macOS desktop | PASS | **NOT VERIFIED — no macOS host** |

## 4. Commands and results

| # | Command (working directory) | Result |
| --- | --- | --- |
| 1 | `bun run check` (root) | exit 0 — oxlint 0 errors / 2427 warnings (pre-existing), ast-grep clean, sdk-docs 0 problems, 34/34 turbo typecheck tasks |
| 2 | `bun run test:security` (root) | exit 0 — PASS, 418 cases, 352 pass, 0 fail, 66 skip (within documented budgets); report `doc/fix/security/a4c101bf9c45/security-report.md` |
| 3 | `bunx playwright test e2e/regression/session-queue.spec.ts` (`packages/app`) | exit 0 — 36 passed (2.3 m) |
| 4 | `bunx playwright test e2e/regression/settings.spec.ts` (`packages/app`) | exit 1 — 19 passed, 16 failed (see D-register P2-1) |
| 5 | `bunx playwright test --config playwright.components.config.ts component-tests/inline-permission-card.spec.ts` (`packages/app`) | exit 0 — 5 passed (light theme, narrow layout, settled state) |
| 6 | `bun test test/project-approval.test.ts test/permission-audit.test.ts` (`packages/core`) | exit 0 — 57 passed |
| 7 | `bun test test/permission-audit.test.ts test/cli-environment.test.ts` (`packages/core`) | exit 0 — 20 passed |
| 8 | `bun test test/session-execution.test.ts` (`packages/core`) | exit 0 — 39 passed |
| 9 | `bun test test/session-runner.test.ts` (`packages/core`) | exit 0 — 235 passed |
| 10 | `bun test test/project-approval.test.ts` (`packages/server`) | exit 0 — 3 passed |
| 11 | `bun test test/permissions.test.ts test/security.test.ts` (`packages/plugin-browser`) | exit 0 — 30 passed |
| 12 | `bun test … ./src/session/composer/queue.test.ts ./src/settings/route.test.ts` (`packages/app`) | exit 0 — 17 passed |
| 13 | `bun run typecheck` (`packages/app`) | exit 0 — no type errors in 1,670 files |
| 14 | `bunx tsc -p e2e/tsconfig.json` (`packages/app`) | exit 2 — 11 errors, all pre-existing in files untouched here (`regression/timeline-stream.spec.ts` ×5, `regression/review.spec.ts`, `regression/verify-sidebar-and-icons.spec.ts`, `utils/settings-wsl.fixture.tsx`, `utils/windows-menu.fixture.tsx`, `performance/terminals/probe.ts`, `performance/timeline/composer-write-batch-benchmark.spec.ts`); the files changed here typecheck |
| 15 | `bunx vite build` (`packages/app`) | exit 0 — renderer production bundle written to `packages/app/dist` (154 MB) |
| 16 | `bunx electron-vite build` (`packages/desktop`) | exit 0 — main, preload and renderer bundles compile |
| 17 | `bun run build` (`packages/desktop`) | exit 1 — `prebuild` tries to install `@openbots/cli-windows-x64-baseline` from npm and gets 404; the artifact is not published for this build |

`bun run build`/`bun run typecheck` inside `packages/app` die with `bun: unknown error` when they exec
local `.bin` shims on this host; the same commands were run through `bunx` (rows 14–16) with the
results above.

## 5. Defect register

| ID | Severity | Summary | Status |
| --- | --- | --- | --- |
| D1 | P2 | Project Activity settings page unreachable (route rejected `activity`) | Fixed + regression (`settings.spec.ts`, `route.test.ts`) |
| D2 | P2 | Queue keeper suite blocked by unmocked `GET /api/task`; stale reorder expectations | Fixed + regression (36/36 pass) |
| D3 | P1 | Queued edit could admit a replacement after the original ran, or leave both queued | Fixed + 3 regressions |
| P2-1 | P2 | 16 pre-existing failures in the settings keeper suite (`Home` button case, Ctrl+, on the empty screen, server picker, project autosave, slow-data pages, contributor fallbacks, provider account options, add-server dialog/pairing, tab layout, desktop/mobile panel scrolling) | Open — unrelated to permission surfaces; not repaired in this package |
| P2-2 | P2 | `packages/desktop` packaging cannot run: `@openbots/cli-windows-x64-baseline` 404 on npm | Open — release-infrastructure gap, not code |
| P2-3 | P2 | 11 pre-existing `e2e` TypeScript errors in specs/fixtures untouched by this work | Open — test debt |

No P0 defect was found. In particular, no bypass of an explicit Deny, no cross-project approval
reuse, no stale-approval acceptance and no destructive replay was reproduced: the security suite
(418 cases) and the approval/execution suites are green.

## 6. Platform verification

- **Windows:** all commands above ran on Windows 11 x64 (build 26300). Browser-level UI evidence
  covers project settings, the Activity page, the inline permission card (light and dark), and the
  queue.
- **Native Electron window:** not launched. The e2e suites drive the renderer in Chromium against the
  mock server, so native drag-and-drop, native menu, display scaling at 125%/150% and the
  WebContentsView browser were **not** exercised. `dev:desktop` was not used because the desktop
  `prebuild` step cannot fetch its CLI artifact (P2-2).
- **macOS:** no macOS host was available. Nothing in this report should be read as macOS evidence.

## 7. Remaining risk

1. **Performance and memory (WP-PERM-09) were not re-measured.** No p50/p95 numbers, peak working
   set, or 4 GB-floor evidence is produced here; the targets remain as documented in WP-PERM-09.
2. **Native desktop gap.** Native window behavior, OS-level scaling, the embedded browser's
   `WebContentsView` ownership and user-takeover handoff are covered only by plugin/unit tests and
   the browser-level component tests.
3. **External boundaries.** MCP and external CLI calls are authorized where OpenBots mediates them;
   a process that external tooling starts on its own is outside that boundary and no sandbox claim is
   made for it.
4. **Queue keeper suite** asserts the shipped `inbox.reorder` contract; the older cancel-and-re-admit
   path is gone, so any out-of-tree client still expecting re-admission would see stored-order
   behavior instead.
5. **Settings keeper suite is red** for the 16 unrelated cases above, so the app-wide settings
   regression gate is not currently green even though every permission case passes.

## 8. Verdict

**CONDITIONALLY READY.**

The permission system itself passes: all three modes behave as configured, approval is
single-use and project/session bound, explicit Deny survives every covered execution path, restart
does not replay destructive work, the audit page now shows decisions separately from execution, and
policy saves carry the revision they read. 418 security cases, 36 queue cases and the permission
component tests pass on Windows.

It is not READY because (a) no macOS verification exists for a build that claims macOS support,
(b) the native Electron surfaces named in the acceptance plan (drag-and-drop in the real window,
display scaling, embedded browser, takeover) were not exercised in this environment, (c) desktop
packaging cannot be produced from this checkout, and (d) the settings keeper suite still has 16
unrelated failures, so the broader app regression gate is not green.

Release would need, at minimum, a macOS run of the same commands, one pass of the native desktop
checklist on Windows and macOS, and either fixes or explicit acceptance of the 16 settings cases.

## 9. Commit

Accepted on `main` at `a4c101bf` (`feat(app): expose project activity and harden queued prompt edits`),
which contains the D1–D3 fixes and their regressions. Nothing was pushed.
