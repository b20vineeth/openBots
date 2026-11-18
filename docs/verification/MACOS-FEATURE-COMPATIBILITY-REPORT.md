# OpenBots macOS Feature Compatibility Report

Audit date: 2026-11-17  
Platform: macOS Apple Silicon  
Execution mode: focused P0 renderer fix and non-destructive verification on `fix/OB-titlebar-startup`

## Executive summary

Dependency synchronization completed successfully with `bun install --frozen-lockfile`. The install added 44 packages without changing `bun.lock`; package-scoped resolution of `exceljs` 4.4.0 and `echarts` 6.1.0 now succeeds. The Node runtime guard passes with Homebrew Node 22.23.4.

The renderer initialization defect is fixed on `fix/OB-titlebar-startup`. Solid eagerly evaluated the macOS traffic-light inset memo before the block-scoped `zoom` closure had initialized. Moving that closure one line earlier preserves the same reactive calculation and eliminates the temporal-dead-zone error. Two live launches reached backend-ready, rendered an interactive titlebar with no captured page errors, navigated Settings, exercised zoom and resizing, and exited cleanly with status 0.

The macOS VM sandbox remains a confirmed P0 product gap. Its own README states that the helper is an unbuilt design, does not compile as written, and has never been signed, notarized, or executed. No helper binary, guest image, or manifest exists, and Electron packaging has no macOS sandbox entries. The policy layer correctly fails closed.

| Outcome | Count |
| --- | ---: |
| Verified working | 4 |
| Partially working | 7 |
| Failing | 2 |
| Not tested / blocked | 17 |
| Not implemented | 0 |
| **Total** | **30** |

“Verified working” remains deliberately narrow: startup now includes a rendered titlebar, interactive navigation, backend readiness, clean quit, and successful restart rather than window visibility alone.

## A. Audited repository and environment

| Item | Result |
| --- | --- |
| Repository root | `/Volumes/work/AI/openbots/openBots` |
| Branch | `fix/OB-titlebar-startup` (based on audited `main`) |
| Audited commit | `5bc283455c443aaad57fc5d1f867a83819e07cf8` |
| Remote | `origin/main` at the same commit |
| Update | Approved `git merge --ff-only origin/main`; 67-commit fast-forward |
| Local changes before update | Only this untracked report |
| Report preservation | Pre-update SHA-256 `13fab9dad419a9d0cdf44447ec78f1fc94700f0fcd72141a3f6dc3abb4704a55` verified unchanged immediately after fast-forward |
| macOS | 26.6.2, build 25G83 |
| Architecture | `arm64` (Apple Silicon) |
| Default Node on PATH | `/usr/local/bin/node`, 20.11.0 — correctly rejected |
| Compatible Node found | `/opt/homebrew/bin/node`, 22.23.4 — validation passed |
| Required Node | >=22.12.0 (`package.json`, `packages/desktop/scripts/check-runtime.ts:11`) |
| Bun | 1.4.4 |
| Electron | 44.9.1 |
| Electron Builder | 26.15.7 |
| Installed dependency state | Synchronized with `bun install --frozen-lockfile`; 44 packages installed; `exceljs` 4.4.0 and `echarts` 6.1.0 resolve from their declaring packages |
| `bun.lock` SHA-256 | `0cb7d8abb7b9221b1436883f795eba1a811aa9abb7538d09a6f48e55ae51258b` before and after install |

No reset, clean, rebase, merge, commit, push, package-manifest/lockfile change, or sandbox edit was performed. The existing untracked report was preserved.

## B. Startup verification

### Runtime guard

The merged guard in `packages/desktop/scripts/check-runtime.ts` behaved correctly:

- Default PATH: rejected Node 20.11.0 before Vite/Electron.
- Temporary PATH containing `/opt/homebrew/bin`: accepted Node 22.23.4.
- Focused test suite: **8 passed, 0 failed**.

This reuses merged commit `76c1fbef` / PR merge `c1f3380f`; no duplicate implementation is needed.

### Electron launch

Command:

```text
PATH=/opt/homebrew/bin:/Users/U-1539/.bun/bin:/usr/local/bin:/usr/bin:/bin bun run dev:desktop
```

Confirmed milestones from live logs:

- Electron main bundle built successfully.
- Preload bundle built successfully.
- Renderer dev server listened at `http://localhost:5173`.
- Electron 44.9.1 started and exposed DevTools on port 9222.
- Startup identity reported commit `5bc28345`, development mode, `packaged: false`.
- Main-process layers became ready.
- Renderer connected to Vite.
- Log reported `main window visible`.

The original checkout failed on both launches with:

```text
[renderer] fatal renderer error
ReferenceError: Cannot access 'zoom' before initialization
at Titlebar
```

Root cause was the declaration order in `packages/app/src/shell/titlebar/titlebar.tsx:73-74`: Solid's eager `createMemo` evaluated `macLeadingInset` on normal macOS windows and called the local `zoom` closure before initialization. The fix declares `zoom` before that memo. Afterward, two full development launches reached backend-ready (including restart port 59440), exposed a visible interactive titlebar, reported no captured page errors, and quit through the native application event with status 0.

## C. Updated feature compatibility matrix

| ID | Feature | Implementation | macOS result | Evidence / limitation | Priority |
| --- | --- | --- | --- | --- | --- |
| MAC-01 | Application startup | Implemented | **Pass** | Initial launch and restart reached backend-ready and interactive titlebar with no uncaught renderer exception; both native quits exited 0 | P0 |
| MAC-02 | Project management | Implemented | **Partial** | UI/model implementation plus E2E coverage exists; live create/switch blocked by startup | P0 |
| MAC-03 | Workspace resolution | Implemented with latest fixes | **Partial** | Core tests pass 30/30; server placement suite has 4 real mismatches; live UI blocked by renderer | P0 |
| MAC-04 | Chat interface | Implemented | **Not Tested** | Renderer is usable; full chat workflow belongs to the next smoke phase | P0 |
| MAC-05 | AI providers | Implemented | **Not Tested** | No initialized app or provider credentials | P1 |
| MAC-06 | Model selection | Implemented | **Partial** | Browser integration still fails; live selector blocked | P1 |
| MAC-07 | Multi-agent system | Implemented | **Blocked** | No live agent/subagent execution | P0 |
| MAC-08 | Terminal and shell | Implemented | **Partial** | Human terminal implementation exists; macOS VM advertises no terminal/streaming capability | P0 |
| MAC-09 | File operations | Implemented | **Partial** | Access-control implementation/tests exist; disposable-project live test blocked | P0 |
| MAC-10 | Security sandbox | Design/policy implemented; runtime artifacts incomplete | **Fail** | Live verification returns `helper_missing`; README states helper does not compile as written | P0 |
| MAC-11 | Built-in browser | Implemented | **Not Tested** | Renderer blocker removed; popup/cleanup workflow remains for smoke testing | P1 |
| MAC-12 | External browser | Implemented | **Not Tested** | No initialized UI/OS handoff | P1 |
| MAC-13 | MCP integration | Implemented | **Blocked** | Browser MCP screen test fails; no live invocation | P1 |
| MAC-14 | UTCP integration | Implemented | **Not Tested** | No live discovery/invocation | P1 |
| MAC-15 | Plugins | Implemented | **Blocked** | No initialized plugin manager; lifecycle units provide only lower-level evidence | P1 |
| MAC-16 | Skills | Implemented | **Blocked** | No initialized skill manager/execution | P1 |
| MAC-17 | Knowledge Base | Implemented | **Blocked** | Navigation/live retrieval blocked by initialization failure | P1 |
| MAC-18 | Environment | Implemented | **Blocked** | Credential/access-control UI not reachable | P0 |
| MAC-19 | Scheduler | Implemented | **Blocked** | Background/UI workflow not executable | P1 |
| MAC-20 | Notifications | Implemented | **Partial** | Adapter/settings exist; native delivery/persistence not exercised | P2 |
| MAC-21 | To-Do Checklist | Implemented | **Not Tested** | Task-center units pass, but pause/resume/retry not executed | P1 |
| MAC-22 | File Activity | Implemented | **Not Tested** | Electron workflow blocked | P1 |
| MAC-23 | Code viewer | Implemented | **Not Tested** | Language/scroll UI not exercised live | P2 |
| MAC-24 | Diagram rendering | Implemented | **Not Tested** | `echarts` resolves and renderer blocker is removed; live rendering remains for smoke testing | P2 |
| MAC-25 | Settings | Implemented | **Partial** | Many browser units pass; two theme-preload cases fail; live persistence blocked | P1 |
| MAC-26 | macOS window controls | Implemented | **Pass (automated)** | Native hidden-inset traffic-light test passes | P1 |
| MAC-27 | Keyboard shortcuts | Implemented | **Pass (automated, limited)** | macOS Command/Option shortcut tests pass | P1 |
| MAC-28 | Clipboard | Implemented | **Pass (automated, limited)** | Electron bridge forwarding test passes; UI paste/copy not exercised | P1 |
| MAC-29 | Persistence | Implemented | **Partial** | Route/window units pass; successful app restart restoration blocked | P0 |
| MAC-30 | Application packaging | Configured | **Fail / Blocked** | Development initialization incomplete; DMG/sign/notarize/install/update not reached | P0 |

## D. Confirmed P0 blockers and root causes

### Resolved prerequisite: installed dependencies now match latest main

- `bun install --frozen-lockfile` succeeded and installed 44 packages.
- `exceljs` resolves from `packages/core`; `echarts` resolves from `packages/session-ui`.
- The lockfile checksum remained unchanged and no tracked file changed.
- Startup contains no missing-module error.

### Resolved P0-1: Renderer titlebar initialization

- Original error: `ReferenceError: Cannot access 'zoom' before initialization`.
- Root cause: `packages/app/src/shell/titlebar/titlebar.tsx` declared the reactive `macLeadingInset` before `zoom`.
- Fix: move the existing `zoom` declaration before the memo; no state, calculation, or platform branch changed.
- Regression: `packages/desktop/e2e/lifecycle/quit.spec.ts` now asserts that the real renderer initializes a visible titlebar without a page error.
- Result: regression and normal-quit tests pass; two live launches and restart are interactive.

### P0-2: macOS sandbox is not operational

Confirmed by `packages/core/native/macos-vm/README.md:3-6` and `:54-60`:

- Nothing in the directory has been built, signed, or run.
- `openbots-vm-helper.swift` does not compile as written; `GuestSession`, `sha256`, and framing are missing.
- Guest agent behavior is unverified.
- No built helper, guest image, or manifest exists.
- Live `FilesystemIsolation.verify()` returns `{ enforced: false, reason: "helper_missing" }`.
- Electron Builder `extraResources` does not include the macOS helper/image/manifest (`packages/desktop/electron-builder.config.ts:185-201`). Windows sandbox artifacts are explicitly added under the Windows target (`:268-275`).
- The declared macOS driver capabilities intentionally set `terminal: false` and `streaming: false` (`packages/core/src/filesystem/macos-vm.ts:48-63`).

Fail-closed behavior is correct and must remain. Focused macOS VM and gateway tests: **26 passed, 0 failed**.

### P0-3: Workspace placement regressions require diagnosis

Latest main includes reusable fixes:

- `ab76b802`: project chat workspace resolution through authorized folders.
- `8914b16f`: reject location-scoped requests outside a paired project's folders.
- `packages/core/test/project-workspace-resolution.test.ts`.
- `packages/server/test/session-workspace.test.ts`.
- `packages/desktop/e2e/sidebar/workspace-resolution.spec.ts`.

Core project/workspace tests pass 30/30 and server isolation tests pass 5/5. Four `session-workspace.test.ts` cases fail outside the restricted sandbox: primary and imported directories do not compare equal, and two valid in-project locations return HTTP 400. These are application/test-contract mismatches rather than missing-dependency or loopback infrastructure failures. Live disposable-project testing remains blocked by the renderer crash.

## E. Regression test evidence

| Test/check | Result | Classification |
| --- | --- | --- |
| Runtime validation under Node 20.11 | Correctly rejects | Expected compatibility behavior |
| Runtime validation under Node 22.23.4 | Pass | Confirmed fix |
| `check-runtime.test.ts` | 8 pass, 0 fail | Pass |
| macOS VM + sandbox gateway | 26 pass, 0 fail | Policy layer pass; not real confinement |
| Dependency install | Success, 44 packages; frozen lock unchanged | Environment synchronized |
| `exceljs` / `echarts` resolution | Pass from declaring packages | Missing-module blocker resolved |
| Project workspace core subset | 30 pass, 0 fail | Pass |
| Server isolation/workspace subset | 8 pass, 4 fail | Isolation 5/5 passes; four workspace placement defects/mismatches |
| Desktop unit suite | 227 pass, 1 skip, 14 fail, 3 errors | Restricted loopback and Bun/Electron test-runner failures; requires focused rerun outside restrictions |
| App unit suite | 1056 pass, 3 fail | Two theme-preload assertion failures; one loopback `EPERM` infrastructure failure |
| App browser suite | 258 pass, 6 fail | MCP screen, Playwright-config, and model-selection failures |
| Root `bun run check` | Fail | Lint completed with warnings; typecheck blocked when Astro telemetry attempted a forbidden home-directory write |
| Focused titlebar unit tests | 27 pass, 0 fail | Pass |
| App typecheck | Pass, 1,763 files | Pass |
| Desktop typecheck | Pass, 2,843 files | Pass |
| Electron development launch | Pass twice | Main, backend, renderer and interactive titlebar verified |
| Native quit and manual restart | Two quits exit 0; restart pass | Pass |
| Electron lifecycle E2E | 2 pass, 1 fail | Renderer regression and normal quit pass; intentional-crash cleanup fails in test harness after Playwright object disposal |
| Root `bun run check` after fix | Blocked | Lint has 0 errors; unrelated Astro telemetry cannot write `~/Library/Preferences/astro` |
| Packaged DMG/sign/notarize | Not run | Prerequisites not satisfied |

The command output was piped through `tail` for readable capture in several suites; the summaries above come from the test runners' own final counts, not the shell pipeline status.

### Confirmed application/test defects requiring follow-up

- `packages/app/src/theme-preload.test.ts`: stored `dark` produced `light`, and stored `light` produced `dark` in two cases. Re-run after dependency synchronization before deciding whether this is product logic or shared test-state leakage.
- App browser MCP screen and model-selection integration remain failing and need isolated reruns.
- `packages/server/test/session-workspace.test.ts`: four placement assertions fail with dependencies installed and loopback access available.

### Test infrastructure failures

- The managed test sandbox denies binding `127.0.0.1`, producing `EPERM` in desktop port/backend tests and app global-sync coverage.
- Root typecheck's Astro telemetry attempts to create `~/Library/Preferences/astro`, which the audit sandbox denies.
- Bun's unit runner reports missing Electron default exports in three suites; this is not evidence that the actual Electron process failed—the real Electron main process did start.

## F. Existing fixes to reuse

1. Runtime baseline and diagnostics: `packages/desktop/scripts/check-runtime.ts` and `start-openbots-macos.command` from `76c1fbef`.
2. Workspace resolution: `ProjectV2.locationFor` and session/server enforcement from `ab76b802`.
3. Paired-project location isolation: `8914b16f`.
4. Deterministic Electron lifecycle coverage: `40ed3dea`, `e45ce2a1`.
5. Bounded shutdown: `cc6cee7b`.

Do not duplicate these implementations.

## G. Recommended minimal next plan

1. Review and approve the focused titlebar fix, then commit/push/merge through the normal branch workflow.
2. Diagnose the four server workspace-placement failures without weakening folder authorization or Windows behavior.
3. Execute the disposable `proj1` workflow and 30-feature UI sweep; the renderer is now ready.
4. Isolate the two theme-preload, six app-browser, and remaining desktop test-runner failures.
5. Treat macOS sandbox delivery as a separate implementation project: finish the Swift helper, construct and pin the guest image, create manifest/build automation, add packaging entries, sign/notarize, and test on arm64/x64. Preserve fail-closed behavior and explicitly resolve or document terminal/streaming limitations.

## H. Readiness decision

- **macOS runtime compatibility fix:** verified working when Node 22 is selected.
- **macOS development readiness:** renderer startup ready on the fix branch; broader feature verification remains outstanding.
- **macOS production readiness:** no; sandbox runtime and packaged DMG/signing/notarization remain unverified or incomplete.
- **Feature smoke-test readiness:** ready for the planned 30-feature sweep after this fix is approved and integrated.

This report stops after the focused fix and verification. The fix is uncommitted and has not been merged or pushed.
