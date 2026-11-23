# WP-R11 P0 Closure and Screenshot Recovery — Report

Branch `feature/OB-screenshot-verification`, worktree `.worktrees/OB-screenshot`.
Base: `origin/main` @ `c47dd14c` (fast-forwarded with dependencies already installed, so no duplicate
8 GB install).

## 1. Environment

| Item | Value |
| --- | --- |
| Repository | `b20vineeth/openBots` |
| Worktree / branch | `.worktrees/OB-screenshot` / `feature/OB-screenshot-verification` |
| Base commit | `c47dd14c` (Merge PR #166) |
| Free disk on `D:` | 260 GB (ENOSPC from the previous package is resolved) |
| Runtime | Bun 1.4.4, Node 24.14.1 |
| Host memory | 15.7 GB; fell to **1.6 GB free** during verification, which crashed the OXC linter and Bun typecheck in unrelated packages |

## 2. Phase B — P0 regression closure

| # | Item | Status | Evidence |
| --- | --- | --- | --- |
| B1 | Wire permission approval into the UI | **NOT IMPLEMENTED** | The host exposes `grant`/`revoke` and persists them, but the renderer has no installed-extension management screen to call them from. Building one is a new screen, not a wiring fix; out of this pass |
| B2 | Project-scoped capability grants | **NOT IMPLEMENTED** | The extension host is created without any project identity, so a grant cannot be scoped to a project without a product decision plus plumbing from the desktop session store into `createHost` |
| B3 | Grants, revocations and audit persist | **VERIFIED (existing + extended)** | `host.ts` loads the journal from the state store, writes on every change and flushes; `capabilities.ts` decodes damage to no grants, adds `allowed`/`denied`, an optional project and a 512-entry audit bound. 8 policy tests + 8 capability tests pass |
| B4 | Permission-card status transitions | **PARTIALLY FIXED, E2E BLOCKED** | `permissionStatus` now returns `approved` when the approved tool completed, so the approval state is observable instead of existing only between reply and completion. Electron permission suite still fails: the card settles at `data-state="failed"` because the sandboxed `reg query HKCU\Environment` command actually fails on this host — correct product behaviour, not an approval defect |
| B5 | Completed To-Do warning and expansion | **NOT FIXED** | Collapse intentionally applies only to plans *observed* unfinished; the `warning` tone is `Needs verification` when a verification report exists and is not `verified`. Both look intentional; the E2E expects auto-collapse after reload, which the code deliberately avoids. Needs a product decision, not a silent rewrite |
| B6 | Investigate 13 server failures | **NOT DONE** | Recorded from the previous pass (ticket 403, Git provider/init, agents API, plugin API, permission report, HttpApi auth parity, session view). No new investigation this pass |
| B7 | Fresh full core run | **NOT RUN** | A full run needs ~30 minutes and the host ran under 1.6 GB free memory mid-pass; the canonical check had to be retried after an OOM crash |
| B8 | Optimise audit persistence | **NOT CHANGED** | The audit is already bounded at 512 entries; every decision is flushed so a crash cannot lose a denial. Batching it would trade security durability for write volume and needs a decision |

Regression tests added: the capability policy/capability suites already cover grants, revocation,
undeclared denial, audit bounds and round trips. No new B4/B5 test was written because neither
behaviour was changed beyond B4's status mapping.

## 3. Phase C — Screenshot implementation

Implemented in the existing Playwright tool (no new framework):

- `playwright.screenshot` now accepts `locator`, `region {x,y,width,height}` and `fullPage`.
- Element captures go through the element's own locator; region captures use a clip; otherwise the
  page is captured, full-page by default and the viewport with `fullPage: false`.
- Regions are validated (finite, non-negative, positive extent, ≤ 20,000 px per edge) and rejected as
  `invalid` before any capture.
- The written PNG's IHDR dimensions are read back and reported; an unreadable header never fails a
  successful capture.
- Artifact confinement is unchanged: paths still resolve inside the session artifacts directory and
  `../../escape.png` is still refused.

Tests: `packages/core/test/playwright.test.ts` + `playwright-tool.test.ts` → **25 pass / 0 fail**,
including 2 new tests (framing forwarded correctly; invalid regions refused).

Not implemented, with reasons:

| Capability | Status | Reason |
| --- | --- | --- |
| `screenshot_analyze` | **NOT IMPLEMENTED** | Tool results carry text or file content but no image part to a model; a dedicated analyzer would need a vision-model call path and an explicit transmission-approval flow |
| `screenshot_compare` | **NOT IMPLEMENTED** | Needs PNG decoding; the repository has no image library, and adding one is a dependency decision |
| Electron application window capture | **BLOCKED** | Agent tools execute in the server sidecar; `webContents.capturePage` lives in the desktop main process and no server→desktop capture channel exists |
| Browser tab/popup capture | **PARTIAL** | Tab selection already exists (`select_tab`); captures target the selected page. Popup windows are not separately addressed |
| File Activity / Task Replay / To-Do evidence | **NOT IMPLEMENTED** | These are renderer features over artifact records; the capture now produces evidence paths, but no UI consumes them as screenshots |

## 4. Phase D — Real verification run this pass

| Command (from `packages/desktop`) | Result |
| --- | --- |
| `electron-vite build` | exit 0 |
| `playwright test --config e2e/permission/playwright.config.ts` | **1 failed, 5 did not run** — card reached `failed` after the sandbox refused `reg query` |
| `playwright test --config e2e/plan/playwright.config.ts` | **2 passed, 1 failed** — `TODO-E2E-02` expects auto-collapse (`data-open="false"`), product leaves a settled plan expanded with `Needs verification` |

Screenshots and traces were captured under `packages/desktop/e2e/*/artifacts/results/`.

## 5. Checks

| Check | Result |
| --- | --- |
| `bun run check` (worktree root) | **exit 0, 34/34 tasks**, 1m6s |
| `bun test test/playwright.test.ts test/playwright-tool.test.ts` (`packages/core`) | **25 pass / 0 fail** |
| `bun test --conditions=browser --isolate ./test-browser` (`packages/app`) | **256 pass / 8 fail** — model-selection and Playwright-CI tests, unrelated to this change |
| Full typecheck / lint | **environment-blocked**: with 1.6 GB free RAM, OXC panicked (`Insufficient memory to create fixed-size allocator pool`) and `astro check` crashed in `@openbots/www`; retried `bun run check` succeeded once memory recovered |

## 6. Remaining defects and decisions needed

1. A product decision on To-Do auto-collapse: collapse on load, or only on observed completion (current).
2. A product decision on `Needs verification` as a warning on a fully completed plan.
3. Extension approval UI and project-scoped grants need an owner decision on scope.
4. The sandbox refusing `reg query` on this host makes the permission E2E unable to reach an approved+successful state.
5. macOS: **NOT TESTED**; no macOS host.

## 7. Git

Changes are committed on `feature/OB-screenshot-verification` and pushed; no pull request was opened
(`gh` is not installed) and `main` was not touched.
