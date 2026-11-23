# WP-R11 Test Results

Candidate `6810d830`, branch `fix/OB-r11-closure`, Windows 11 10.0.26300, Bun 1.4.4.
Every number below is from a command run in this pass. Nothing is planned or extrapolated.

## 1. Baseline full suites (before/while the fixes were applied)

The Windows launcher was built first (`bun run build:sandbox-launcher`). `rg` was **not** installed for the
core baseline, which is recorded as an environment limitation and later provisioned.

| Command | Directory | Exit | Result |
| --- | --- | --- | --- |
| `bun run test` | `packages/core` | 1 | **7,535 pass / 165 fail**, 8,833 tests in 439 files, 1,788.84 s |
| `bun test` | `packages/server` | 1 | **146 pass / 18 fail** |

**Limitation:** the core baseline overlapped the source edits in this branch (the suite reads test files as
it reaches them), so its 165 failures are a mixed baseline, not a clean post-fix result.

A clean full re-run was started after the edits. It reached **57 failures** with no final total before the
host process was terminated by an infrastructure restart (`CORE_EXIT` was never written). It is recorded as
**incomplete**, not as a pass or a fail. Its failure names are in
`evidence/2026-11-23/core-clean-failures.txt`; the baseline names are in
`evidence/2026-11-23/core-baseline-failures.txt`. The 57 include the `rg`-missing environment group, which
passes when ripgrep is provisioned (see the focused rows below), and the 8 pre-existing runner failures.

## 2. Post-fix focused suites

| Command | Directory | Result |
| --- | --- | --- |
| `bun test test/cli.test.ts` | `packages/core` | **27 pass, 1 skip, 0 fail** |
| `bun test test/filesystem-scope.test.ts test/cli.test.ts test/capability-selection.test.ts` | `packages/core` | **61 pass, 1 skip, 1 fail** → re-run after the platform-path test fix: see above |
| `bun test test/model-free.test.ts test/location-layer.test.ts` | `packages/core` | **24 pass, 5 skip, 0 fail** (5 skips are pre-existing platform cases) |
| `bun test test/ripgrep.test.ts` | `packages/core` | **20 pass, 0 fail** (after provisioning `rg`) |
| `bun test test/project-folders.test.ts test/project-folders-security.test.ts` | `packages/core` | **51 pass, 0 fail** |
| `bun test test/code-callers.test.ts test/code-index.test.ts test/code-references.test.ts` | `packages/core` | **26 pass, 0 fail** |
| `bun test test/session-revert.test.ts` | `packages/core` | **2 pass, 0 fail** |
| `bun test test/session-execution.test.ts -t held` | `packages/core` | **1 pass, 0 fail** |
| `bun test test/tool-skill.test.ts` | `packages/core` | **2 pass, 0 fail** |
| `bun test test/session-runner.test.ts` (whole file) | `packages/core` | **227 pass, 8 fail** (was 26 fail before the harness correction; the 8 remaining are present in the baseline extract) |
| `bun test test/session-create.test.ts` | `packages/core` | **48 pass, 3 fail** (project identity; two 5 s shell timeouts) |
| `bun test test/sandbox-watchdog.test.ts` | `packages/core` | **3 pass, 1 fail** (watchdog race, D11) |
| `bun test test/integration.test.ts -t "completes auto OAuth in the background"` | `packages/core` | **0 pass, 1 fail** (D10) |
| `bun test src/main/extension` | `packages/desktop` | **69 pass, 0 fail** |
| `bun run test:e2e:lifecycle` | `packages/desktop` | **2 passed (5.6 m including build)** — real Electron |

## 3. Canonical check

| Command | Directory | Exit | Result |
| --- | --- | --- | --- |
| `bun run check` | repository root | **0** | lint 0 errors / 4,602 warnings; 34/34 turbo tasks successful (26 cached) |
| `bun run build:sandbox-launcher` | `packages/core` | 0 | launcher, manifest, sha256 `ac955f02…6e92` |

## 4. Failure classification (baseline extract)

The 165 baseline failure lines group as follows (see `INTEGRATION-MATRIX.md` and `DEFECT-TRACKER.md`):

| Group | Class | Status after this pass |
| --- | --- | --- |
| Missing `rg` (search, project-folder, cancellation; 12 tests + 8 cancellations) | Environment / dev setup | **Fixed by provisioning**; all pass |
| Missing launcher (sandbox, build-run, shell) | Environment / dev setup | Launcher built; sandbox suites largely pass |
| `<capability_selection>` instruction notice vs runner transcripts (~25) | Stale test harness | **Fixed** (transcript filter) |
| `resolveExecutable` platform semantics (2) | Product defect + test assumption | **Fixed** (source + test) |
| Capability-selection wall-clock cache assertion | Flaky test | **Fixed** (deterministic cache assertion) |
| Confinement probe expected "no driver" | Stale test | **Fixed** (asserts the contract) |
| `openbots-go` free-model disable | Product defect | **Fixed** |
| `model-free` refusal message | Stale expectation | **Fixed** |
| `location-layer` tool catalog | Stale expectation | **Updated**; `skill` absence flagged |
| ModelsDev remote catalog (6) | Product/config expectation | **Open** |
| Auto OAuth completion | Product race | **Open** |
| Sandbox watchdog isolation | Product race | **Open** |
| Session project identity + shell timeouts | Open | **Open** |
| Server 18 failures | Mixed rebrand drift / auth / timing | **Open** |

## 5. Not run

`bun run verify:local`, macOS suites, packaged installer tests, provider matrices, MCP/UTCP, browser
automation from the app, soak/stress, and the remaining Electron workflow list. They are **NOT TESTED**.
