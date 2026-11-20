# Stabilization Phase 1 — Read-Only Audit

- Date: 2026-11-20
- Baseline: `origin/main` at `a79479bf` (merge of PR #107)
- Method: repository inspection, GitHub API (PRs, workflow runs), and packaged-Electron runs already executed while delivering #106/#107. No source files were modified for this audit.

## Repository state

- `origin/main` contains #103, #104, #105, #106 and #107; **no pull requests are open**.
- Therefore several brief items are already delivered on `main`: checklist isolation (#103/#104), recorded-diff File Activity (#105), the minimal chat navigation rail (#106), and the compact response summary plus Response Changes panel (#107).
- The primary checkout (`fix/OB-stale-owner-recovery`) holds unrelated modifications (`packages/codemode/**`, `packages/script/src/security-suite.ts`, `.audit/`, `doc/fix/security/**`). Stabilization work must stay in isolated worktrees from `origin/main`.
- CI on `main` is red: the `check` and `test` workflows both failed on `a79479bf`. In `test` run `44809277362`, 20 jobs (linux, windows and macOS) failed **without a recorded failing step**, which points at runner/provisioning failure rather than test assertions.

## P0 findings

### P0-1 Configuration namespace is still OpenCode

- `packages/core/src/config/discovery.ts:12` — `names = ["opencode.json", "opencode.jsonc"]`.
- Discovery also reads `.opencode/`, `/etc/opencode`, `/Library/Application Support/opencode`, `%ProgramData%\opencode`, and the macOS MDM plist `ai.opencode.managed`.
- `packages/core/src/config.ts:30,36,473` — new configuration is still written as `opencode.jsonc`.
- `packages/desktop/e2e/support/backend.ts:183` writes the E2E fixture to `config/openbots/openbots.json`, a path discovery never reads.
- Documentation is only partly rebranded (zh-tw/zh-cn use `openbots.json`, fr still uses `opencode.json`), confirming an unfinished migration.

Impact: a user's `openbots.json` is ignored, `.opencode` state leaks into OpenBots, and E2E fixtures can be invisible to provider discovery, which then falls back to whatever provider or installed CLI the machine offers.

### P0-2 Recorded patches for `write` changes

- Reproduced in the packaged app: a `write` turn reported `+3/−0` counts with no patch, so the panel correctly stated that the change was not recorded.
- Root cause A (fixed by #107): `packages/session-ui/src/timeline/file-activity-model.ts` discarded the tool's own recorded patch when the loaded turn diff kept no patch.
- Root cause B (open): the turn-diff snapshot yields entries without `patch` for that profile, and `write` does not guarantee before/after evidence the way `edit`/`patch` do. After switching the fixture to `edit`, the panel rendered the real diff (`export const activity = 0` replaced by three added lines).
- Non-Git workspaces and credential redaction of displayed diffs remain unverified.

### P0-3 Checklist isolation

- #103/#104 are merged. The timeline still mounts the checklist twice by design: a per-turn slot (`packages/app/src/session/timeline/message-timeline.tsx:501`, gated by `checklistTurn()`) and a floating active panel (`:694`, gated by `floatingChecklist()`).
- Whether both surfaces can render for one turn, and whether a new chat inherits a previous checklist, needs an Electron regression pass that this audit did not run.

### P0-4 Project workspace resolution

- `packages/app/src/project-first/sidebar-state.ts` implements `newConversationDirectory` and `buildNewConversationInput`, deliberately returning `undefined` instead of falling back when a project names no unambiguous folder; `registerOpenedFolder` creates projects with `defaultRoot`.
- Unverified at runtime: stale project records, macOS mounted-volume paths, and cross-project leakage. Earlier E2E work needed an explicit project folder before a composer could open.

### P0-5 Test infrastructure

- `bun install` in a fresh worktree failed twice with `ENOENT … failed to link package: @sentry/server-utils@10.73.0 (copyfile)`. The worktree then lacked `@types/node` and the Electron binary, requiring manual copies from a sibling worktree before any E2E could start.
- Electron requires a per-worktree AppContainer ACL grant (`icacls … *S-1-15-2-1:(OI)(CI)(RX)`); without it launches fail with an AppContainer SID error.

## P1 findings

- **Clarification duplication**: `session-composer-region.tsx` mounts `SessionRequirementDock`, `SessionQuestionDock` and `SessionElicitationDock` together, and `session/requests/` also holds `session-requirement-dialog.stories.tsx`; security approval is separate (`InlinePermissionCard`).
- **Two navigation systems** coexist: the header `conversation-nav.tsx` panel and the timeline `question-rail.tsx` markers.
- **Dead inline File Activity**: `packages/session-ui/src/timeline/file-activity.tsx` remains only for its Storybook story and is no longer mounted.
- **Not reproduced**: "Add Variable" appears twice in `settings/environments/environments.tsx` (`:523` toolbar, `:673` empty state) but the states are mutually exclusive; "Advanced plan details" occurs once (`session-task-panel.tsx:245`).

## P2 findings

- Partial documentation rebrand, the Storybook-only component above, and `bun.lock` churn on every fresh worktree install.

## Proposed increments

1. `fix/OB-config-namespace` — native `openbots.json`/`openbots.jsonc` discovery, audited OpenBots directories and environment variables, legacy OpenCode access only through an explicit non-destructive migration, no silent CLI-provider fallback, native E2E fixtures.
2. `fix/OB-diff-snapshots` — real before/after evidence for every mutation path including `write`, in Git and non-Git workspaces; credential redaction and workspace authorization tests; response-level attribution and historical diffs re-verified.
3. `fix/OB-test-infra` — diagnose the no-step CI failures, pin the fixture provider so no test can reach a real provider, repair or document the Bun copyfile/Electron-link failure, isolate test files.
4. `fix/OB-checklist-regression` — Electron regression for new-chat isolation, historical placement, a single data owner, duplicate rendering and collapse preferences.
5. `fix/OB-workspace-resolution` — runtime verification of primary-folder selection, stale mapping, macOS volume paths and fallback prevention.
6. `fix/OB-unified-clarification` and `fix/OB-ui-duplicates` (P1) — one clarification component, removal of duplicate surfaces, dead component cleanup.

## Verification status

- Windows: local evidence exists for #106/#107 only (root `bun run check` 34/34, 25 unit tests, 14 Playwright tests green). It does not cover configuration, checklist or workspace items.
- macOS: not verified anywhere; the macOS CI jobs currently fail without steps.
- CI: red on `main`; treat as a prerequisite for any "regression suites pass" claim.
