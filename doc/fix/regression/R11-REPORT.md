# WP-R11 — Comprehensive Regression and Release Readiness (re-run)

**Decision: WP-R11 BLOCKED — release NOT READY.**

Supersedes the earlier report written against `origin/main@03ace4c6`. That report correctly stopped at the
WP-R07/WP-R08/WP-R10 prerequisite; those branches have since merged, so this pass re-audited the gates on the
current candidate and executed the regression work that was previously blocked.

## 1. Repository and candidate

| Item | Value |
| --- | --- |
| Repository | `https://github.com/b20vineeth/openBots` (`b20vineeth/openBots`) |
| Default branch | `main` |
| `origin/main` HEAD | `6810d83012dd5ed8a38dc45279c9ff1ccf51c1d7` — *Merge pull request #165 from b20vineeth/docs/OB-r13-release* |
| Integration worktree | `.worktrees/OB-r11-closure` |
| Integration branch | `fix/OB-r11-closure` (from `origin/main`) |
| Source checkout | left untouched on `fix/OB-project-folder-icons` with its pre-existing untracked files |
| Host | Windows 11 Home 10.0.26300 x64, 15.72 GB RAM, Bun 1.4.4, Node 24.14.1 |
| macOS | **not available** |

All reported feature branches (`fix/OB-lifecycle-p0`, `fix/OB-code-intelligence`,
`feature/OB-release-regression`, `docs/OB-r11-regression`, `docs/OB-r13-release`, plus `fix/OB-queue-hold`
and `feature/OB-extension-sdk`) are ancestors of `origin/main`. There was nothing left to integrate.

## 2. Gate results

| Gate | Result | Evidence |
| --- | --- | --- |
| A — WP-R07 lifecycle | **PARTIAL** | hold + revert/undo tests pass; prompt edit UI-only; checkpoint/crash-with-queue untested |
| B — WP-R08 extensions | **FAILED (P0)** | journal tested, never consulted by the host; install auto-enables |
| C — WP-R10 intelligence | **PARTIAL** | index/callers 26 tests pass; no JDT LS, no log RCA |
| D — regressions | **PARTIAL** | two product defects fixed; open failures classified |
| E — Windows launcher | **RESOLVED as dev-setup** | packaging + CI provision it; runtime discovery verified |
| F — security | **PARTIAL / one P0 open** | see `SECURITY-VERIFICATION.md` |
| G — Electron workflows | **PARTIAL** | 2/2 lifecycle scenarios pass; workflow matrix not executed |
| H — cross-platform | **Windows PARTIAL, macOS BLOCKED** | `WINDOWS-VERIFICATION.md`, `MACOS-VERIFICATION.md` |
| I — crash/stress/performance | **NOT TESTED** (soak) | `STRESS-PERFORMANCE.md`, `CRASH-RECOVERY.md` |
| J — CI | **PARTIAL** | Windows leg builds the launcher; macOS runners cannot be exercised from here |

## 3. What was implemented and verified

**Product fixes**

1. `packages/core/src/cli.ts` — `resolveExecutable`/`executableDirectories` now use the path semantics of the
   `platform` they are asked about (`path.posix` for darwin/linux, `path.win32` for Windows) instead of the
   host. macOS PATH/Homebrew resolution was previously host-dependent.
2. `packages/core/src/model.ts` — `OPENBOTS_DISABLE_FREE_MODELS` now hides free models from `openbots-go` as
   well as `openbots`; the filter had kept the upstream `opencode-go` id.

**Test corrections (no assertion was weakened to go green)**

- `cli.test.ts`: macOS scenario builds POSIX paths; POSIX execute-bit case skipped on Windows with the reason.
- `filesystem-scope.test.ts`: confinement test asserts the real invariant (enforced ⇒ driver + launcher +
  protocol; not enforced ⇒ driver `none` + reason; `require` outcome agrees with `probe`).
- `capability-selection.test.ts`: replaced a wall-clock cache comparison (single-entry cache, 25 distinct
  tasks) with a deterministic referential cache assertion plus the responsiveness bound.
- `session-runner.test.ts`: transcript views exclude instruction notices, which WP-R10 now emits.
- `location-layer.test.ts`: expectation updated to the built-in catalog the layer actually activates.
- `model-free.test.ts`: asserts the model id **and** the remediation guidance.

## 4. What remains

Open P0: extension capability enforcement (D1).
Open P1: auto-OAuth settle (D10), sandbox watchdog isolation (D11), ModelsDev remote-catalog tests (D12),
session project identity + shell timeouts (D13), 18 server failures (D14). Blocked: macOS. Not tested:
soak/stress, the Electron workflow matrix, crash with queued work.

## 5. Final completion table

| Category | Result |
| --- | --- |
| Repository and HEAD | `b20vineeth/openBots` @ `6810d830` |
| Integration branch | `fix/OB-r11-closure` |
| WP-R07 status | PARTIAL |
| WP-R08 status | FAILED (P0) |
| WP-R10 status | PARTIAL |
| WP-R11 status | BLOCKED |
| Core tests passed/failed | 7,535 / 165 baseline (mixed with edits); clean re-run incomplete at 57 failures (host restart, no total). See `TEST-RESULTS.md` §1 |
| Server tests passed/failed | 146 / 18 |
| Electron E2E | 2 / 2 lifecycle scenarios passed; workflow matrix NOT TESTED |
| Security verification | PARTIAL — one P0 boundary failure open |
| Windows verification | PARTIAL |
| macOS verification | BLOCKED |
| Crash recovery | PARTIAL — idle crash verified, queued-work crash NOT TESTED |
| Stress and soak results | NOT TESTED |
| P0 defects fixed | 0 confirmed P0 fixed; D1 remains |
| Remaining P0 defects | 1 (D1) |
| Remaining P1/P2 defects | 5 open P1, 3 classified P2/test |
| Source changes | 2 files (`cli.ts`, `model.ts`) + 6 test files + reports |
| Commit SHA | `7751d457009ef503a93074037f234066167f6be1` (pushed; confirmed by `git ls-remote`) |
| PR status | branch pushed to `origin/fix/OB-r11-closure`; **no PR created** — the GitHub CLI is not installed on the host. Open it at `https://github.com/b20vineeth/openBots/pull/new/fix/OB-r11-closure` |
| Release readiness | **NOT READY** |

## 6. Reproducing this evidence

```
git worktree add .worktrees/OB-r11-closure -b fix/OB-r11-closure origin/main
bun install --frozen-lockfile
bun run --cwd packages/core build:sandbox-launcher
# optional, only where ripgrep is not installed: openbots_RIPGREP_DOWNLOAD=1 bun test test/ripgrep-binary.test.ts
bun run check
cd packages/core && bun run test
cd ../server && bun test
cd ../desktop && bun run test:e2e:lifecycle
```

Logs and failure extracts: `doc/fix/regression/evidence/2026-11-23/`.
